-- Run once in a Supabase project's SQL editor. No WhatsApp credentials belong here.
create table public.patria_business (id uuid primary key default gen_random_uuid(), name text not null);
create table public.patria_members (business_id uuid references public.patria_business(id) on delete cascade, user_id uuid references auth.users(id) on delete cascade, primary key(business_id,user_id));
create table public.patria_state (business_id uuid primary key references public.patria_business(id) on delete cascade, version bigint not null default 0, payload jsonb not null, updated_at timestamptz not null default now());
alter table public.patria_business enable row level security;
alter table public.patria_members enable row level security;
alter table public.patria_state enable row level security;
create policy self_membership on public.patria_members for select to authenticated using (user_id=(select auth.uid()));
create policy business_read on public.patria_business for select to authenticated using (exists(select 1 from public.patria_members m where m.business_id=id and m.user_id=(select auth.uid())));
create policy state_read on public.patria_state for select to authenticated using (exists(select 1 from public.patria_members m where m.business_id=patria_state.business_id and m.user_id=(select auth.uid())));
-- Only this guarded function can write state. Memberships are managed by the project administrator.
create or replace function public.patria_compare_state(business uuid,expected_version bigint,new_payload jsonb) returns bigint
language plpgsql security definer set search_path=public,pg_temp as $$
declare updated_version bigint;
begin
 if auth.uid() is null or not exists(select 1 from public.patria_members where business_id=business and user_id=(select auth.uid())) then raise exception 'Acceso no autorizado' using errcode='42501'; end if;
 if octet_length(new_payload::text)>8000000 or jsonb_typeof(new_payload->'days') is distinct from 'array' or jsonb_typeof(new_payload->'clients') is distinct from 'array' or jsonb_typeof(new_payload->'messages') is distinct from 'array' or jsonb_typeof(new_payload->'operations') is distinct from 'array' or jsonb_typeof(new_payload->'templates') is distinct from 'object' then raise exception 'Datos inválidos'; end if;
 if expected_version=-1 then
  insert into public.patria_state(business_id,version,payload) values(business,0,new_payload) on conflict do nothing returning version into updated_version;
 else
  update public.patria_state set version=version+1,payload=new_payload,updated_at=now() where business_id=business and version=expected_version returning version into updated_version;
 end if;
 return updated_version;
end;$$;
revoke all on function public.patria_compare_state(uuid,bigint,jsonb) from public,anon;
grant execute on function public.patria_compare_state(uuid,bigint,jsonb) to authenticated;
revoke all on public.patria_state,public.patria_members,public.patria_business from anon,authenticated;
grant select on public.patria_state,public.patria_members,public.patria_business to authenticated;
-- Create users in Authentication first, then insert one business and both approved user IDs into patria_members using the admin SQL editor.

create index patria_members_user on public.patria_members(user_id);
