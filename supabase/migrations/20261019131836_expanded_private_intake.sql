BEGIN;
ALTER TABLE public.trips
 ADD COLUMN origin_city text,
 ADD COLUMN date_window_start date,
 ADD COLUMN date_window_end date,
 ADD COLUMN trip_length_nights smallint CHECK (trip_length_nights>0),
 ADD COLUMN destination_mode text NOT NULL DEFAULT 'fixed' CHECK (destination_mode IN ('fixed','shortlist','open')),
 ADD COLUMN destination_shortlist text[] NOT NULL DEFAULT '{}',
 ADD CONSTRAINT trip_window_valid CHECK ((date_window_start IS NULL AND date_window_end IS NULL) OR
  (date_window_start IS NOT NULL AND date_window_end IS NOT NULL AND date_window_end>date_window_start)),
 ADD CONSTRAINT trip_length_fits CHECK (trip_length_nights IS NULL OR (date_window_start IS NOT NULL AND date_window_end-date_window_start>=trip_length_nights));
ALTER TABLE public.private_inputs
 ADD COLUMN available_dates date[] NOT NULL DEFAULT '{}',
 ADD COLUMN interests text[] NOT NULL DEFAULT '{}' CHECK (cardinality(interests)<=4 AND interests <@ ARRAY['beach','food','nightlife','nature','culture','adventure','shopping','wellness']::text[]),
 ADD COLUMN pace smallint CHECK (pace BETWEEN 1 AND 5),
 ADD COLUMN room_pref text CHECK (room_pref IN ('share_ok','own_room')),
 ADD COLUMN food_pref text CHECK (food_pref IN ('veg','jain','non_veg','no_pref')),
 ADD COLUMN notes text,
 ADD CONSTRAINT date_pairs_even CHECK (cardinality(available_dates)%2=0);
-- No new policies or browser grants. New columns inherit the existing deny-all table access.
CREATE FUNCTION public.kaafila_validate_preferences() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path='' AS $$
DECLARE t public.trips; i integer;
BEGIN
 SELECT tt.* INTO STRICT t FROM public.trips tt JOIN public.members mm ON mm.trip_id=tt.id WHERE mm.id=NEW.member_id FOR UPDATE OF tt;
 IF cardinality(NEW.available_dates)%2<>0 OR array_position(NEW.available_dates,NULL) IS NOT NULL
   OR cardinality(NEW.interests)<>(SELECT count(DISTINCT x) FROM unnest(NEW.interests) x)
 THEN RAISE EXCEPTION 'InvalidPreferences' USING ERRCODE='22023'; END IF;
 IF cardinality(NEW.available_dates)>0 THEN
  FOR i IN 1..cardinality(NEW.available_dates) BY 2 LOOP
   IF NEW.available_dates[i+1]<=NEW.available_dates[i]
     OR (t.date_window_start IS NOT NULL AND NEW.available_dates[i]<t.date_window_start)
     OR (t.date_window_end IS NOT NULL AND NEW.available_dates[i+1]>t.date_window_end)
     OR (t.trip_length_nights IS NOT NULL AND NEW.available_dates[i+1]-NEW.available_dates[i]<t.trip_length_nights)
   THEN RAISE EXCEPTION 'InvalidAvailability' USING ERRCODE='22023'; END IF;
  END LOOP;
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER check_private_preferences BEFORE INSERT OR UPDATE ON public.private_inputs
 FOR EACH ROW EXECUTE FUNCTION public.kaafila_validate_preferences();
