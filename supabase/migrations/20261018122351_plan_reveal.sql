-- Atomic shared projection: no member names, inputs, tokens or private preferences leave this command.
BEGIN;
CREATE OR REPLACE FUNCTION public.kaafila_command(p_action text,p_args jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE t public.trips; m public.members; result jsonb; target text; v_max integer; v_share integer;
BEGIN
 IF p_action='createTrip' THEN
  INSERT INTO public.trips(name,destination,start_date,end_date,organiser_token,invite_code)
  VALUES(p_args->>'name',nullif(p_args->>'destination',''),(p_args->>'start_date')::date,
   (p_args->>'end_date')::date,p_args->>'organiser_token',p_args->>'invite_code') RETURNING * INTO t;
  INSERT INTO public.members(trip_id,display_name,member_token)
  SELECT t.id,x->>'display_name',x->>'member_token' FROM jsonb_array_elements(p_args->'members') x;
  result=jsonb_build_object('id',t.id);
 ELSE
  IF p_action IN ('joinByInvite','claimMember','getGroupPlan') THEN
   SELECT * INTO t FROM public.trips WHERE invite_code=p_args->>'invite_code' FOR UPDATE;
  ELSIF p_action IN ('getOrganiserStatus','publish') THEN
   SELECT * INTO t FROM public.trips WHERE organiser_token=p_args->>'organiser_token' FOR UPDATE;
  ELSIF p_action='computePlan' THEN
   SELECT * INTO t FROM public.trips WHERE id=(p_args->>'trip_id')::uuid FOR UPDATE;
  ELSE
   SELECT * INTO m FROM public.members WHERE member_token=p_args->>'member_token';
   IF m.id IS NULL THEN RAISE EXCEPTION 'NotFound' USING ERRCODE='P0002'; END IF;
   SELECT * INTO t FROM public.trips WHERE id=m.trip_id FOR UPDATE;
   SELECT * INTO m FROM public.members WHERE id=m.id FOR UPDATE;
  END IF;
  IF t.id IS NULL THEN RAISE EXCEPTION 'NotFound' USING ERRCODE='P0002'; END IF;
  CASE p_action
   WHEN 'getGroupPlan' THEN
    SELECT jsonb_build_object('name',t.name,'status',t.status,
     'confirmed',count(*) FILTER(WHERE status='CONFIRMED'),'total',count(*) FILTER(WHERE status<>'DROPPED'),
     'previously_published',EXISTS(SELECT 1 FROM public.events WHERE trip_id=t.id AND type='publish'))
    INTO result FROM public.members WHERE trip_id=t.id;
    IF t.status='PUBLISHED' THEN
     -- Defend the read too; publication alone is never enough to bypass readiness.
     IF NOT EXISTS(SELECT 1 FROM public.members WHERE trip_id=t.id AND status<>'DROPPED')
       OR (SELECT count(*) FROM public.members WHERE trip_id=t.id AND status<>'DROPPED') < t.min_responders
       OR EXISTS(SELECT 1 FROM public.members mm LEFT JOIN public.private_inputs pp ON pp.member_id=mm.id
        WHERE mm.trip_id=t.id AND mm.status<>'DROPPED' AND (mm.status<>'CONFIRMED' OR pp.ceiling_inr IS NULL))
     THEN RAISE EXCEPTION 'NotReady' USING ERRCODE='P0001'; END IF;
     SELECT min(pp.ceiling_inr) INTO v_max FROM public.members mm JOIN public.private_inputs pp ON pp.member_id=mm.id
      WHERE mm.trip_id=t.id AND mm.status<>'DROPPED';
     result=result || jsonb_build_object('group_max_inr',v_max,'options',(
      SELECT coalesce(jsonb_agg(to_jsonb(fit) ORDER BY fit.per_person_inr DESC,fit.id),'[]') FROM (
       SELECT o.id,o.title,o.per_person_inr,o.tags,o.checked_on FROM public.options o
       WHERE (t.destination IS NULL OR lower(o.destination)=lower(t.destination))
        AND o.per_person_inr>0 AND o.per_person_inr>0 AND o.per_person_inr<=v_max
        AND NOT EXISTS(SELECT 1 FROM public.members mm JOIN public.private_inputs pp ON pp.member_id=mm.id
         WHERE mm.trip_id=t.id AND mm.status<>'DROPPED' AND o.tags && pp.deal_breakers)
       ORDER BY o.per_person_inr DESC,o.id LIMIT 3
      ) fit));
    END IF;
   WHEN 'claimMember' THEN
    SELECT * INTO m FROM public.members WHERE id=(p_args->>'member_id')::uuid AND trip_id=t.id FOR UPDATE;
    IF m.id IS NULL OR m.status='DROPPED' THEN RAISE EXCEPTION 'NotFound' USING ERRCODE='P0002'; END IF;
    IF (m.status<>'INVITED' OR EXISTS(SELECT 1 FROM public.events WHERE member_id=m.id AND type='claimMember'))
       AND m.member_token IS DISTINCT FROM p_args->>'proof'
    THEN RAISE EXCEPTION 'AlreadyClaimed' USING ERRCODE='P0001'; END IF;
    result=jsonb_build_object('member_token',m.member_token);
   WHEN 'joinByInvite' THEN
    SELECT coalesce(jsonb_agg(jsonb_build_object('display_name',display_name,'status',status) ORDER BY created_at,id),'[]')
    INTO result FROM public.members WHERE trip_id=t.id;
   WHEN 'getMemberByToken' THEN
    result=jsonb_build_object('id',m.id,'trip_id',m.trip_id,'display_name',m.display_name,'status',m.status);
   WHEN 'submitPrivate','editPrivate' THEN
    IF m.status='DROPPED' THEN RAISE EXCEPTION 'IllegalTransition' USING ERRCODE='P0001'; END IF;
    target=CASE WHEN coalesce((p_args->>'deferred')::boolean,false) OR p_args->>'ceiling_inr' IS NULL
      THEN 'DEFERRED' ELSE 'ANSWERED' END;
    IF p_action='editPrivate' AND target='DEFERRED' THEN RAISE EXCEPTION 'InvalidInput' USING ERRCODE='22023'; END IF;
    INSERT INTO public.private_inputs(member_id,ceiling_inr,deal_breakers,ideal_day)
    VALUES(m.id,(p_args->>'ceiling_inr')::integer,
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_args->'deal_breakers','[]'))),p_args->>'ideal_day')
    ON CONFLICT(member_id) DO UPDATE SET ceiling_inr=EXCLUDED.ceiling_inr,
      deal_breakers=EXCLUDED.deal_breakers,ideal_day=EXCLUDED.ideal_day;
    UPDATE public.members SET status=target WHERE id=m.id;
    SELECT jsonb_build_object('status',target,'version',version) INTO result FROM public.private_inputs WHERE member_id=m.id;
   WHEN 'confirmPrivate' THEN
    IF p_args->>'expected_version' IS NOT NULL AND NOT EXISTS(
      SELECT 1 FROM public.private_inputs WHERE member_id=m.id AND version=(p_args->>'expected_version')::integer
    ) THEN RAISE EXCEPTION 'StaleConfirmation' USING ERRCODE='P0001'; END IF;
    UPDATE public.members SET status='CONFIRMED' WHERE id=m.id;
    result=jsonb_build_object('status','CONFIRMED');
   WHEN 'getOrganiserStatus' THEN
    SELECT jsonb_build_object('members',coalesce(jsonb_agg(jsonb_build_object('display_name',display_name,'status',status) ORDER BY created_at,id),'[]'),
      'counts',jsonb_build_object('total',count(*),'active',count(*) FILTER(WHERE status<>'DROPPED'),
       'answered',count(*) FILTER(WHERE status IN ('ANSWERED','CONFIRMED')),
       'confirmed',count(*) FILTER(WHERE status='CONFIRMED'),
       'invited',count(*) FILTER(WHERE status='INVITED'),'deferred',count(*) FILTER(WHERE status='DEFERRED'),
       'dropped',count(*) FILTER(WHERE status='DROPPED')))
    INTO result FROM public.members WHERE trip_id=t.id;
   WHEN 'computePlan' THEN
    SELECT jsonb_build_object('trip',jsonb_build_object('destination',t.destination,'min_responders',t.min_responders),
     'members',coalesce(jsonb_agg(jsonb_build_object('status',m2.status,'ceiling_inr',p.ceiling_inr,'deal_breakers',coalesce(p.deal_breakers,'{}'))),'[]'),
     'options',(SELECT coalesce(jsonb_agg(to_jsonb(o)),'[]') FROM public.options o))
    INTO result FROM public.members m2 LEFT JOIN public.private_inputs p ON p.member_id=m2.id WHERE m2.trip_id=t.id;
   WHEN 'getPrivateView','publish' THEN
    PERFORM public.kaafila_refresh_trip(t.id);
    SELECT * INTO t FROM public.trips WHERE id=t.id;
    IF t.status='INTAKE' THEN RAISE EXCEPTION 'NotReady' USING ERRCODE='P0001'; END IF;
    IF p_action='publish' THEN
     UPDATE public.trips SET status='PUBLISHED' WHERE id=t.id;
     result=jsonb_build_object('status','PUBLISHED');
    ELSE
     IF m.status<>'CONFIRMED' THEN RAISE EXCEPTION 'NotReady' USING ERRCODE='P0001'; END IF;
     SELECT min(p.ceiling_inr) INTO v_max FROM public.members m2 JOIN public.private_inputs p ON p.member_id=m2.id
      WHERE m2.trip_id=t.id AND m2.status<>'DROPPED';
     SELECT o.per_person_inr INTO v_share FROM public.options o
      WHERE (t.destination IS NULL OR lower(o.destination)=lower(t.destination)) AND o.per_person_inr>0 AND o.per_person_inr<=v_max
      AND NOT EXISTS(SELECT 1 FROM public.members m2 JOIN public.private_inputs p ON p.member_id=m2.id
        WHERE m2.trip_id=t.id AND m2.status<>'DROPPED' AND o.tags && p.deal_breakers)
      ORDER BY o.per_person_inr DESC,o.id LIMIT 1;
     IF coalesce(v_share,v_max)>(SELECT ceiling_inr FROM public.private_inputs WHERE member_id=m.id)
     THEN RAISE EXCEPTION 'InvalidShare' USING ERRCODE='P0001'; END IF;
     SELECT jsonb_build_object('my_ceiling',ceiling_inr,'my_share',coalesce(v_share,v_max),
       'my_spare',ceiling_inr-coalesce(v_share,v_max)) INTO result FROM public.private_inputs WHERE member_id=m.id;
    END IF;
   ELSE RAISE EXCEPTION 'InvalidAction' USING ERRCODE='22023';
  END CASE;
 END IF;
 INSERT INTO public.events(trip_id,member_id,type,payload) VALUES(t.id,m.id,p_action,'{}');
 RETURN result;
END $$;

COMMIT;
