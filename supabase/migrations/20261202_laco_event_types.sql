-- Laço: suporte a casamentos, noivados e aniversários.
-- A coluna event_type usa wedding como valor legado e padrão.
begin;
alter table public.events
  add column if not exists event_type text not null default 'wedding',
  add column if not exists celebrant_age integer;
alter table public.events
  drop constraint if exists events_event_type_check,
  add constraint events_event_type_check
    check (event_type in ('wedding','engagement','birthday')),
  drop constraint if exists events_celebrant_age_check,
  add constraint events_celebrant_age_check
    check (celebrant_age is null or celebrant_age between 1 and 120);

create or replace function public.platform_create_event(
  p_owner_user_id uuid,
  p_slug text,
  p_couple_one text,
  p_couple_two text,
  p_plan_code text default 'starter',
  p_price_amount numeric default 0,
  p_currency text default 'AOA',
  p_expires_at timestamptz default null,
  p_event_type text default 'wedding',
  p_celebrant_age integer default null
)
returns uuid
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_event_id uuid;
  v_type text := coalesce(nullif(trim(p_event_type),''),'wedding');
  v_first text := trim(coalesce(p_couple_one,''));
  v_second text := trim(coalesce(p_couple_two,''));
  v_title text;
begin
  if not private.is_platform_admin() then
    raise exception 'Acesso reservado à administração da Laço' using errcode='42501';
  end if;
  if p_owner_user_id is null or not exists (select 1 from auth.users where id = p_owner_user_id) then
    raise exception 'Conta do responsável não encontrada';
  end if;
  if length(trim(coalesce(p_slug,''))) < 3 then raise exception 'Identificador do evento inválido'; end if;
  if v_type not in ('wedding','engagement','birthday') then raise exception 'Tipo de evento inválido'; end if;
  if v_first = '' or (v_type in ('wedding','engagement') and v_second = '') then
    raise exception 'Os nomes necessários para este tipo de evento são obrigatórios';
  end if;
  if v_type = 'birthday' and p_celebrant_age is not null and p_celebrant_age not between 1 and 120 then
    raise exception 'A idade comemorada deve estar entre 1 e 120';
  end if;
  v_title := case
    when v_type = 'birthday' then 'Aniversário de ' || v_first
    when v_type = 'engagement' then v_first || ' & ' || v_second || ' — Noivado'
    else v_first || ' & ' || v_second
  end;
  insert into public.events(slug,couple_one,couple_two,invite_title,event_type,celebrant_age,created_by,status)
  values(lower(trim(p_slug)),v_first,v_second,v_title,v_type,
         case when v_type='birthday' then p_celebrant_age else null end,p_owner_user_id,'draft')
  returning id into v_event_id;
  insert into public.event_members(event_id,user_id,role) values(v_event_id,p_owner_user_id,'owner');
  insert into public.event_subscriptions(event_id,plan_code,status,price_amount,currency,starts_at,expires_at)
  values(v_event_id,coalesce(nullif(trim(p_plan_code),''),'starter'),'pending',
         greatest(coalesce(p_price_amount,0),0),upper(coalesce(nullif(trim(p_currency),''),'AOA')),null,p_expires_at);
  return v_event_id;
end;
$function$;
revoke all on function public.platform_create_event(uuid,text,text,text,text,numeric,text,timestamptz,text,integer) from public, anon;
grant execute on function public.platform_create_event(uuid,text,text,text,text,numeric,text,timestamptz,text,integer) to authenticated;
commit;

-- Remove overload legado para evitar ambiguidade; a nova assinatura mantém defaults compatíveis.
drop function if exists public.platform_create_event(uuid,text,text,text,text,numeric,text,timestamptz);

-- Actualização protegida do tipo, apenas pela administração global.
grant update (celebrant_age) on public.events to authenticated;
create or replace function public.platform_set_event_type(
  p_event_id uuid, p_event_type text, p_celebrant_age integer,
  p_couple_one text, p_couple_two text
)
returns boolean
language plpgsql
security definer
set search_path = pg_catalog, public, auth, private, pg_temp
as $function$
declare
  v_type text := coalesce(nullif(trim(p_event_type),''),'wedding');
  v_first text := trim(coalesce(p_couple_one,''));
  v_second text := trim(coalesce(p_couple_two,''));
  v_title text;
begin
  if not private.is_platform_admin() then
    raise exception 'Acesso reservado à administração Laço' using errcode='42501';
  end if;
  if v_type not in ('wedding','engagement','birthday') then raise exception 'Tipo de evento inválido'; end if;
  if v_first = '' or (v_type in ('wedding','engagement') and v_second = '') then
    raise exception 'Os nomes necessários para este tipo de evento são obrigatórios';
  end if;
  if v_type = 'birthday' and p_celebrant_age is not null and p_celebrant_age not between 1 and 120 then
    raise exception 'A idade comemorada deve estar entre 1 e 120';
  end if;
  v_title := case when v_type='birthday' then 'Aniversário de '||v_first
                  when v_type='engagement' then v_first||' & '||v_second||' — Noivado'
                  else v_first||' & '||v_second end;
  update public.events set event_type=v_type,
    celebrant_age=case when v_type='birthday' then p_celebrant_age else null end,
    couple_one=v_first,couple_two=v_second,invite_title=v_title,updated_at=now()
  where id=p_event_id;
  if not found then raise exception 'Evento não encontrado'; end if;
  return true;
end;
$function$;
revoke all on function public.platform_set_event_type(uuid,text,integer,text,text) from public, anon;
grant execute on function public.platform_set_event_type(uuid,text,integer,text,text) to authenticated;
