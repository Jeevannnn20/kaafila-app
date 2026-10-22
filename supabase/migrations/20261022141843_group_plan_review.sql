-- M4: private ballots and vetoes, anonymous aggregate reactions, guarded locking.
create table public.plan_votes (
 member_id uuid not null references public.members(id) on delete cascade,
 plan_id uuid not null references public.plans(id) on delete cascade,
 rank smallint not null check(rank between 1 and 3), created_at timestamptz not null default now(), primary key(member_id,plan_id)
);
create index plan_votes_plan on public.plan_votes(plan_id);
create table public.plan_vetoes (
 member_id uuid not null references public.members(id) on delete cascade,
 plan_id uuid not null references public.plans(id) on delete cascade,
 reason_code text not null check(reason_code in ('too_expensive','dates','not_my_kind','other')),
 reason_text text check(length(reason_text)<=1000), created_at timestamptz not null default now(), primary key(member_id,plan_id)
);
create index plan_vetoes_plan on public.plan_vetoes(plan_id);
create table public.plan_reactions (
 plan_id uuid not null references public.plans(id) on delete cascade,
 kind text not null check(kind in ('👍','🤔')), count integer not null default 0 check(count>=0), primary key(plan_id,kind)
);
alter table public.plan_votes enable row level security;
alter table public.plan_vetoes enable row level security;
alter table public.plan_reactions enable row level security;
revoke all on public.plan_votes,public.plan_vetoes,public.plan_reactions from public,anon,authenticated;
grant all on public.plan_votes,public.plan_vetoes,public.plan_reactions to service_role;
alter table public.trips drop constraint trips_status_check;
alter table public.trips add constraint trips_status_check check(status in ('INTAKE','READY','PUBLISHED','LOCKED'));
alter table public.trips add column review_started_at timestamptz,
 add column review_ranked_at_lock integer,add column review_version bigint not null default 0,add column finding_options boolean not null default false,
 add column excluded_destination_ids uuid[] not null default '{}',add column excluded_stay_ids uuid[] not null default '{}';
alter table public.plans add column score double precision;
create unique index one_locked_plan_per_trip on public.plans(trip_id) where status='locked';
-- Existing plans start their review clock when those plans were created.
update public.trips t set review_started_at=(select min(p.created_at) from public.plans p where p.trip_id=t.id and p.status='candidate') where status in ('READY','PUBLISHED');

create or replace function public.kaafila_plan_revision(p_trip uuid) returns text language sql stable security invoker set search_path='' as $$
 select md5(jsonb_build_array(
 (select to_jsonb(t)-array['plan_inputs_hash','plan_revision','plan_no_fit','status','review_started_at','review_ranked_at_lock','review_version','finding_options','excluded_destination_ids','excluded_stay_ids'] || case when cardinality(t.excluded_destination_ids)>0 or cardinality(t.excluded_stay_ids)>0 then jsonb_build_object('excluded_destination_ids',t.excluded_destination_ids,'excluded_stay_ids',t.excluded_stay_ids) else '{}'::jsonb end from public.trips t where id=p_trip),
 (select jsonb_agg(jsonb_build_array(m.id,m.status,p.version,p.updated_at) order by m.id) from public.members m left join public.private_inputs p on p.member_id=m.id where m.trip_id=p_trip),
 (select jsonb_agg(to_jsonb(d) order by d.id) from public.destinations d),
 (select jsonb_agg(to_jsonb(s) order by s.id) from public.stays s),
 (select jsonb_agg(to_jsonb(p) order by p.id) from public.pois p),
 (select jsonb_agg(to_jsonb(b) order by b.origin_city,b.destination_id,b.mode) from public.transport_bands b)
 )::text);
