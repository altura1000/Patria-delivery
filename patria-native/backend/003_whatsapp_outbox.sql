-- Apply after 001 and 002. Messaging is OFF until an administrator enables it.
create table public.patria_messaging_settings (
 business_id uuid primary key references public.patria_business(id) on delete cascade,
 enabled boolean not null default false,
 enabled_at timestamptz
);
create table public.patria_whatsapp_outbox (
 id uuid primary key default gen_random_uuid(),
 business_id uuid not null references public.patria_business(id) on delete cascade,
 client_message_id text not null, day_id text not null, delivery_id text not null,
 stage text not null check(stage in ('way','next','done')),
 session_key text not null default '', tracking_token uuid references public.patria_tracking(token),
 recipient text not null, customer_name text not null, language text not null,
 status text not null default 'queued' check(status in ('queued','sending','accepted','delivered','read','failed','unknown','cancelled')),
 created_at timestamptz not null default now(), claimed_at timestamptz,
 attempts integer not null default 0, attempt_log jsonb not null default '[]',
 claim_id uuid, provider_id text unique, provider_at timestamptz, error_code text,
 unique(business_id,day_id,delivery_id,stage,session_key)
);
alter table public.patria_messaging_settings enable row level security;
alter table public.patria_whatsapp_outbox enable row level security;
create policy messaging_members on public.patria_messaging_settings for select to authenticated using(exists(select 1 from public.patria_members m where m.business_id=patria_messaging_settings.business_id and m.user_id=(select auth.uid())));
create policy outbox_members on public.patria_whatsapp_outbox for select to authenticated using(exists(select 1 from public.patria_members m where m.business_id=patria_whatsapp_outbox.business_id and m.user_id=(select auth.uid())));
revoke all on public.patria_messaging_settings,public.patria_whatsapp_outbox from anon,authenticated;
grant select on public.patria_messaging_settings,public.patria_whatsapp_outbox to authenticated;

create function public.patria_wa_enqueue() returns trigger language plpgsql security definer set search_path=public,pg_temp as $$
declare notice jsonb; day jsonb; client jsonb; current_ids text[]; session public.patria_tracking;
begin
 if not exists(select 1 from public.patria_messaging_settings where business_id=new.business_id and enabled) then return new; end if;
 for notice in select value from jsonb_array_elements(new.payload->'messages') loop
  -- Never enqueue imported/history messages or messages that already existed before activation.
  if tg_op='UPDATE' and exists(select 1 from jsonb_array_elements(old.payload->'messages') m where m->>'id'=notice->>'id') then continue; end if;
  select value into day from jsonb_array_elements(new.payload->'days') d where d->>'id'=notice->>'dayId';
  if day is null or coalesce((day->>'demo')::boolean,true) or not coalesce((day->>'started')::boolean,false) then continue; end if;
  select value into client from jsonb_array_elements(day->'deliveries') d where d->>'id'=notice->>'deliveryId';
  if client is null or not coalesce((client->>'consent')::boolean,false) then continue; end if;
  select array_agg(d->>'id' order by ordinal) into current_ids from jsonb_array_elements(day->'deliveries') with ordinality a(d,ordinal) where d->>'status'='pending';
  session:=null;
  if notice->>'stage'='way' then
   if current_ids[1] is distinct from client->>'id' then continue; end if;
   select * into session from public.patria_tracking where business_id=new.business_id and day_id=day->>'id' and delivery_id=client->>'id' and closed_at is null and expires_at>now();
   if session.token is null then continue; end if;
  elsif notice->>'stage'='next' then
   if current_ids[2] is distinct from client->>'id' then continue; end if;
  elsif notice->>'stage'='done' then
   if client->>'status' is distinct from 'delivered' then continue; end if;
  else continue;
  end if;
  insert into public.patria_whatsapp_outbox(business_id,client_message_id,day_id,delivery_id,stage,session_key,tracking_token,recipient,customer_name,language)
   values(new.business_id,notice->>'id',day->>'id',client->>'id',notice->>'stage',coalesce(session.token::text,''),session.token,client->>'phone',client->>'name',client->>'language') on conflict do nothing;
 end loop;
 return new;
end;$$;
-- Alphabetical trigger order: tracking is reconciled before its notification is queued.
create trigger patria_whatsapp_after_state after insert or update on public.patria_state for each row execute function public.patria_wa_enqueue();

create function public.patria_wa_relevant(job public.patria_whatsapp_outbox) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare payload jsonb; day jsonb; client jsonb; current_ids text[];
begin
 if not exists(select 1 from public.patria_messaging_settings where business_id=job.business_id and enabled) then return false; end if;
 select s.payload into payload from public.patria_state s where business_id=job.business_id;
 select value into day from jsonb_array_elements(payload->'days') d where d->>'id'=job.day_id;
 if day is null or coalesce((day->>'demo')::boolean,true) then return false; end if;
 select value into client from jsonb_array_elements(day->'deliveries') d where d->>'id'=job.delivery_id;
 if client is null or not coalesce((client->>'consent')::boolean,false) or client->>'phone' is distinct from job.recipient then return false; end if;
 select array_agg(d->>'id' order by ordinal) into current_ids from jsonb_array_elements(day->'deliveries') with ordinality a(d,ordinal) where d->>'status'='pending';
 if job.stage='way' then return current_ids[1]=job.delivery_id and exists(select 1 from public.patria_tracking where token=job.tracking_token and closed_at is null and expires_at>now()); end if;
 if job.stage='next' then return current_ids[2]=job.delivery_id; end if;
 return job.stage='done' and client->>'status'='delivered' and job.created_at>now()-interval '24 hours';
