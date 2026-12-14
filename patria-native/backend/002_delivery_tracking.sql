-- Apply after 001_native_sync.sql. No public access to customers, routes or phone numbers.
create table public.patria_tracking (
 sequence bigint generated always as identity,
 token uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.patria_business(id) on delete cascade,
 day_id text not null, delivery_id text not null,
 created_at timestamptz not null default now(),
 expires_at timestamptz not null default now()+interval '2 hours',
 closed_at timestamptz,
 writer_device uuid, writer_user uuid,
 lat double precision, lng double precision, accuracy double precision,
 observed_at timestamptz, received_at timestamptz,
 check(lat between -90 and 90), check(lng between -180 and 180)
);
create unique index patria_one_active_tracking on public.patria_tracking(business_id,day_id) where closed_at is null;
alter table public.patria_tracking enable row level security;
create policy tracking_members on public.patria_tracking for select to authenticated using (
 exists(select 1 from public.patria_members m where m.business_id=patria_tracking.business_id and m.user_id=(select auth.uid()))
);
revoke all on public.patria_tracking from anon,authenticated;
grant select on public.patria_tracking to authenticated;

-- Runs in the SAME transaction as delivery updates, including a confirmation from another phone.
create function public.patria_reconcile_tracking() returns trigger
language plpgsql security definer set search_path=public,pg_temp as $$
declare day jsonb; current_delivery jsonb; latest public.patria_tracking; eligible boolean;
begin
 for day in select value from jsonb_array_elements(new.payload->'days') loop
  select value into current_delivery from jsonb_array_elements(day->'deliveries')
   where value->>'status'='pending' limit 1;
  eligible := coalesce((day->>'started')::boolean,false)
    and not coalesce((day->>'demo')::boolean,false)
    and coalesce((current_delivery->>'consent')::boolean,false);
  select * into latest from public.patria_tracking
   where business_id=new.business_id and day_id=day->>'id' order by sequence desc limit 1;
  if latest.token is not null and latest.closed_at is null
    and (not eligible or latest.delivery_id is distinct from current_delivery->>'id') then
   update public.patria_tracking set closed_at=now(),lat=null,lng=null,accuracy=null,observed_at=null,received_at=null
    where token=latest.token;
  end if;
  if eligible and (latest.token is null or latest.delivery_id is distinct from current_delivery->>'id') then
   insert into public.patria_tracking(business_id,day_id,delivery_id)
    values(new.business_id,day->>'id',current_delivery->>'id');
  end if;
 end loop;
 -- Removed days also revoke their links.
 update public.patria_tracking t set closed_at=now(),lat=null,lng=null,accuracy=null,observed_at=null,received_at=null
 where t.business_id=new.business_id and t.closed_at is null and not exists(
  select 1 from jsonb_array_elements(new.payload->'days') d where d->>'id'=t.day_id);
 return new;
end;$$;
revoke all on function public.patria_reconcile_tracking() from public,anon,authenticated;
create trigger patria_tracking_after_state after insert or update on public.patria_state
 for each row execute function public.patria_reconcile_tracking();

create function public.patria_claim_tracking(business uuid,day text,delivery text,device uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare session public.patria_tracking;
begin
 if auth.uid() is null or not exists(select 1 from public.patria_members where business_id=business and user_id=auth.uid()) then
  raise exception 'Acceso no autorizado' using errcode='42501';
 end if;
 if device is null then raise exception 'Dispositivo requerido'; end if;
 select * into session from public.patria_tracking where business_id=business and day_id=day and delivery_id=delivery
  and closed_at is null and expires_at>now() for update;
 if session.token is null then return null; end if;
 if session.writer_device is null or session.writer_device=device or coalesce(session.received_at,session.created_at)<now()-interval '2 minutes' then
  update public.patria_tracking set writer_device=device,writer_user=auth.uid() where token=session.token;
  return jsonb_build_object('token',session.token,'writer',true,'expiresAt',session.expires_at);
 end if;
 return jsonb_build_object('token',session.token,'writer',false,'expiresAt',session.expires_at);
end;$$;

create function public.patria_tracking_position(session_token uuid,device uuid,latitude double precision,
 longitude double precision,precision_m double precision,captured_at timestamptz) returns boolean
language plpgsql security definer set search_path=public,pg_temp as $$
declare changed integer;
begin
 if auth.uid() is null then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if latitude is null or longitude is null or precision_m is null or captured_at is null
   or not(latitude between -90 and 90) or not(longitude between -180 and 180)
   or not(precision_m between 0 and 500) or captured_at<now()-interval '2 minutes'
   or captured_at>now()+interval '30 seconds' then return false; end if;
 update public.patria_tracking t set lat=latitude,lng=longitude,accuracy=precision_m,observed_at=captured_at,received_at=now()
 where token=session_token and writer_device=device and writer_user=auth.uid()
  and closed_at is null and expires_at>now() and (observed_at is null or captured_at>observed_at)
  and exists(select 1 from public.patria_members m where m.business_id=t.business_id and m.user_id=(select auth.uid()));
 get diagnostics changed=row_count;
 return changed=1;
end;$$;

-- Anonymous callers can only resolve an unguessable, individual, expiring link.
-- Expired, revoked and unknown tokens have the same response, without the last location.
create function public.patria_public_tracking(link_token uuid) returns jsonb
language plpgsql security definer set search_path=public,pg_temp as $$
declare session public.patria_tracking;
begin
 select * into session from public.patria_tracking where token=link_token and closed_at is null and expires_at>now();
 if session.token is null then return jsonb_build_object('status','ended'); end if;
 if session.received_at is null or session.received_at<now()-interval '90 seconds' then
  return jsonb_build_object('status','waiting','estimatedMinutes',15);
 end if;
 return jsonb_build_object('status','active','lat',session.lat,'lng',session.lng,
  'accuracy',session.accuracy,'updatedAt',session.received_at,'estimatedMinutes',15);
end;$$;
revoke all on function public.patria_claim_tracking(uuid,text,text,uuid) from public,anon;
revoke all on function public.patria_tracking_position(uuid,uuid,double precision,double precision,double precision,timestamptz) from public,anon;
revoke all on function public.patria_public_tracking(uuid) from public;
grant execute on function public.patria_claim_tracking(uuid,text,text,uuid) to authenticated;
grant execute on function public.patria_tracking_position(uuid,uuid,double precision,double precision,double precision,timestamptz) to authenticated;
grant execute on function public.patria_public_tracking(uuid) to anon,authenticated;

create index patria_tracking_latest on public.patria_tracking(business_id,day_id,sequence desc);