$$;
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
    (OLD.status='READY' AND NEW.status IN ('INTAKE','PUBLISHED','LOCKED')) OR
    (OLD.status='PUBLISHED' AND NEW.status IN ('INTAKE','READY','LOCKED')) OR
    (OLD.status='LOCKED' AND NEW.status='INTAKE')
  ) THEN RAISE EXCEPTION 'IllegalTransition' USING ERRCODE='P0001'; END IF;
  IF NEW.status IN ('READY','PUBLISHED','LOCKED') AND (
    (SELECT count(*) FROM public.members WHERE trip_id=NEW.id AND status<>'DROPPED') < NEW.min_responders
    OR EXISTS(SELECT 1 FROM public.members m LEFT JOIN public.private_inputs p ON p.member_id=m.id
      WHERE m.trip_id=NEW.id AND m.status<>'DROPPED' AND (m.status<>'CONFIRMED' OR p.ceiling_inr IS NULL))
  ) THEN RAISE EXCEPTION 'NotReady' USING ERRCODE='P0001'; END IF;
 END IF;
 RETURN NEW;
END $$;
CREATE OR REPLACE FUNCTION public.kaafila_refresh_trip(p_trip uuid, p_invalidate boolean DEFAULT false) RETURNS void
LANGUAGE plpgsql SECURITY INVOKER SET search_path = '' AS $$
DECLARE t public.trips; ready boolean; next_status text;
BEGIN
 SELECT * INTO STRICT t FROM public.trips WHERE id=p_trip FOR UPDATE;
 SELECT count(*) >= t.min_responders AND bool_and(m.status='CONFIRMED' AND p.ceiling_inr IS NOT NULL)
 INTO ready FROM public.members m LEFT JOIN public.private_inputs p ON p.member_id=m.id
 WHERE m.trip_id=p_trip AND m.status<>'DROPPED';
 next_status=CASE WHEN coalesce(ready,false) THEN
    CASE WHEN t.status IN ('PUBLISHED','LOCKED') AND NOT p_invalidate THEN t.status ELSE 'READY' END
    ELSE 'INTAKE' END;
 IF next_status<>t.status THEN UPDATE public.trips SET status=next_status WHERE id=p_trip; END IF;
END $$;

CREATE OR REPLACE FUNCTION public.kaafila_invalidate_plans() returns trigger language plpgsql security invoker set search_path='' as $$begin
 if new.status='INTAKE' and old.status<>'INTAKE' then
  update public.plans set status='rejected' where trip_id=new.id and status in ('candidate','locked');
  new.plan_inputs_hash:=null;new.plan_revision:=null;new.plan_no_fit:=false;new.review_started_at:=null;new.review_ranked_at_lock:=null;new.review_version:=new.review_version+1;new.finding_options:=false;
 end if;return new;end;$$;
-- Pure aggregate counts. No member identities or ballot values leave this helper.
create function public.kaafila_ranked_count(p_trip uuid) returns integer language sql stable security invoker set search_path='' as $$
 select count(*)::integer from public.members m where m.trip_id=p_trip and m.status<>'DROPPED'
 and exists(select 1 from public.plans where trip_id=p_trip and status='candidate')
 and (select count(*) from public.plan_votes v join public.plans p on p.id=v.plan_id where v.member_id=m.id and p.trip_id=p_trip and p.status='candidate')=(select count(*) from public.plans where trip_id=p_trip and status='candidate');
