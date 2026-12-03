-- Laço Eventos: quotas máximas por evento e plano.
-- Limites validados pela direcção em 03/12/2026.
-- Não altera dados existentes; impede apenas novas inclusões acima da quota.
begin;

alter table public.event_subscriptions
  drop constraint if exists event_subscriptions_plan_code_check;
alter table public.event_subscriptions
  add constraint event_subscriptions_plan_code_check
  check (plan_code in ('founder','starter','premium','assistido'));

create or replace function private.event_plan_limits(p_event_id uuid)
returns table(max_guests integer, max_members integer)
language plpgsql
stable
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_type text;
  v_plan text;
begin
  select e.event_type, coalesce(s.plan_code, 'starter')
    into v_type, v_plan
  from public.events e
  left join public.event_subscriptions s on s.event_id = e.id
  where e.id = p_event_id;

  if not found then
    raise exception 'Evento não encontrado';
  end if;

  max_members := case v_plan
    when 'founder' then 6
    when 'premium' then 4
    when 'assistido' then 6
    else 2
  end;

  max_guests := case v_plan
    when 'founder' then 500
    when 'premium' then case v_type
      when 'birthday' then 200
      when 'engagement' then 300
      else 500 end
    when 'assistido' then case v_type
      when 'birthday' then 300
      when 'engagement' then 500
      else 800 end
    else case v_type
      when 'birthday' then 100
      when 'engagement' then 150
      else 250 end
  end;

  return next;
end;
$function$;

revoke all on function private.event_plan_limits(uuid) from public, anon, authenticated;

create or replace function private.enforce_event_guest_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_max integer;
  v_count integer;
begin
  if tg_op = 'UPDATE' and new.event_id is not distinct from old.event_id then
    return new;
  end if;

  -- Serializa inclusões no mesmo evento para impedir ultrapassagem concorrente.
  perform 1 from public.events where id = new.event_id for update;
  if not found then
    raise exception 'Evento não encontrado';
  end if;

  select l.max_guests into v_max
  from private.event_plan_limits(new.event_id) l;

  select count(*)::integer into v_count
  from public.guests
  where event_id = new.event_id;

  if v_count >= v_max then
    raise exception 'Limite do plano atingido: este evento permite no máximo % convidados. Actualize o plano para adicionar mais.', v_max
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

create or replace function private.enforce_event_member_limit()
returns trigger
language plpgsql
security definer
set search_path = pg_catalog, public, private
as $function$
declare
  v_max integer;
  v_count integer;
begin
  if tg_op = 'UPDATE'
     and new.event_id is not distinct from old.event_id
     and new.user_id is not distinct from old.user_id then
    return new;
  end if;

  -- O registo do evento funciona como mutex para alterações concorrentes de membros.
  perform 1 from public.events where id = new.event_id for update;
  if not found then
    raise exception 'Evento não encontrado';
  end if;

  select l.max_members into v_max
  from private.event_plan_limits(new.event_id) l;

  if tg_op = 'UPDATE' then
    select count(*)::integer into v_count
    from public.event_members
    where event_id = new.event_id and user_id <> old.user_id;
  else
    select count(*)::integer into v_count
    from public.event_members
    where event_id = new.event_id;
  end if;

  if v_count >= v_max then
    raise exception 'Limite do plano atingido: este evento permite no máximo % utilizadores, incluindo o responsável.', v_max
      using errcode = '23514';
  end if;

  return new;
end;
$function$;

drop trigger if exists enforce_event_guest_limit on public.guests;
create trigger enforce_event_guest_limit
before insert or update of event_id on public.guests
for each row execute function private.enforce_event_guest_limit();

drop trigger if exists enforce_event_member_limit on public.event_members;
create trigger enforce_event_member_limit
before insert or update of event_id, user_id on public.event_members
for each row execute function private.enforce_event_member_limit();

commit;
