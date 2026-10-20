-- Catalog-backed plans. Private pricing recipes stay server-side; shared summaries are allowlisted.
create table public.plans (
 id uuid primary key default gen_random_uuid(), trip_id uuid not null references public.trips(id) on delete cascade,
 destination_id uuid not null references public.destinations(id), status text not null check(status in ('candidate','locked','rejected')) default 'candidate',
 per_person_base_inr integer not null check(per_person_base_inr>0), explanation_codes text[] not null default '{}',
 summary jsonb not null, pricing jsonb not null, inputs_hash text not null, revision text not null,
 position smallint not null, created_at timestamptz not null default now()
);
create index plans_trip_candidates on public.plans(trip_id,status,position);
create unique index plans_revision_position on public.plans(trip_id,inputs_hash,position) where status='candidate';
create table public.plan_items (
 id uuid primary key default gen_random_uuid(), plan_id uuid not null references public.plans(id) on delete cascade,
 day integer not null check(day>=0), slot text not null,
 kind text not null check(kind in ('stay','transport','poi','note')), ref_id uuid,
 est_cost_inr integer not null check(est_cost_inr>=0), text text not null
);
create index plan_items_plan on public.plan_items(plan_id,day);
alter table public.plans enable row level security;
alter table public.plan_items enable row level security;
revoke all on public.plans,public.plan_items from public,anon,authenticated;
grant all on public.plans,public.plan_items to service_role;
alter table public.trips add column plan_inputs_hash text, add column plan_revision text, add column plan_no_fit boolean not null default false;

create function public.kaafila_plan_revision(p_trip uuid) returns text language sql stable security invoker set search_path='' as $$
 select md5(jsonb_build_array(
 (select to_jsonb(t)-array['plan_inputs_hash','plan_revision','plan_no_fit','status'] from public.trips t where id=p_trip),
 (select jsonb_agg(jsonb_build_array(m.id,m.status,p.version,p.updated_at) order by m.id) from public.members m left join public.private_inputs p on p.member_id=m.id where m.trip_id=p_trip),
 (select jsonb_agg(to_jsonb(d) order by d.id) from public.destinations d),
 (select jsonb_agg(to_jsonb(s) order by s.id) from public.stays s),
 (select jsonb_agg(to_jsonb(p) order by p.id) from public.pois p),
 (select jsonb_agg(to_jsonb(b) order by b.origin_city,b.destination_id,b.mode) from public.transport_bands b)
 )::text);