$$;
create function public.kaafila_review_command(p_action text,p_args jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare t public.trips;m public.members;rev text;result jsonb;pid uuid;entry jsonb;k integer;ranked integer;winner uuid;mode text;v_id uuid;
begin
 if p_action in ('submit','own') then
  select * into m from public.members where member_token=p_args->>'member_token' and status='CONFIRMED';
  select * into t from public.trips where id=m.trip_id for update;
 elsif p_action='react' then select * into t from public.trips where invite_code=p_args->>'invite_code' for update;
 elsif p_action='organiser' then select * into t from public.trips where organiser_token=p_args->>'organiser_token' for update;
 else select * into t from public.trips where id=(p_args->>'trip_id')::uuid for update;end if;
 if t.id is null then raise exception 'NotFound';end if;
 rev:=public.kaafila_plan_revision(t.id);
 k:=(select count(*) from public.plans where trip_id=t.id and status='candidate');
 ranked:=public.kaafila_ranked_count(t.id);
 if p_action='organiser' then
  return jsonb_build_object('ranked_count',case when t.status='LOCKED' then coalesce(t.review_ranked_at_lock,0) else ranked end,
   'can_lock_now',t.status in ('READY','PUBLISHED') and t.plan_revision=rev and k>0 and t.review_started_at<=now()-interval '24 hours');
 elsif p_action='own' then
  return jsonb_build_object('submitted',exists(select 1 from public.plan_votes v join public.plans p on p.id=v.plan_id where v.member_id=m.id and p.trip_id=t.id and p.status='candidate'),
   'ranks',(select coalesce(jsonb_agg(v.plan_id order by v.rank),'[]') from public.plan_votes v join public.plans p on p.id=v.plan_id where v.member_id=m.id and p.trip_id=t.id and p.status='candidate'),
   'vetoes',(select coalesce(jsonb_agg(jsonb_build_object('plan_id',v.plan_id,'reason_code',v.reason_code,'reason_text',v.reason_text)),'[]') from public.plan_vetoes v join public.plans p on p.id=v.plan_id where v.member_id=m.id and p.trip_id=t.id and p.status='candidate'));
 end if;
 if t.status='LOCKED' and p_action in ('apply','snapshot') then return jsonb_build_object('status','LOCKED');end if;
 if t.status not in ('READY','PUBLISHED') or t.plan_revision is distinct from rev or k=0 then raise exception 'NotReady';end if;
 if p_action='submit' then
  if jsonb_typeof(p_args->'ranks')<>'array' or jsonb_array_length(p_args->'ranks')<>k
   or (select count(distinct value) from jsonb_array_elements_text(p_args->'ranks'))<>k
   or exists(select 1 from jsonb_array_elements_text(p_args->'ranks') x where not exists(select 1 from public.plans p where p.id=x.value::uuid and p.trip_id=t.id and p.status='candidate')) then raise exception 'InvalidRanking';end if;
  if jsonb_typeof(p_args->'vetoes')<>'array' or jsonb_array_length(p_args->'vetoes')>k
   or (select count(distinct value->>'plan_id') from jsonb_array_elements(p_args->'vetoes'))<>jsonb_array_length(p_args->'vetoes') then raise exception 'InvalidVeto';end if;
  delete from public.plan_votes v using public.plans p where p.id=v.plan_id and p.trip_id=t.id and p.status='candidate' and v.member_id=m.id;
  delete from public.plan_vetoes v using public.plans p where p.id=v.plan_id and p.trip_id=t.id and p.status='candidate' and v.member_id=m.id;
  insert into public.plan_votes(member_id,plan_id,rank) select m.id,value::uuid,ordinality::smallint from jsonb_array_elements_text(p_args->'ranks') with ordinality;
  for entry in select value from jsonb_array_elements(p_args->'vetoes') loop
   if not exists(select 1 from public.plans where id=(entry->>'plan_id')::uuid and trip_id=t.id and status='candidate') or entry->>'reason_code' not in ('too_expensive','dates','not_my_kind','other') or length(coalesce(entry->>'reason_text',''))>1000 or (entry->>'reason_code'='other' and length(trim(coalesce(entry->>'reason_text','')))=0) then raise exception 'InvalidVeto';end if;
   insert into public.plan_vetoes(member_id,plan_id,reason_code,reason_text) values(m.id,(entry->>'plan_id')::uuid,entry->>'reason_code',nullif(entry->>'reason_text',''));
  end loop;
  update public.trips set review_version=review_version+1 where id=t.id;
  result:=jsonb_build_object('trip_id',t.id);
 elsif p_action='react' then
  pid:=(p_args->>'plan_id')::uuid;
  if p_args->>'kind' not in ('👍','🤔') or not exists(select 1 from public.plans where id=pid and trip_id=t.id and status='candidate') then raise exception 'InvalidReaction';end if;
  insert into public.plan_reactions(plan_id,kind,count) values(pid,p_args->>'kind',1) on conflict(plan_id,kind) do update set count=least(public.plan_reactions.count,2147483646)+1;
  result:='{}';
 elsif p_action='snapshot' then
  result:=jsonb_build_object('status',t.status,'version',t.review_version,'revision',rev,'reviewStartedAt',t.review_started_at,
   'members',(select jsonb_agg(id order by id) from public.members where trip_id=t.id and status<>'DROPPED'),
   'plans',(select jsonb_agg(jsonb_build_object('id',p.id,'vetoed',exists(select 1 from public.plan_vetoes v join public.members mm on mm.id=v.member_id where v.plan_id=p.id and mm.status<>'DROPPED'),
    'headroom',(select min(pi.ceiling_inr-(p.pricing->>'common')::integer-(p.pricing->>'accommodation')::integer*case when pi.room_pref='own_room' then 2 else 1 end) from public.private_inputs pi join public.members mm on mm.id=pi.member_id where mm.trip_id=t.id and mm.status<>'DROPPED'),
    'score',coalesce(p.score,4-p.position)) order by p.position) from public.plans p where p.trip_id=t.id and p.status='candidate'),
   'ballots',(select coalesce(jsonb_agg(jsonb_build_object('memberId',mm.id,'ranks',(select jsonb_agg(jsonb_build_object('planId',v.plan_id,'rank',v.rank) order by v.rank) from public.plan_votes v join public.plans pp on pp.id=v.plan_id where v.member_id=mm.id and pp.trip_id=t.id and pp.status='candidate'))),'[]') from public.members mm where mm.trip_id=t.id and mm.status<>'DROPPED' and (select count(*) from public.plan_votes v join public.plans pp on pp.id=v.plan_id where v.member_id=mm.id and pp.trip_id=t.id and pp.status='candidate')=k));
 elsif p_action='apply' then
  if (p_args->>'version')::bigint is distinct from t.review_version or p_args->>'revision' is distinct from rev then raise exception 'StaleReview';end if;
  mode:=p_args->>'mode';
  if mode='regenerate' then
   if exists(select 1 from public.plans p where p.trip_id=t.id and p.status='candidate' and not exists(select 1 from public.plan_vetoes v join public.members mm on mm.id=v.member_id where v.plan_id=p.id and mm.status<>'DROPPED')) then raise exception 'InvalidRegeneration';end if;
   update public.trips set excluded_destination_ids=array(select distinct x from unnest(excluded_destination_ids||array(select destination_id from public.plans where trip_id=t.id and status='candidate')) x),
    excluded_stay_ids=array(select distinct x from unnest(excluded_stay_ids||array(select (s->>'id')::uuid from public.plans p cross join lateral jsonb_array_elements(p.summary->'stays') s where p.trip_id=t.id and p.status='candidate')) x),
    finding_options=true,plan_inputs_hash=null,plan_revision=null,plan_no_fit=false,review_started_at=null,review_version=review_version+1 where id=t.id;
   update public.plans set status='rejected' where trip_id=t.id and status='candidate';
   result:=jsonb_build_object('status','REGENERATE');
  elsif mode='lock' then
   if ranked<(select count(*) from public.members where trip_id=t.id and status<>'DROPPED') and not coalesce((p_args->>'organiser_token'=t.organiser_token and t.review_started_at<=now()-interval '24 hours'),false) then raise exception 'TooEarly';end if;
   select p.id into winner from public.plans p where p.trip_id=t.id and p.status='candidate' and not exists(select 1 from public.plan_vetoes v join public.members mm on mm.id=v.member_id where v.plan_id=p.id and mm.status<>'DROPPED')
   order by (select coalesce(sum(v.rank),0) from public.plan_votes v join public.members mm on mm.id=v.member_id where v.plan_id=p.id and mm.status<>'DROPPED'),
    (select min(pi.ceiling_inr-(p.pricing->>'common')::integer-(p.pricing->>'accommodation')::integer*case when pi.room_pref='own_room' then 2 else 1 end) from public.private_inputs pi join public.members mm on mm.id=pi.member_id where mm.trip_id=t.id and mm.status<>'DROPPED') desc,
    coalesce(p.score,4-p.position) desc,p.id limit 1;
   if winner is null or winner<>(p_args->>'winner_id')::uuid then raise exception 'InvalidWinner';end if;
   update public.plans set status=case when id=winner then 'locked' else 'rejected' end where trip_id=t.id and status='candidate';
   update public.trips set status='LOCKED',review_ranked_at_lock=ranked,review_version=review_version+1 where id=t.id;
   result:=jsonb_build_object('status','LOCKED');
  else raise exception 'InvalidAction';end if;
 else raise exception 'InvalidAction';end if;
 insert into public.events(trip_id,type,payload) values(t.id,'review_'||p_action,'{}');
 return result;
end;$$;
-- Preserve M3 generation transaction and add review metadata without changing its public DTO.
alter function public.kaafila_plan_command(text,jsonb) rename to kaafila_plan_command_m3;
create function public.kaafila_plan_command(p_action text,p_args jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare t public.trips;m public.members;rev text;result jsonb;candidate jsonb;n integer:=0;
begin
 if p_action not in ('shared','private') then
  result:=public.kaafila_plan_command_m3(p_action,p_args);
  if p_action='save' and not coalesce((result->>'cached')::boolean,false) then
   for candidate in select value from jsonb_array_elements(p_args->'plans') loop
    n:=n+1;update public.plans set score=(candidate->>'score')::double precision where trip_id=(p_args->>'trip_id')::uuid and inputs_hash=p_args->>'inputs_hash' and status='candidate' and position=n;
   end loop;
   update public.trips set review_started_at=case when n>0 then now() else null end,review_version=review_version+1,finding_options=case when n>0 then false else finding_options end,review_ranked_at_lock=null where id=(p_args->>'trip_id')::uuid;
  end if;
  return result;
 end if;
 if p_action='shared' then select * into t from public.trips where invite_code=p_args->>'invite_code';
 else select * into m from public.members where member_token=p_args->>'member_token' and status<>'DROPPED';select * into t from public.trips where id=m.trip_id;end if;
 if t.id is null then raise exception 'NotFound';end if;
 rev:=public.kaafila_plan_revision(t.id);
 result:=jsonb_build_object('name',t.name,'status',t.status,'confirmed',(select count(*) from public.members where trip_id=t.id and status='CONFIRMED'),
  'total',(select count(*) from public.members where trip_id=t.id and status<>'DROPPED'),'previously_published',exists(select 1 from public.plans where trip_id=t.id) or exists(select 1 from public.events where trip_id=t.id and type='publish'),
  'no_fit',t.plan_no_fit and t.plan_revision=rev,'finding_options',t.finding_options,'ranked_count',case when t.status='LOCKED' then coalesce(t.review_ranked_at_lock,0) else public.kaafila_ranked_count(t.id) end,'plans','[]'::jsonb);
 if (t.status in ('READY','PUBLISHED') and t.plan_revision=rev) or t.status='LOCKED' then
  result:=result||jsonb_build_object('plans',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'per_person_base_inr',p.per_person_base_inr,'explanation_codes',p.explanation_codes,'summary',p.summary,
   'ruled_out',exists(select 1 from public.plan_vetoes v join public.members mm on mm.id=v.member_id where v.plan_id=p.id and mm.status<>'DROPPED'),
   'reactions',jsonb_build_object('👍',coalesce((select count from public.plan_reactions where plan_id=p.id and kind='👍'),0),'🤔',coalesce((select count from public.plan_reactions where plan_id=p.id and kind='🤔'),0)))||
   case when p_action='private' then jsonb_build_object('own',jsonb_build_object('share',(p.pricing->>'common')::integer+(p.pricing->>'accommodation')::integer*case when pi.room_pref='own_room' then 2 else 1 end,
    'spare',pi.ceiling_inr-((p.pricing->>'common')::integer+(p.pricing->>'accommodation')::integer*case when pi.room_pref='own_room' then 2 else 1 end),
    'premium',case when pi.room_pref='own_room' then (p.pricing->>'accommodation')::integer else 0 end)) else '{}'::jsonb end order by p.position),'[]')
   from public.plans p left join public.private_inputs pi on pi.member_id=m.id where p.trip_id=t.id and ((t.status='LOCKED' and p.status='locked') or (t.status<>'LOCKED' and p.status='candidate' and p.revision=rev))));
 end if;
 insert into public.events(trip_id,type,payload) values(t.id,'plans_'||p_action,'{}');return result;
end;$$;
revoke all on function public.kaafila_ranked_count(uuid),public.kaafila_review_command(text,jsonb),public.kaafila_plan_command(text,jsonb) from public,anon,authenticated;
grant execute on function public.kaafila_ranked_count(uuid),public.kaafila_review_command(text,jsonb),public.kaafila_plan_command(text,jsonb) to service_role;
