-- Laço: base multi-casal / multi-tenant.
-- Preparação para revisão. NÃO executar em produção antes de integrar o frontend
-- multi-tenant e validar o plano de migração/restauro.
begin;

create schema if not exists private;
revoke all on schema private from public, anon, authenticated;

create table if not exists public.events (
  id uuid primary key default gen_random_uuid(),
  slug text not null unique,
  couple_one text not null,
  couple_two text not null,
  event_date date,
  event_time time,
  venue_name text,
  venue_address text,
  city text,
  timezone text not null default 'Africa/Luanda',
  invite_title text,
  invite_message text,
  theme jsonb not null default '{}'::jsonb,
  status text not null default 'active' check (status in ('draft','active','suspended','archived')),
  created_by uuid not null references auth.users(id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table if not exists public.event_members (
  event_id uuid not null references public.events(id) on delete cascade,
  user_id uuid not null references auth.users(id) on delete cascade,
  role text not null check (role in ('owner','admin','gate')),
  created_at timestamptz not null default now(),
  primary key (event_id, user_id)
);

create table if not exists public.event_subscriptions (
  id uuid primary key default gen_random_uuid(),
  event_id uuid not null unique references public.events(id) on delete cascade,
  plan_code text not null default 'starter',
  status text not null default 'pending' check (status in ('pending','trial','active','past_due','suspended','cancelled','expired')),
  price_amount numeric(12,2) not null default 0 check (price_amount >= 0),
  currency text not null default 'AOA',
  starts_at timestamptz,
  expires_at timestamptz,
  payment_reference text,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

alter table public.guests add column if not exists event_id uuid;
alter table public.checkin_logs add column if not exists event_id uuid;

do $migration$
declare
  v_owner uuid;
  v_event uuid;
begin
  select id into v_owner
  from auth.users
  where raw_app_meta_data ->> 'role' = 'admin'
  order by created_at
  limit 1;

  if v_owner is null then
    raise exception 'Não foi encontrada uma conta admin para preservar o evento existente. Interrompida sem atribuir dados.';
  end if;

  insert into public.events (
    slug, couple_one, couple_two, event_date, event_time,
    venue_name, venue_address, city, invite_title, created_by, status
  )
  values (
    'kiany-julieta', 'Kiany', 'Julieta', date '2026-11-27', time '16:00',
    'Espaço Luanda', 'Talatona', 'Luanda', 'Kiany & Julieta', v_owner, 'active'
  )
  on conflict (slug) do update
    set couple_one = excluded.couple_one,
        couple_two = excluded.couple_two
  returning id into v_event;

  insert into public.event_members(event_id, user_id, role)
  values (v_event, v_owner, 'owner')
  on conflict (event_id, user_id) do update set role = 'owner';

  insert into public.event_subscriptions(event_id, plan_code, status, price_amount, currency, starts_at)
  values (v_event, 'founder', 'active', 0, 'AOA', now())
  on conflict (event_id) do nothing;

  update public.guests set event_id = v_event where event_id is null;
  update public.checkin_logs set event_id = v_event where event_id is null;
end
$migration$;

alter table public.guests
  alter column event_id set not null;
alter table public.checkin_logs
  alter column event_id set not null;

do $constraints$
begin
  if not exists (select 1 from pg_constraint where conname = 'guests_event_id_fkey') then
    alter table public.guests add constraint guests_event_id_fkey
      foreign key (event_id) references public.events(id) on delete cascade;
  end if;
  if not exists (select 1 from pg_constraint where conname = 'checkin_logs_event_id_fkey') then
    alter table public.checkin_logs add constraint checkin_logs_event_id_fkey
      foreign key (event_id) references public.events(id) on delete cascade;
  end if;
end
$constraints$;

create index if not exists guests_event_created_idx
  on public.guests(event_id, created_at desc);
create index if not exists checkin_logs_event_created_idx
  on public.checkin_logs(event_id, created_at desc);

create or replace function private.is_platform_admin()
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, auth
as $function$
  select coalesce((auth.jwt() -> 'app_metadata' ->> 'role') in ('platform_admin','admin'), false);
$function$;

revoke all on function private.is_platform_admin() from public, anon;
grant usage on schema private to authenticated;
grant execute on function private.is_platform_admin() to authenticated;

create or replace function private.has_event_access(p_event_id uuid)
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, private
as $function$
  select exists (
    select 1
    from public.events e
    join public.event_subscriptions s on s.event_id = e.id
    where e.id = p_event_id
      and e.status = 'active'
      and s.status in ('active','trial')
      and (s.starts_at is null or s.starts_at <= now())
      and (s.expires_at is null or s.expires_at > now())
  );
$function$;

revoke all on function private.has_event_access(uuid) from public, anon;
grant execute on function private.has_event_access(uuid) to authenticated;

create or replace function private.has_event_role(p_event_id uuid, p_roles text[])
returns boolean
language sql
stable
security definer
set search_path = pg_catalog, public, auth, private
as $function$
  select exists (
    select 1
    from public.event_members m
    where m.event_id = p_event_id
      and m.user_id = (select auth.uid())
      and m.role = any(p_roles)
  );
$function$;

revoke all on function private.has_event_role(uuid, text[]) from public, anon;
grant execute on function private.has_event_role(uuid, text[]) to authenticated;

-- A portaria consulta apenas uma decisão booleana; não recebe preço nem
-- referência de pagamento da subscrição.
create or replace function public.can_access_event(p_event_id uuid)
returns boolean
language sql
stable
security invoker
set search_path = pg_catalog, private, auth
as $function$
  select private.has_event_role(p_event_id, array['owner','admin','gate'])
     and private.has_event_access(p_event_id);
$function$;

revoke all on function public.can_access_event(uuid) from public, anon;
grant execute on function public.can_access_event(uuid) to authenticated;

alter table public.events enable row level security;
alter table public.event_members enable row level security;
alter table public.event_subscriptions enable row level security;
alter table public.guests enable row level security;
alter table public.checkin_logs enable row level security;

revoke all on public.events, public.event_members, public.event_subscriptions,
  public.guests, public.checkin_logs from anon, public;
grant select on public.events to authenticated;
grant update (couple_one, couple_two, event_date, event_time, venue_name, venue_address, city, timezone, invite_title, invite_message, theme, updated_at) on public.events to authenticated;
grant select on public.event_members, public.event_subscriptions to authenticated;
grant select, insert, update, delete on public.guests to authenticated;
grant select on public.checkin_logs to authenticated;
revoke insert, update, delete on public.checkin_logs from authenticated;


-- Operações globais: apenas o administrador da plataforma (conta proprietária).
create or replace function public.platform_create_event(
  p_owner_user_id uuid,
  p_slug text,
  p_couple_one text,
  p_couple_two text,
  p_plan_code text default 'starter',
  p_price_amount numeric default 0,
  p_currency text default 'AOA',
  p_expires_at timestamptz default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_event_id uuid;
begin
  if not private.is_platform_admin() then
    raise exception 'Acesso reservado à administração da Laço' using errcode='42501';
  end if;
  if p_owner_user_id is null or not exists (select 1 from auth.users where id = p_owner_user_id) then
    raise exception 'Conta do responsável não encontrada';
  end if;
  if length(trim(coalesce(p_slug,''))) < 3
     or length(trim(coalesce(p_couple_one,''))) = 0
     or length(trim(coalesce(p_couple_two,''))) = 0 then
    raise exception 'Identificador e nomes dos noivos são obrigatórios';
  end if;

  insert into public.events(slug, couple_one, couple_two, invite_title, created_by, status)
  values (lower(trim(p_slug)), trim(p_couple_one), trim(p_couple_two),
          trim(p_couple_one) || ' & ' || trim(p_couple_two), p_owner_user_id, 'draft')
  returning id into v_event_id;

  insert into public.event_members(event_id, user_id, role)
  values (v_event_id, p_owner_user_id, 'owner');

  insert into public.event_subscriptions(event_id, plan_code, status, price_amount, currency, starts_at, expires_at)
  values (v_event_id, coalesce(nullif(trim(p_plan_code),''),'starter'),
          'pending', greatest(coalesce(p_price_amount,0),0),
          upper(coalesce(nullif(trim(p_currency),''),'AOA')), null, p_expires_at);

  return v_event_id;
end;
$function$;

create or replace function public.platform_update_subscription(
  p_event_id uuid,
  p_plan_code text,
  p_status text,
  p_price_amount numeric,
  p_currency text,
  p_starts_at timestamptz,
  p_expires_at timestamptz,
  p_payment_reference text default null
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
begin
  if not private.is_platform_admin() then
    raise exception 'Acesso reservado à administração da Laço' using errcode='42501';
  end if;
  if p_status not in ('pending','trial','active','past_due','suspended','cancelled','expired') then
    raise exception 'Estado de subscrição inválido';
  end if;
  update public.event_subscriptions
  set plan_code = coalesce(nullif(trim(p_plan_code),''),'starter'),
      status = p_status,
      price_amount = greatest(coalesce(p_price_amount,0),0),
      currency = upper(coalesce(nullif(trim(p_currency),''),'AOA')),
      starts_at = p_starts_at,
      expires_at = p_expires_at,
      payment_reference = nullif(trim(p_payment_reference),''),
      updated_at = now()
  where event_id = p_event_id;
  if not found then raise exception 'Subscrição não encontrada'; end if;
  update public.events
  set status = case when p_status in ('active','trial') then 'active'
                    when p_status in ('suspended','expired','cancelled') then 'suspended'
                    else 'draft' end,
      updated_at = now()
  where id = p_event_id;
  return true;
end;
$function$;

revoke all on function public.platform_create_event(uuid,text,text,text,text,numeric,text,timestamptz) from public, anon;
revoke all on function public.platform_update_subscription(uuid,text,text,numeric,text,timestamptz,timestamptz,text) from public, anon;
grant execute on function public.platform_create_event(uuid,text,text,text,text,numeric,text,timestamptz) to authenticated;
grant execute on function public.platform_update_subscription(uuid,text,text,numeric,text,timestamptz,timestamptz,text) to authenticated;

drop policy if exists events_member_read on public.events;
create policy events_member_read on public.events
for select to authenticated
using (
  private.has_event_role(id, array['owner','admin','gate'])
  or private.is_platform_admin()
);

drop policy if exists events_owner_update on public.events;
create policy events_owner_update on public.events
for update to authenticated
using (private.has_event_role(id, array['owner','admin']) or private.is_platform_admin())
with check (private.has_event_role(id, array['owner','admin']) or private.is_platform_admin());

drop policy if exists event_members_self_read on public.event_members;
create policy event_members_self_read on public.event_members
for select to authenticated
using (
  user_id = (select auth.uid())
  or ((private.has_event_role(event_id, array['owner','admin']) and private.has_event_access(event_id))
  or private.is_platform_admin())
);

drop policy if exists subscriptions_member_read on public.event_subscriptions;
create policy subscriptions_member_read on public.event_subscriptions
for select to authenticated
using (
  private.has_event_role(event_id, array['owner','admin'])
  or private.is_platform_admin()
);

drop policy if exists guests_admin_all on public.guests;
drop policy if exists guests_gate_read on public.guests;
drop policy if exists guests_event_admin_all on public.guests;
create policy guests_event_admin_all on public.guests
for all to authenticated
using (
  (private.has_event_role(event_id, array['owner','admin']) and private.has_event_access(event_id))
  or private.is_platform_admin()
)
with check (
  (private.has_event_role(event_id, array['owner','admin']) and private.has_event_access(event_id))
  or private.is_platform_admin()
);

drop policy if exists guests_event_gate_read on public.guests;
create policy guests_event_gate_read on public.guests
for select to authenticated
using (
  ((private.has_event_role(event_id, array['owner','admin','gate']) and private.has_event_access(event_id))
  or private.is_platform_admin())
);

drop policy if exists checkin_logs_admin_read on public.checkin_logs;
drop policy if exists checkin_logs_event_read on public.checkin_logs;
create policy checkin_logs_event_read on public.checkin_logs
for select to authenticated
using (
  (private.has_event_role(event_id, array['owner','admin']) and private.has_event_access(event_id))
  or private.is_platform_admin()
);

-- Elimina a RPC antiga sem âmbito de evento para não permitir check-ins
-- sem verificação do tenant depois da migração.
drop function if exists public.process_checkin(text, integer, text, text, boolean);

create or replace function public.process_event_checkin(
  p_event_id uuid,
  p_token text,
  p_count integer,
  p_checkin_uuid text,
  p_gate text default 'Portaria Principal',
  p_is_offline boolean default false
)
returns json
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_guest public.guests%rowtype;
  v_log public.checkin_logs%rowtype;
begin
  if not private.has_event_role(p_event_id, array['owner','admin','gate']) then
    raise exception 'Acesso não autorizado' using errcode='42501';
  end if;
  if not private.has_event_access(p_event_id) then
    raise exception 'Acesso ao evento suspenso ou expirado' using errcode='42501';
  end if;
  if p_count is null or p_count < 1 then
    return json_build_object('success',false,'reason','invalid_count');
  end if;
  if p_token is null or length(trim(p_token)) = 0
     or p_checkin_uuid is null or length(trim(p_checkin_uuid)) = 0 then
    return json_build_object('success',false,'reason','invalid_request');
  end if;

  perform pg_advisory_xact_lock(hashtextextended(p_checkin_uuid, 0));

  select * into v_log
  from public.checkin_logs
  where event_id = p_event_id and checkin_uuid = p_checkin_uuid;

  if found then
    select * into v_guest from public.guests
    where id = v_log.guest_id and event_id = p_event_id;
    return json_build_object(
      'success',true,'idempotent',true,'guest_name',v_log.guest_name,
      'quota',coalesce(v_guest.quota,0),'new_used',coalesce(v_guest.used,0),
      'table_name',coalesce(v_guest.table_name,'Livre')
    );
  end if;

  select * into v_guest
  from public.guests
  where event_id = p_event_id and token = p_token
  for update;

  if not found then
    return json_build_object('success',false,'reason','not_found');
  end if;
  if v_guest.used + p_count > v_guest.quota then
    return json_build_object('success',false,'reason','exhausted',
      'guest_name',v_guest.name,'quota',v_guest.quota,
      'used',v_guest.used,'table_name',v_guest.table_name);
  end if;

  update public.guests
  set used = used + p_count
  where id = v_guest.id and event_id = p_event_id
  returning * into v_guest;

  insert into public.checkin_logs
    (event_id, checkin_uuid, guest_id, guest_name, count_entered, gate_name, is_offline_sync)
  values
    (p_event_id, p_checkin_uuid, v_guest.id, v_guest.name, p_count,
     coalesce(nullif(trim(p_gate),''),'Portaria Principal'), coalesce(p_is_offline,false));

  return json_build_object('success',true,'idempotent',false,
    'guest_name',v_guest.name,'quota',v_guest.quota,
    'new_used',v_guest.used,'table_name',v_guest.table_name);
end;
$function$;

revoke all on function public.process_event_checkin(uuid, text, integer, text, text, boolean) from public, anon;
grant execute on function public.process_event_checkin(uuid, text, integer, text, text, boolean) to authenticated;

commit;