$$;
create function public.kaafila_plan_command(p_action text,p_args jsonb) returns jsonb language plpgsql security invoker set search_path='' as $$
declare t public.trips; m public.members; rev text; result jsonb; item jsonb; candidate jsonb; pid uuid; n integer; member_cost integer;
begin
 if p_action='shared' then select * into t from public.trips where invite_code=p_args->>'invite_code';
 elsif p_action='private' then
  select * into m from public.members where member_token=p_args->>'member_token' and status<>'DROPPED';
  select * into t from public.trips where id=m.trip_id;
 else select * into t from public.trips where id=(p_args->>'trip_id')::uuid for update;
 end if;
 if t.id is null then raise exception 'NotFound'; end if;
 rev:=public.kaafila_plan_revision(t.id);
 if p_action='snapshot' then
  if t.status not in ('READY','PUBLISHED') then raise exception 'NotReady';end if;
  result:=jsonb_build_object('trip',to_jsonb(t),'revision',rev,
   'members',(select coalesce(jsonb_agg(jsonb_build_object('status',mm.status,'ceiling_inr',p.ceiling_inr,'deal_breakers',p.deal_breakers,'available_dates',p.available_dates,'interests',p.interests,'pace',p.pace,'room_pref',p.room_pref,'food_pref',p.food_pref) order by mm.id),'[]') from public.members mm left join public.private_inputs p on p.member_id=mm.id where mm.trip_id=t.id and mm.status<>'DROPPED'),
   'destinations',(select coalesce(jsonb_agg(to_jsonb(d)),'[]') from public.destinations d),
   'stays',(select coalesce(jsonb_agg(to_jsonb(s)),'[]') from public.stays s),
   'pois',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'destination_id',p.destination_id,'name',p.name,'category',p.category,'tags',p.tags)),'[]') from public.pois p),
   'bands',(select coalesce(jsonb_agg(to_jsonb(b)),'[]') from public.transport_bands b));
 elsif p_action='save' then
  if t.status not in ('READY','PUBLISHED') or rev<>p_args->>'revision' then raise exception 'StalePlan';end if;
  if t.plan_inputs_hash=p_args->>'inputs_hash' and t.plan_revision=rev then return jsonb_build_object('cached',true);end if;
  if (select count(*) from public.members where trip_id=t.id and status<>'DROPPED')<t.min_responders or exists(select 1 from public.members where trip_id=t.id and status not in ('CONFIRMED','DROPPED')) then raise exception 'NotReady';end if;
  update public.plans set status='rejected' where trip_id=t.id and status='candidate'; n:=0;
  for candidate in select value from jsonb_array_elements(p_args->'plans') loop
   -- Recheck every actual share at the transaction boundary, without returning private values.
   if exists(select 1 from public.members mm join public.private_inputs p on p.member_id=mm.id where mm.trip_id=t.id and mm.status<>'DROPPED' and
    ((candidate->'pricing'->>'common')::integer + (candidate->'pricing'->>'accommodation')::integer * case when p.room_pref='own_room' then 2 else 1 end)>p.ceiling_inr) then raise exception 'OverCeiling';end if;
   n:=n+1;if n>3 then raise exception 'TooManyPlans';end if;
   insert into public.plans(trip_id,destination_id,per_person_base_inr,explanation_codes,summary,pricing,inputs_hash,revision,position)
    values(t.id,(candidate->>'destination_id')::uuid,(candidate->>'per_person_base_inr')::integer,array(select jsonb_array_elements_text(candidate->'explanation_codes')),candidate->'summary',candidate->'pricing',p_args->>'inputs_hash',rev,n) returning id into pid;
   for item in select value from jsonb_array_elements(candidate->'items') loop
    insert into public.plan_items(plan_id,day,slot,kind,ref_id,est_cost_inr,text) values(pid,(item->>'day')::integer,item->>'slot',item->>'kind',(item->>'ref_id')::uuid,(item->>'est_cost_inr')::integer,item->>'text');
   end loop;
  end loop;
  update public.trips set plan_inputs_hash=p_args->>'inputs_hash',plan_revision=rev,plan_no_fit=n=0 where id=t.id;
  result:=jsonb_build_object('cached',false);
 elsif p_action in ('shared','private') then
  result:=jsonb_build_object('name',t.name,'status',t.status,'confirmed',(select count(*) from public.members where trip_id=t.id and status='CONFIRMED'),'total',(select count(*) from public.members where trip_id=t.id and status<>'DROPPED'),
    'previously_published',exists(select 1 from public.events where trip_id=t.id and type='publish') or exists(select 1 from public.plans where trip_id=t.id),
    'no_fit',t.plan_no_fit and t.plan_revision=rev,'plans','[]'::jsonb);
  if t.status in ('READY','PUBLISHED') and t.plan_revision=rev then
   result:=result||jsonb_build_object('plans',(select coalesce(jsonb_agg(jsonb_build_object('id',p.id,'per_person_base_inr',p.per_person_base_inr,'explanation_codes',p.explanation_codes,'summary',p.summary)||
    case when p_action='private' then jsonb_build_object('own',jsonb_build_object('share',(p.pricing->>'common')::integer+(p.pricing->>'accommodation')::integer*case when pi.room_pref='own_room' then 2 else 1 end,
     'spare',pi.ceiling_inr-((p.pricing->>'common')::integer+(p.pricing->>'accommodation')::integer*case when pi.room_pref='own_room' then 2 else 1 end),
     'premium',case when pi.room_pref='own_room' then (p.pricing->>'accommodation')::integer else 0 end)) else '{}'::jsonb end order by p.position),'[]') from public.plans p left join public.private_inputs pi on pi.member_id=m.id where p.trip_id=t.id and p.status='candidate' and p.revision=rev));
  end if;
 else raise exception 'InvalidAction';end if;
 insert into public.events(trip_id,member_id,type,payload) values(t.id,m.id,'plans_'||p_action,'{}');
 return result;
end;$$;
create function public.kaafila_invalidate_plans() returns trigger language plpgsql security invoker set search_path='' as $$begin
 if new.status='INTAKE' and old.status<>'INTAKE' then
  update public.plans set status='rejected' where trip_id=new.id and status='candidate';
  new.plan_inputs_hash:=null;new.plan_revision:=null;new.plan_no_fit:=false;
 end if;return new;end;$$;
create trigger invalidate_catalog_plans before update of status on public.trips for each row execute function public.kaafila_invalidate_plans();
revoke all on function public.kaafila_plan_revision(uuid),public.kaafila_plan_command(text,jsonb),public.kaafila_invalidate_plans() from public,anon,authenticated;
grant execute on function public.kaafila_plan_revision(uuid),public.kaafila_plan_command(text,jsonb),public.kaafila_invalidate_plans() to service_role;
