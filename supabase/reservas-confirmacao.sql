-- =====================================================================
-- "Vou buscar" com confirmação da loja, advertências e esperas
-- (corre DEPOIS de correcoes-seguranca.sql). Pode correr-se mais do que uma vez.
--
-- Estados de uma reserva:
--   aguarda        o cliente pediu; a loja tem 5 minutos para aceitar ou negar
--   pendente       a loja aceitou: botija guardada durante 1 hora; o cliente vê o
--                  local exacto e o código
--   levantada      a loja escreveu o código do cliente
--   recusada       a loja negou (sem advertência)
--   cancelada      o cliente cancelou (conta para as esperas)
--   cancelada_loja a loja cancelou depois de aceitar  -> advertência para a loja
--   (aguarda passado o prazo = a loja não respondeu; sem advertência)
--
-- Advertências (contam os últimos 30 dias):
--   cliente: a hora acabou sem levantar e sem ter tocado em "Estou na loja"
--   loja:    a hora acabou sem código depois de o cliente tocar em "Estou na loja",
--            ou a loja cancelou depois de aceitar
--   3 ou mais -> 7 dias sem poder reservar (cliente) / escondida do mapa (loja),
--   contados a partir da última advertência.
--
-- Cancelamentos do cliente no mesmo dia (hora de Luanda):
--   1.º -> espera 10 minutos ; 2.º -> espera 1 hora ; 3.º -> só no dia seguinte
-- =====================================================================

-- ---------- Colunas e estados ----------
alter table reservas add column if not exists aceite_em    timestamptz;
alter table reservas add column if not exists cancelada_em timestamptz;
alter table reservas add column if not exists cheguei_em   timestamptz;

alter table reservas drop constraint if exists reservas_estado_check;
alter table reservas add constraint reservas_estado_check
  check (estado in ('aguarda', 'pendente', 'levantada', 'recusada', 'cancelada', 'cancelada_loja'));
alter table reservas alter column estado set default 'aguarda';

-- ---------- Advertências ----------
create or replace function advertencias_comprador(p_id uuid)
returns table (total int, ultima timestamptz)
language sql stable security definer set search_path = public as $$
  select count(*)::int, max(expira_em) from reservas
  where comprador_id = p_id and estado = 'pendente' and cheguei_em is null
    and expira_em < now() and expira_em > now() - interval '30 days';
$$;

create or replace function advertencias_loja(p_loja uuid)
returns table (total int, ultima timestamptz)
language sql stable security definer set search_path = public as $$
  select count(*)::int, max(quando) from (
    select expira_em as quando from reservas
      where loja_id = p_loja and estado = 'pendente' and cheguei_em is not null
        and expira_em < now() - interval '30 minutes' and expira_em > now() - interval '30 days'
    union all
    select cancelada_em from reservas
      where loja_id = p_loja and estado = 'cancelada_loja' and cancelada_em > now() - interval '30 days'
  ) a;
$$;

-- Até quando está bloqueado (null = não está)
create or replace function bloqueado_ate(total int, ultima timestamptz) returns timestamptz
language sql stable as $$
  select case when total >= 3 and ultima + interval '7 days' > now() then ultima + interval '7 days' end;
$$;

