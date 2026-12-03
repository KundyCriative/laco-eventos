-- Fase 2 RSVP: respostas públicas por token individual.
-- Não altera nem elimina registos existentes.
alter table public.guests
  add column if not exists rsvp_status text not null default 'pending',
  add column if not exists rsvp_people integer,
  add column if not exists rsvp_responded_at timestamptz;

do $$
begin
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.guests'::regclass
      and conname = 'guests_rsvp_status_check'
  ) then
    alter table public.guests
      add constraint guests_rsvp_status_check
      check (rsvp_status in ('pending', 'accepted', 'declined'));
  end if;
  if not exists (
    select 1 from pg_constraint
    where conrelid = 'public.guests'::regclass
      and conname = 'guests_rsvp_people_check'
  ) then
    alter table public.guests
      add constraint guests_rsvp_people_check
      check (rsvp_people is null or rsvp_people >= 1);
  end if;
end $$;

create index if not exists guests_event_rsvp_status_idx
  on public.guests (event_id, rsvp_status);

create or replace function public.get_public_rsvp(p_token text)
returns json
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_guest public.guests%rowtype;
  v_event public.events%rowtype;
  v_status text;
  v_starts timestamptz;
  v_expires timestamptz;
begin
  if p_token is null or length(trim(p_token)) < 12 then
    return json_build_object('ok', false, 'reason', 'invalid_token');
  end if;

  select * into v_guest from public.guests
  where token = trim(p_token);
  if not found then
    return json_build_object('ok', false, 'reason', 'not_found');
  end if;

  select * into v_event from public.events where id = v_guest.event_id;
  if not found then
    return json_build_object('ok', false, 'reason', 'not_found');
  end if;

  select s.status, s.starts_at, s.expires_at
    into v_status, v_starts, v_expires
  from public.event_subscriptions s where s.event_id = v_event.id;

  if v_event.status is distinct from 'active'
     or v_status is null or v_status not in ('active', 'trial')
     or (v_starts is not null and v_starts > now())
     or (v_expires is not null and v_expires <= now()) then
    return json_build_object('ok', false, 'reason', 'unavailable');
  end if;

  return json_build_object(
    'ok', true,
    'guest_name', v_guest.name,
    'quota', v_guest.quota,
    'rsvp_status', v_guest.rsvp_status,
    'rsvp_people', v_guest.rsvp_people,
    'event_title', coalesce(v_event.invite_title,
      case when v_event.event_type = 'birthday'
        then 'Aniversário de ' || v_event.couple_one
        else v_event.couple_one || ' & ' || v_event.couple_two end),
    'event_date', v_event.event_date,
    'event_type', v_event.event_type
  );
end;
$function$;

create or replace function public.submit_public_rsvp(
  p_token text,
  p_status text,
  p_people integer default null
)
returns json
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_guest public.guests%rowtype;
  v_event public.events%rowtype;
  v_subscription_status text;
  v_starts timestamptz;
  v_expires timestamptz;
  v_people integer;
begin
  if p_token is null or length(trim(p_token)) < 12 then
    return json_build_object('ok', false, 'reason', 'invalid_token');
  end if;
  if p_status is null or p_status not in ('accepted', 'declined') then
    return json_build_object('ok', false, 'reason', 'invalid_response');
  end if;

  -- Bloqueia alterações concorrentes sobre o mesmo convite.
  select * into v_guest from public.guests
  where token = trim(p_token) for update;
  if not found then
    return json_build_object('ok', false, 'reason', 'not_found');
  end if;

  select * into v_event from public.events where id = v_guest.event_id;
  if not found then
    return json_build_object('ok', false, 'reason', 'not_found');
  end if;

  select s.status, s.starts_at, s.expires_at
    into v_subscription_status, v_starts, v_expires
  from public.event_subscriptions s where s.event_id = v_event.id;

  if v_event.status is distinct from 'active'
     or v_subscription_status is null
     or v_subscription_status not in ('active', 'trial')
     or (v_starts is not null and v_starts > now())
     or (v_expires is not null and v_expires <= now()) then
    return json_build_object('ok', false, 'reason', 'unavailable');
  end if;

  if p_status = 'accepted' then
    v_people := coalesce(p_people, 1);
    if v_people < 1 or v_people > v_guest.quota then
      return json_build_object('ok', false, 'reason', 'invalid_people',
        'max_people', v_guest.quota);
    end if;
  else
    v_people := null;
  end if;

  update public.guests
  set rsvp_status = p_status,
      rsvp_people = v_people,
      rsvp_responded_at = now()
  where id = v_guest.id;

  return json_build_object('ok', true, 'rsvp_status', p_status,
    'rsvp_people', v_people, 'guest_name', v_guest.name);
end;
$function$;

revoke all on function public.get_public_rsvp(text) from public;
revoke all on function public.submit_public_rsvp(text, text, integer) from public;
grant execute on function public.get_public_rsvp(text) to anon, authenticated;
grant execute on function public.submit_public_rsvp(text, text, integer) to anon, authenticated;