REVOKE ALL ON FUNCTION public.kaafila_validate_preferences() FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.kaafila_validate_preferences() TO service_role;
CREATE OR REPLACE FUNCTION public.kaafila_guard_state() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 IF TG_TABLE_NAME = 'members' THEN
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status='INVITED' AND NEW.status IN ('ANSWERED','DEFERRED','DROPPED')) OR
    (OLD.status='ANSWERED' AND NEW.status IN ('CONFIRMED','DEFERRED','DROPPED')) OR
    (OLD.status='CONFIRMED' AND NEW.status IN ('ANSWERED','DEFERRED','DROPPED')) OR
    (OLD.status='DEFERRED' AND NEW.status IN ('ANSWERED','DROPPED'))
  ) THEN RAISE EXCEPTION 'IllegalTransition' USING ERRCODE='P0001'; END IF;
  IF NEW.status='CONFIRMED' AND NOT EXISTS(
    SELECT 1 FROM public.private_inputs WHERE member_id=NEW.id AND ceiling_inr IS NOT NULL
      AND ((SELECT trip_length_nights FROM public.trips WHERE id=NEW.trip_id) IS NULL
       OR (cardinality(available_dates)>0 AND pace IS NOT NULL AND room_pref IS NOT NULL AND food_pref IS NOT NULL))
  ) THEN RAISE EXCEPTION 'NotReady' USING ERRCODE='P0001'; END IF;
  NEW.updated_at=now();
 ELSE
  IF NEW.status <> OLD.status AND NOT (
    (OLD.status='INTAKE' AND NEW.status='READY') OR
    (OLD.status='READY' AND NEW.status IN ('INTAKE','PUBLISHED')) OR
    (OLD.status='PUBLISHED' AND NEW.status IN ('INTAKE','READY'))
  ) THEN RAISE EXCEPTION 'IllegalTransition' USING ERRCODE='P0001'; END IF;
  IF NEW.status IN ('READY','PUBLISHED') AND (
    (SELECT count(*) FROM public.members WHERE trip_id=NEW.id AND status<>'DROPPED') < NEW.min_responders
    OR EXISTS(SELECT 1 FROM public.members m LEFT JOIN public.private_inputs p ON p.member_id=m.id
      WHERE m.trip_id=NEW.id AND m.status<>'DROPPED' AND (m.status<>'CONFIRMED' OR p.ceiling_inr IS NULL))
  ) THEN RAISE EXCEPTION 'NotReady' USING ERRCODE='P0001'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.kaafila_command(p_action text,p_args jsonb DEFAULT '{}') RETURNS jsonb
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE t public.trips; m public.members; result jsonb; target text; v_max integer; v_share integer;
BEGIN
 IF p_action='createTrip' THEN
  INSERT INTO public.trips(name,destination,start_date,end_date,organiser_token,invite_code,origin_city,date_window_start,date_window_end,trip_length_nights,destination_mode,destination_shortlist)
  VALUES(p_args->>'name',nullif(p_args->>'destination',''),(p_args->>'start_date')::date,
   (p_args->>'end_date')::date,p_args->>'organiser_token',p_args->>'invite_code',nullif(p_args->>'origin_city',''),(p_args->>'date_window_start')::date,(p_args->>'date_window_end')::date,(p_args->>'trip_length_nights')::smallint,coalesce(p_args->>'destination_mode','fixed'),ARRAY(SELECT jsonb_array_elements_text(coalesce(p_args->'destination_shortlist','[]')))) RETURNING * INTO t;
  INSERT INTO public.members(trip_id,display_name,member_token)
  SELECT t.id,x->>'display_name',x->>'member_token' FROM jsonb_array_elements(p_args->'members') x;
  result=jsonb_build_object('id',t.id);
 ELSE
  IF p_action IN ('joinByInvite','claimMember','getGroupPlan') THEN
   SELECT * INTO t FROM public.trips WHERE invite_code=p_args->>'invite_code' FOR UPDATE;
  ELSIF p_action IN ('getOrganiserStatus','publish') THEN
   SELECT * INTO t FROM public.trips WHERE organiser_token=p_args->>'organiser_token' FOR UPDATE;
  ELSIF p_action IN ('computePlan','getPreferenceSnapshot') THEN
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
      OR (t.trip_length_nights IS NOT NULL AND jsonb_array_length(coalesce(p_args->'available_dates','[]'))=0)
      THEN 'DEFERRED' ELSE 'ANSWERED' END;
    IF p_action='editPrivate' AND target='DEFERRED' THEN RAISE EXCEPTION 'InvalidInput' USING ERRCODE='22023'; END IF;
    INSERT INTO public.private_inputs(member_id,ceiling_inr,deal_breakers,ideal_day,available_dates,interests,pace,room_pref,food_pref,notes)
    VALUES(m.id,(p_args->>'ceiling_inr')::integer,
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_args->'deal_breakers','[]'))),p_args->>'ideal_day',
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_args->'available_dates','[]')))::date[],
      ARRAY(SELECT jsonb_array_elements_text(coalesce(p_args->'interests','[]'))),
      (p_args->>'pace')::smallint,p_args->>'room_pref',p_args->>'food_pref',p_args->>'notes')
    ON CONFLICT(member_id) DO UPDATE SET ceiling_inr=EXCLUDED.ceiling_inr,
      deal_breakers=EXCLUDED.deal_breakers,ideal_day=EXCLUDED.ideal_day,available_dates=EXCLUDED.available_dates,
      interests=EXCLUDED.interests,pace=EXCLUDED.pace,room_pref=EXCLUDED.room_pref,food_pref=EXCLUDED.food_pref,notes=EXCLUDED.notes;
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
   WHEN 'getPreferenceSnapshot' THEN
    IF EXISTS(SELECT 1 FROM public.members WHERE trip_id=t.id AND status NOT IN ('CONFIRMED','DROPPED'))
      OR (SELECT count(*) FROM public.members WHERE trip_id=t.id AND status='CONFIRMED') < t.min_responders
      OR t.trip_length_nights IS NULL THEN RAISE EXCEPTION 'NotReady' USING ERRCODE='P0001'; END IF;
    SELECT jsonb_build_object('nights',t.trip_length_nights,'members',coalesce(jsonb_agg(jsonb_build_object(
      'ceiling_inr',p.ceiling_inr,'available_dates',p.available_dates,'interests',p.interests,
      'pace',p.pace,'room_pref',p.room_pref,'food_pref',p.food_pref)),'[]'))
    INTO result FROM public.members mm JOIN public.private_inputs p ON p.member_id=mm.id
    WHERE mm.trip_id=t.id AND mm.status='CONFIRMED';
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
