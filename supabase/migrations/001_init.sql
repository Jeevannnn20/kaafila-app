-- Server-only foundation. No anon/authenticated policies or function access.
BEGIN;
CREATE TABLE public.trips (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), name text NOT NULL,
 destination text, start_date date, end_date date,
 organiser_token text UNIQUE NOT NULL, invite_code text UNIQUE NOT NULL,
 status text NOT NULL DEFAULT 'INTAKE' CHECK(status IN ('INTAKE','READY','PUBLISHED')),
 min_responders integer NOT NULL DEFAULT 3 CHECK(min_responders > 0),
 created_at timestamptz NOT NULL DEFAULT now(),
 CHECK(end_date IS NULL OR start_date IS NULL OR end_date >= start_date)
);
CREATE TABLE public.members (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 trip_id uuid NOT NULL REFERENCES public.trips ON DELETE CASCADE,
 display_name text NOT NULL, member_token text UNIQUE NOT NULL,
 status text NOT NULL DEFAULT 'INVITED' CHECK(status IN ('INVITED','ANSWERED','CONFIRMED','DEFERRED','DROPPED')),
 created_at timestamptz NOT NULL DEFAULT now(), updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX members_trip_idx ON public.members(trip_id);
CREATE TABLE public.private_inputs (
 member_id uuid PRIMARY KEY REFERENCES public.members ON DELETE CASCADE,
 ceiling_inr integer CHECK(ceiling_inr > 0), deal_breakers text[] NOT NULL DEFAULT '{}',
 ideal_day text, version integer NOT NULL DEFAULT 1 CHECK(version > 0),
 updated_at timestamptz NOT NULL DEFAULT now()
);
CREATE TABLE public.options (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(), destination text NOT NULL, title text NOT NULL,
 per_person_inr integer NOT NULL CHECK(per_person_inr > 0), tags text[] NOT NULL DEFAULT '{}',
 notes text, checked_on date NOT NULL
);
CREATE INDEX options_destination_price_idx ON public.options(destination,per_person_inr DESC);
CREATE TABLE public.events (
 id bigserial PRIMARY KEY, trip_id uuid NOT NULL REFERENCES public.trips ON DELETE CASCADE,
 member_id uuid REFERENCES public.members ON DELETE SET NULL, type text NOT NULL,
 payload jsonb NOT NULL DEFAULT '{}'::jsonb CHECK(payload = '{}'::jsonb),
 created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX events_trip_idx ON public.events(trip_id);

ALTER TABLE public.trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.members ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.private_inputs ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.options ENABLE ROW LEVEL SECURITY;
ALTER TABLE public.events ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.trips,public.members,public.private_inputs,public.options,public.events FROM PUBLIC,anon,authenticated;
GRANT ALL ON public.trips,public.members,public.private_inputs,public.options,public.events TO service_role;
REVOKE ALL ON SEQUENCE public.events_id_seq FROM PUBLIC,anon,authenticated;
GRANT USAGE,SELECT ON SEQUENCE public.events_id_seq TO service_role;

CREATE FUNCTION public.kaafila_guard_state() RETURNS trigger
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
CREATE TRIGGER guard_member_state BEFORE UPDATE ON public.members FOR EACH ROW EXECUTE FUNCTION public.kaafila_guard_state();
CREATE TRIGGER guard_trip_state BEFORE UPDATE ON public.trips FOR EACH ROW EXECUTE FUNCTION public.kaafila_guard_state();

CREATE FUNCTION public.kaafila_refresh_trip(p_trip uuid, p_invalidate boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE t public.trips; ready boolean; next_status text;
BEGIN
 SELECT * INTO STRICT t FROM public.trips WHERE id=p_trip FOR UPDATE;
 SELECT count(*) >= t.min_responders AND bool_and(m.status='CONFIRMED' AND p.ceiling_inr IS NOT NULL)
 INTO ready FROM public.members m LEFT JOIN public.private_inputs p ON p.member_id=m.id
 WHERE m.trip_id=p_trip AND m.status<>'DROPPED';
 next_status=CASE WHEN coalesce(ready,false) THEN
    CASE WHEN t.status='PUBLISHED' AND NOT p_invalidate THEN 'PUBLISHED' ELSE 'READY' END
    ELSE 'INTAKE' END;
 IF next_status<>t.status THEN UPDATE public.trips SET status=next_status WHERE id=p_trip; END IF;
END $$;
CREATE FUNCTION public.kaafila_member_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 PERFORM public.kaafila_refresh_trip(NEW.trip_id, true);
 RETURN NEW;
END $$;
CREATE TRIGGER refresh_trip AFTER INSERT OR UPDATE OF status ON public.members
 FOR EACH ROW EXECUTE FUNCTION public.kaafila_member_changed();
CREATE FUNCTION public.kaafila_private_changed() RETURNS trigger
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
BEGIN
 NEW.updated_at=now();
 IF TG_OP='UPDATE' THEN NEW.version=OLD.version+1; END IF;
 -- A changed amount or constraint cannot keep an earlier confirmation.
 UPDATE public.members SET status='ANSWERED' WHERE id=NEW.member_id AND status='CONFIRMED';
 RETURN NEW;
END $$;
CREATE TRIGGER invalidate_confirmation BEFORE INSERT OR UPDATE ON public.private_inputs
 FOR EACH ROW EXECUTE FUNCTION public.kaafila_private_changed();

-- One RPC transaction per public data operation. Tokens and private fields are
-- never copied into audit payloads. All reads here execute only as service_role.
CREATE FUNCTION public.kaafila_command(p_action text,p_args jsonb DEFAULT '{}') RETURNS jsonb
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
  IF p_action='joinByInvite' THEN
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
      WHERE (t.destination IS NULL OR lower(o.destination)=lower(t.destination)) AND o.per_person_inr<=v_max
      AND NOT EXISTS(SELECT 1 FROM public.members m2 JOIN public.private_inputs p ON p.member_id=m2.id
        WHERE m2.trip_id=t.id AND m2.status<>'DROPPED' AND o.tags && p.deal_breakers)
      ORDER BY o.per_person_inr DESC,o.id LIMIT 1;
     SELECT jsonb_build_object('my_ceiling',ceiling_inr,'my_share',coalesce(v_share,v_max),
       'my_spare',ceiling_inr-coalesce(v_share,v_max)) INTO result FROM public.private_inputs WHERE member_id=m.id;
    END IF;
   ELSE RAISE EXCEPTION 'InvalidAction' USING ERRCODE='22023';
  END CASE;
 END IF;
 INSERT INTO public.events(trip_id,member_id,type,payload) VALUES(t.id,m.id,p_action,'{}');
 RETURN result;
END $$;

REVOKE ALL ON FUNCTION public.kaafila_guard_state(),public.kaafila_refresh_trip(uuid,boolean),
 public.kaafila_member_changed(),public.kaafila_private_changed(),public.kaafila_command(text,jsonb) FROM PUBLIC,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.kaafila_guard_state(),public.kaafila_refresh_trip(uuid,boolean),
 public.kaafila_member_changed(),public.kaafila_private_changed(),public.kaafila_command(text,jsonb) TO service_role;
COMMIT;