end;$$;

create function public.patria_wa_claim(business uuid) returns jsonb language plpgsql security definer set search_path=public,pg_temp as $$
declare job public.patria_whatsapp_outbox;
begin
 -- A request may have reached Meta even if the worker crashed: never automatically resend it.
 update public.patria_whatsapp_outbox set status='unknown',error_code='ACK_UNKNOWN' where business_id=business and status='sending' and claimed_at<now()-interval '2 minutes';
 if not exists(select 1 from public.patria_messaging_settings where business_id=business and enabled) then return null; end if;
 update public.patria_whatsapp_outbox q set status='cancelled',error_code='NO_LONGER_CURRENT' where business_id=business and status='queued' and not coalesce(public.patria_wa_relevant(q),false);
 select * into job from public.patria_whatsapp_outbox q where business_id=business and status='queued'
  and (stage<>'way' or exists(select 1 from public.patria_tracking where token=q.tracking_token and received_at>now()-interval '90 seconds'))
  order by created_at,id for update skip locked limit 1;
 if job.id is null then return null; end if;
 update public.patria_whatsapp_outbox set status='sending',claim_id=gen_random_uuid(),claimed_at=now(),attempts=attempts+1 where id=job.id returning * into job;
 return to_jsonb(job);
end;$$;

create function public.patria_wa_preflight(job_id uuid,claim uuid) returns boolean language plpgsql security definer set search_path=public,pg_temp as $$
declare job public.patria_whatsapp_outbox;
begin
 select * into job from public.patria_whatsapp_outbox where id=job_id and claim_id=claim and status='sending';
 if job.id is null then return false; end if;
 return coalesce(public.patria_wa_relevant(job),false) and (job.stage<>'way' or exists(select 1 from public.patria_tracking where token=job.tracking_token and received_at>now()-interval '90 seconds'));
end;$$;

create function public.patria_wa_finish(job_id uuid,claim uuid,result_status text,message_id text default null,failure_code text default null) returns void language plpgsql security definer set search_path=public,pg_temp as $$
begin
 if result_status not in ('accepted','failed','unknown','cancelled') then raise exception 'Estado inválido'; end if;
 update public.patria_whatsapp_outbox set status=result_status,provider_id=message_id,error_code=left(failure_code,120)
  where id=job_id and claim_id=claim and status in ('sending','unknown');
end;$$;

create function public.patria_wa_receipt(business uuid,attempt uuid,message_id text,receipt_status text,receipt_at timestamptz,failure_code text default null) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare job public.patria_whatsapp_outbox; target text;
begin
 if receipt_status not in ('sent','delivered','read','failed') then return; end if;
 select * into job from public.patria_whatsapp_outbox where business_id=business and (claim_id=attempt or provider_id=message_id) for update;
 if job.id is null or job.status in ('queued','cancelled') or job.provider_id is not null and job.provider_id<>message_id then return; end if;
 target:=case when receipt_status='sent' then 'accepted' else receipt_status end;
 -- Out-of-order callbacks must not turn a delivered/read message back into a failure.
 if job.status='read' or job.status='delivered' and target<>'read' or job.provider_at is not null and receipt_at<job.provider_at then return; end if;
 update public.patria_whatsapp_outbox set status=target,provider_id=message_id,provider_at=receipt_at,error_code=case when target='failed' then left(failure_code,120) else null end where id=job.id;
end;$$;

-- Server functions are not callable by a phone or an anonymous browser.
do $$ declare item record; begin
 for item in select p.oid::regprocedure as signature from pg_proc p join pg_namespace n on p.pronamespace=n.oid where n.nspname='public' and p.proname like 'patria_wa_%' loop
  execute format('revoke all on function %s from public,anon,authenticated',item.signature);
  execute format('grant execute on function %s to service_role',item.signature);
 end loop;
end $$;


-- Explicit retries are available only after a definite rejection; never for unknown outcomes.
create function public.patria_whatsapp_retry(job_id uuid) returns void language plpgsql security definer set search_path=public,pg_temp as $$
declare job public.patria_whatsapp_outbox;
begin
 select * into job from public.patria_whatsapp_outbox where id=job_id for update;
 if job.id is null or auth.uid() is null or not exists(select 1 from public.patria_members where business_id=job.business_id and user_id=auth.uid()) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if job.status<>'failed' then raise exception 'Solo se reintentan errores confirmados. Un resultado incierto requiere revisión.'; end if;
 if not coalesce(public.patria_wa_relevant(job),false) then raise exception 'Este aviso ya no corresponde a la entrega actual.'; end if;
 update public.patria_whatsapp_outbox set status='queued',attempt_log=attempt_log||jsonb_build_array(jsonb_build_object('attempt',claim_id,'providerId',provider_id,'error',error_code,'at',claimed_at)),claim_id=null,provider_id=null,provider_at=null,claimed_at=null,error_code=null where id=job_id;
end;$$;
revoke all on function public.patria_whatsapp_retry(uuid) from public,anon;
grant execute on function public.patria_whatsapp_retry(uuid) to authenticated;

create index patria_outbox_queue on public.patria_whatsapp_outbox(business_id,status,created_at,id);
create index patria_outbox_day on public.patria_whatsapp_outbox(business_id,day_id,id);
create index patria_outbox_tracking on public.patria_whatsapp_outbox(tracking_token);
