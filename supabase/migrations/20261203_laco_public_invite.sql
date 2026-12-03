-- Laço: página pública de convite
-- Expõe apenas campos seguros e apenas para eventos com acesso comercial activo.
begin;

create or replace function public.get_public_invite(p_slug text)
returns json
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_event public.events%rowtype;
  v_status text;
  v_starts timestamptz;
  v_expires timestamptz;
begin
  if p_slug is null or length(trim(p_slug)) < 2 then
    return json_build_object('ok', false, 'reason', 'invalid_slug');
  end if;

  select * into v_event
  from public.events
  where slug = lower(trim(p_slug));

  if not found then
    return json_build_object('ok', false, 'reason', 'not_found');
  end if;

  select s.status, s.starts_at, s.expires_at
  into v_status, v_starts, v_expires
  from public.event_subscriptions s
  where s.event_id = v_event.id;

  -- Só eventos activos com subscrição válida (active ou trial)
  if v_event.status is distinct from 'active'
     or v_status is null
     or v_status not in ('active', 'trial')
     or (v_starts is not null and v_starts > now())
     or (v_expires is not null and v_expires <= now()) then
    return json_build_object('ok', false, 'reason', 'unavailable');
  end if;

  return json_build_object(
    'ok', true,
    'slug', v_event.slug,
    'event_type', coalesce(v_event.event_type, 'wedding'),
    'couple_one', v_event.couple_one,
    'couple_two', v_event.couple_two,
    'celebrant_age', v_event.celebrant_age,
    'event_date', v_event.event_date,
    'event_time', v_event.event_time,
    'venue_name', v_event.venue_name,
    'venue_address', v_event.venue_address,
    'city', v_event.city,
    'timezone', v_event.timezone,
    'invite_title', v_event.invite_title,
    'invite_message', v_event.invite_message,
    'theme', coalesce(v_event.theme, '{}'::jsonb)
  );
end;
$function$;

revoke all on function public.get_public_invite(text) from public;
grant execute on function public.get_public_invite(text) to anon, authenticated;

comment on function public.get_public_invite(text) is
  'Leitura pública mínima do convite. Só devolve dados se o evento estiver active e a subscrição active/trial.';

commit;