create or replace function loja_bloqueada(p_loja uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select bloqueado_ate(a.total, a.ultima) is not null from advertencias_loja(p_loja) a;
$$;

-- Para a app: as minhas advertências (como cliente e como loja)
create or replace function minhas_advertencias() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  c_total int;
  c_ultima timestamptz;
  l_total int := 0;
  l_ultima timestamptz;
  minha uuid;
begin
  select total, ultima into c_total, c_ultima from advertencias_comprador(auth.uid());
  select id into minha from lojas where dono_id = auth.uid();
  if minha is not null then
    select total, ultima into l_total, l_ultima from advertencias_loja(minha);
  end if;
  return json_build_object(
    'comprador', c_total, 'comprador_bloqueado_ate', bloqueado_ate(c_total, c_ultima),
    'loja', l_total, 'loja_bloqueada_ate', bloqueado_ate(l_total, l_ultima));
end $$;

revoke execute on function advertencias_comprador(uuid) from public, anon, authenticated;
revoke execute on function advertencias_loja(uuid) from public, anon, authenticated;
grant execute on function loja_bloqueada(uuid) to authenticated;
revoke execute on function minhas_advertencias() from public, anon;
grant execute on function minhas_advertencias() to authenticated;

-- Lojas com 3 advertências ficam escondidas do mapa (o dono continua a ver a sua)
drop policy if exists "ver lojas" on lojas;
create policy "ver lojas" on lojas for select to authenticated
  using (dono_id = auth.uid() or (not oculta and not loja_bloqueada(id)));

-- ---------- Pedir ("Vou buscar") ----------
-- O pedido nasce "aguarda" (o servidor decide o estado; ver preparar_reserva)
drop policy if exists "reservar" on reservas;
create policy "reservar" on reservas for insert to authenticated
  with check (reservas.comprador_id = auth.uid() and reservas.estado = 'aguarda');

create or replace function preparar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l lojas;
  stock int;
  guardadas int;
  conta_nova boolean;
  adv record;
  ate timestamptz;
  cancel_hoje int;
  ultimo_cancel timestamptz;
  pode_em timestamptz;
begin
  select * into l from lojas where id = new.loja_id;
  if l.id is null or l.oculta or loja_bloqueada(l.id) then raise exception 'Esta loja não está disponível.'; end if;
  if l.dono_id = new.comprador_id then raise exception 'Não podes reservar na tua própria loja.'; end if;

  -- Só uma reserva de cada vez (à espera da loja ou guardada), em qualquer loja
  if exists (select 1 from reservas where comprador_id = new.comprador_id
             and estado in ('aguarda', 'pendente') and expira_em > now()) then
    raise exception 'Já tens uma reserva activa. Levanta-a ou cancela-a primeiro.';
  end if;

  -- 3 advertências: 7 dias sem reservar
  select * into adv from advertencias_comprador(new.comprador_id);
  ate := bloqueado_ate(adv.total, adv.ultima);
  if ate is not null then
    raise exception 'Tens % advertências por não ires buscar reservas. Podes voltar a reservar a %.',
      adv.total, to_char(ate at time zone 'Africa/Luanda', 'DD/MM "às" HH24:MI');
  end if;

  -- Esperas depois de cancelar (dia de Luanda)
  select count(*), max(cancelada_em) into cancel_hoje, ultimo_cancel from reservas
    where comprador_id = new.comprador_id and estado = 'cancelada'
      and (cancelada_em at time zone 'Africa/Luanda')::date = (now() at time zone 'Africa/Luanda')::date;
  if cancel_hoje >= 3 then
    raise exception 'Cancelaste 3 reservas hoje. Podes voltar a reservar amanhã.';
  end if;
  pode_em := ultimo_cancel + case cancel_hoje when 1 then interval '10 minutes' when 2 then interval '1 hour' end;
  if pode_em > now() then
    raise exception 'Cancelaste uma reserva há pouco. Podes voltar a reservar às %.',
      to_char(pode_em at time zone 'Africa/Luanda', 'HH24:MI');
  end if;

  select created_at > now() - interval '3 days' into conta_nova from auth.users where id = new.comprador_id;
  if (select count(*) from reservas where comprador_id = new.comprador_id and criado_em > now() - interval '24 hours')
     >= (case when coalesce(conta_nova, true) then 3 else 6 end) then
    raise exception 'Chegaste ao limite de reservas por hoje.';
  end if;

  stock := case when new.tamanho = '6kg' then l.stock_6kg else l.stock_12kg end;
  select coalesce(sum(quantidade), 0) into guardadas from reservas
    where loja_id = new.loja_id and tamanho = new.tamanho and estado in ('aguarda', 'pendente') and expira_em > now();
  if stock - guardadas < new.quantidade then
    raise exception 'Já não há % botija(s) de % livres nesta loja.', new.quantidade, replace(new.tamanho, 'kg', ' kg');
  end if;

  new.estado := 'aguarda';
  new.desconto_kz := l.desconto_kz;
  new.criado_em := now();
  new.expira_em := now() + interval '5 minutes';   -- prazo para a loja responder
  new.levantada_em := null;
  new.aceite_em := null;
  new.cancelada_em := null;
  new.cheguei_em := null;
  return new;
end $$;

-- O código passa a ser criado só quando a loja aceita
drop trigger if exists reservas_codigo on reservas;
create or replace function criar_codigo_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  if not (old.estado = 'aguarda' and new.estado = 'pendente') then return new; end if;
  loop
    c := lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (
      select 1 from codigos_reserva cr join reservas r on r.id = cr.reserva_id
      where cr.loja_id = new.loja_id and cr.codigo = c and r.estado = 'pendente' and r.expira_em > now());
  end loop;
  insert into codigos_reserva (reserva_id, loja_id, codigo) values (new.id, new.loja_id, c)
    on conflict (reserva_id) do nothing;
  return new;
end $$;
create trigger reservas_codigo after update on reservas for each row execute function criar_codigo_reserva();

-- ---------- Regras de mudança ----------
-- O cliente só cancela (aguarda ou pendente, dentro do prazo). Tudo o resto passa
-- pelas funções do servidor abaixo.
create or replace function validar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  sistema boolean := coalesce(current_setting('temgas.sistema', true), '') = 'sim';
  codigo_ok boolean := coalesce(current_setting('temgas.codigo_ok', true), '') = 'sim';
begin
  if new.comprador_id <> old.comprador_id or new.loja_id <> old.loja_id or new.tamanho <> old.tamanho
     or new.quantidade <> old.quantidade or new.desconto_kz <> old.desconto_kz or new.criado_em <> old.criado_em then
    raise exception 'Só o estado da reserva pode mudar';
  end if;
  if sistema then return new; end if;

  if new.expira_em is distinct from old.expira_em or new.aceite_em is distinct from old.aceite_em
     or new.cheguei_em is distinct from old.cheguei_em or new.cancelada_em is distinct from old.cancelada_em then
    raise exception 'Só o estado da reserva pode mudar';
  end if;
  if new.estado = old.estado then return new; end if;

  if codigo_ok and old.estado = 'pendente' and new.estado = 'levantada' then
    new.levantada_em := now();
    return new;
  end if;
  if new.estado = 'cancelada' and auth.uid() = old.comprador_id
     and old.estado in ('aguarda', 'pendente') and old.expira_em > now() then
    new.cancelada_em := now();
    return new;
  end if;
  raise exception 'Mudança não permitida';
end $$;

-- ---------- A loja responde ----------
create or replace function responder_reserva(p_reserva uuid, p_aceitar boolean) returns text
language plpgsql security definer set search_path = public as $$
declare
  r reservas;
  l lojas;
  stock int;
  guardadas int;
begin
  select * into r from reservas where id = p_reserva for update;
  select * into l from lojas where id = r.loja_id;
  if r.id is null or l.dono_id <> auth.uid() then raise exception 'Sem permissão'; end if;
  if r.estado <> 'aguarda' or r.expira_em <= now() then
    raise exception 'Este pedido já não está à espera (o cliente cancelou ou passaram os 5 minutos).';
  end if;

  perform set_config('temgas.sistema', 'sim', true);
  if not p_aceitar then
    update reservas set estado = 'recusada' where id = p_reserva;
    perform set_config('temgas.sistema', '', true);
    return 'recusada';
  end if;

  stock := case when r.tamanho = '6kg' then l.stock_6kg else l.stock_12kg end;
  select coalesce(sum(quantidade), 0) into guardadas from reservas
    where loja_id = r.loja_id and tamanho = r.tamanho and estado = 'pendente' and expira_em > now();
  if stock - guardadas < r.quantidade then
    perform set_config('temgas.sistema', '', true);
    raise exception 'No Tem Gás tens só % botija(s) de % livres. Actualiza o stock antes de aceitar, ou nega.',
      greatest(stock - guardadas, 0), replace(r.tamanho, 'kg', ' kg');
  end if;

  update reservas set estado = 'pendente', aceite_em = now(), expira_em = now() + interval '1 hour'
    where id = p_reserva;
  perform set_config('temgas.sistema', '', true);
  return 'aceite';
end $$;
revoke execute on function responder_reserva(uuid, boolean) from public, anon;
grant execute on function responder_reserva(uuid, boolean) to authenticated;

-- A loja cancela depois de aceitar (ex.: vendeu as botijas) -> advertência para a loja
create or replace function cancelar_reserva_loja(p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
declare r reservas;
begin
  select * into r from reservas where id = p_reserva for update;
  if r.id is null or not exists (select 1 from lojas where id = r.loja_id and dono_id = auth.uid()) then
    raise exception 'Sem permissão';
  end if;
  if r.estado <> 'pendente' or r.expira_em <= now() then raise exception 'Esta reserva já terminou.'; end if;
  perform set_config('temgas.sistema', 'sim', true);
  update reservas set estado = 'cancelada_loja', cancelada_em = now() where id = p_reserva;
  perform set_config('temgas.sistema', '', true);
end $$;
revoke execute on function cancelar_reserva_loja(uuid) from public, anon;
grant execute on function cancelar_reserva_loja(uuid) to authenticated;

-- ---------- O cliente chega: "Estou na loja" ----------
-- Só conta a menos de 150 m do local exacto da loja.
create or replace function cheguei_a_loja(p_reserva uuid, p_lat double precision, p_lng double precision) returns int
language plpgsql security definer set search_path = public as $$
declare
  r reservas;
  ll lojas_local;
  metros double precision;
  nome_cliente text;
begin
  select * into r from reservas where id = p_reserva for update;
  if r.id is null or r.comprador_id <> auth.uid() then raise exception 'Sem permissão'; end if;
  if r.estado <> 'pendente' or r.expira_em <= now() then raise exception 'Esta reserva já terminou.'; end if;
  select * into ll from lojas_local where loja_id = r.loja_id;
  if ll.loja_id is null then raise exception 'A loja não tem local gravado.'; end if;

  metros := 2 * 6371000 * asin(sqrt(
    power(sin(radians(p_lat - ll.lat) / 2), 2)
    + cos(radians(ll.lat)) * cos(radians(p_lat)) * power(sin(radians(p_lng - ll.lng) / 2), 2)));
  if metros > 150 then
    return round(metros)::int;   -- longe demais: a app diz a distância
  end if;

  if r.cheguei_em is null then
    perform set_config('temgas.sistema', 'sim', true);
    update reservas set cheguei_em = now() where id = p_reserva;
    perform set_config('temgas.sistema', '', true);
    select nome into nome_cliente from perfis where id = r.comprador_id;
    perform enviar_push((select dono_id from lojas where id = r.loja_id), 'Cliente na loja 📍',
      coalesce(nome_cliente, 'O cliente') || ' chegou. Pede-lhe o código e confirma na app.');
  end if;
  return 0;
end $$;
revoke execute on function cheguei_a_loja(uuid, double precision, double precision) from public, anon;
grant execute on function cheguei_a_loja(uuid, double precision, double precision) to authenticated;

-- ---------- Levantar com o código ----------
-- Se o cliente tocou em "Estou na loja", a loja ainda tem 30 minutos depois da hora.
create or replace function confirmar_levantamento(p_codigo text) returns json
language plpgsql security definer set search_path = public as $$
declare
  minha lojas;
  r reservas;
  nome_cliente text;
begin
  select * into minha from lojas where dono_id = auth.uid();
  if minha.id is null then raise exception 'Não tens loja'; end if;
  if (select count(*) from tentativas_levantamento where loja_id = minha.id and em > now() - interval '1 hour') >= 10 then
    return json_build_object('resultado', 'bloqueado');
  end if;

  select rv.* into r from reservas rv join codigos_reserva c on c.reserva_id = rv.id
    where rv.loja_id = minha.id and rv.estado = 'pendente'
      and (rv.expira_em > now() or (rv.cheguei_em is not null and rv.expira_em > now() - interval '30 minutes'))
      and c.codigo = trim(coalesce(p_codigo, ''))
    for update of rv;
  if r.id is null then
    insert into tentativas_levantamento (loja_id) values (minha.id);
    return json_build_object('resultado', 'errado');
  end if;

  perform set_config('temgas.codigo_ok', 'sim', true);
  update reservas set estado = 'levantada' where id = r.id;
  perform set_config('temgas.codigo_ok', '', true);
  update lojas set
    stock_6kg  = greatest(0, stock_6kg  - case when r.tamanho = '6kg'  then r.quantidade else 0 end),
    stock_12kg = greatest(0, stock_12kg - case when r.tamanho = '12kg' then r.quantidade else 0 end)
  where id = minha.id;
  select nome into nome_cliente from perfis where id = r.comprador_id;
  return json_build_object('resultado', 'ok', 'nome', nome_cliente, 'tamanho', r.tamanho,
                           'quantidade', r.quantidade, 'desconto_kz', r.desconto_kz);
end $$;

-- ---------- Notificações ----------
create or replace function avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dono uuid;
  nome_cliente text;
  nome_loja text;
  botijas text := new.quantidade || '× botija de ' || replace(new.tamanho, 'kg', ' kg');
begin
  select dono_id, nome into dono, nome_loja from lojas where id = new.loja_id;
  if tg_op = 'INSERT' then
    select nome into nome_cliente from perfis where id = new.comprador_id;
    perform enviar_push(dono, 'Pedido "Vou buscar" 🔔',
      coalesce(nome_cliente, 'Um cliente') || ' quer ' || botijas || '. Abre a app e confirma em 5 minutos se tens.');
  elsif new.estado <> old.estado then
    if new.estado = 'pendente' then
      perform enviar_push(new.comprador_id, 'A loja confirmou ✅',
        nome_loja || ' guardou ' || botijas || ' para ti durante 1 hora. Vê o caminho e o código na app.');
    elsif new.estado = 'recusada' then
      perform enviar_push(new.comprador_id, 'A loja não confirmou',
        nome_loja || ' não tem ' || botijas || ' agora. Tenta outra loja no mapa.');
    elsif new.estado = 'cancelada_loja' then
      perform enviar_push(new.comprador_id, 'A loja cancelou a reserva',
        nome_loja || ' cancelou. Desculpa! Tenta outra loja no mapa.');
    elsif new.estado = 'levantada' then
      perform enviar_push(new.comprador_id, 'Botija levantada ✅',
        'Obrigado por comprares na ' || nome_loja || ' pelo Tem Gás! Avalia a loja na app.');
    elsif new.estado = 'cancelada' then
      perform enviar_push(dono, 'Reserva cancelada', 'O cliente cancelou a reserva.');
    end if;
  end if;
  return new;
end $$;
