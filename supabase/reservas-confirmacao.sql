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
-- Cliente que não dá o código:
--   se a loja aceitou e o código não foi confirmado até 1 hora depois (+ 2 horas de
--   margem para a loja o escrever, se a internet falhar), o cliente fica 30 dias sem
--   reservar nem pedir gás às motas. A equipa pode perdoar: reservas.perdoada = true
--   (Table Editor).
--
-- Loja: cancelar depois de aceitar ("Já não tenho") dá uma advertência;
--   3 em 30 dias -> 7 dias fora do mapa (contados a partir da última).
--
-- Cancelamentos do cliente no mesmo dia (hora de Luanda):
--   1.º -> espera 10 minutos ; 2.º -> espera 1 hora ; 3.º -> só no dia seguinte
-- =====================================================================

-- ---------- Colunas e estados ----------
alter table reservas add column if not exists aceite_em    timestamptz;
alter table reservas add column if not exists cancelada_em timestamptz;
alter table reservas add column if not exists perdoada     boolean not null default false;
alter table reservas drop column if exists cheguei_em;   -- "Estou na loja" foi retirado

alter table reservas drop constraint if exists reservas_estado_check;
alter table reservas add constraint reservas_estado_check
  check (estado in ('aguarda', 'pendente', 'levantada', 'recusada', 'cancelada', 'cancelada_loja'));
alter table reservas alter column estado set default 'aguarda';

-- ---------- Cliente que não deu o código: 30 dias ----------
drop function if exists advertencias_comprador(uuid);
create or replace function comprador_bloqueado_ate(p_id uuid) returns timestamptz
language sql stable security definer set search_path = public as $$
  select max(expira_em) + interval '2 hours' + interval '30 days' from reservas
  where comprador_id = p_id and estado = 'pendente' and not perdoada
    and expira_em < now() - interval '2 hours'
  having max(expira_em) + interval '2 hours' + interval '30 days' > now();
$$;
revoke execute on function comprador_bloqueado_ate(uuid) from public, anon, authenticated;

-- ---------- Advertências da loja ----------
create or replace function advertencias_loja(p_loja uuid)
returns table (total int, ultima timestamptz)
language sql stable security definer set search_path = public as $$
  select count(*)::int, max(cancelada_em) from reservas
  where loja_id = p_loja and estado = 'cancelada_loja' and not perdoada
    and cancelada_em > now() - interval '30 days';
$$;
revoke execute on function advertencias_loja(uuid) from public, anon, authenticated;

-- Até quando está bloqueada (null = não está)
create or replace function bloqueado_ate(total int, ultima timestamptz) returns timestamptz
language sql stable as $$
  select case when total >= 3 and ultima + interval '7 days' > now() then ultima + interval '7 days' end;
$$;

create or replace function loja_bloqueada(p_loja uuid) returns boolean
language sql stable security definer set search_path = public as $$
  select bloqueado_ate(a.total, a.ultima) is not null from advertencias_loja(p_loja) a;
$$;
grant execute on function loja_bloqueada(uuid) to authenticated;

-- Para a app: o meu bloqueio (cliente) e as advertências da minha loja
drop function if exists minhas_advertencias();
create or replace function minhas_advertencias() returns json
language plpgsql stable security definer set search_path = public as $$
declare
  l_total int := 0;
  l_ultima timestamptz;
  minha uuid;
begin
  select id into minha from lojas where dono_id = auth.uid();
  if minha is not null then
    select total, ultima into l_total, l_ultima from advertencias_loja(minha);
  end if;
  return json_build_object(
    'comprador_bloqueado_ate', comprador_bloqueado_ate(auth.uid()),
    'loja', l_total, 'loja_bloqueada_ate', bloqueado_ate(l_total, l_ultima));
end $$;
revoke execute on function minhas_advertencias() from public, anon;
grant execute on function minhas_advertencias() to authenticated;

-- Lojas com 3 advertências ficam escondidas do mapa (o dono continua a ver a sua)
drop policy if exists "ver lojas" on lojas;
create policy "ver lojas" on lojas for select to authenticated
  using (dono_id = auth.uid() or (not oculta and not loja_bloqueada(id)));

-- Pedidos às motas: bloqueados também durante os 30 dias
create or replace function limitar_pedidos() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  conta_nova boolean;
  m motas;
  ate timestamptz;
begin
  if new.comprador_id = new.mota_id then
    raise exception 'Não podes fazer um pedido à tua própria mota';
  end if;
  ate := comprador_bloqueado_ate(new.comprador_id);
  if ate is not null then
    raise exception 'Não deste o código de uma reserva na loja. Só podes voltar a pedir gás a %.',
      to_char(ate at time zone 'Africa/Luanda', 'DD/MM');
  end if;
  select * into m from motas where id = new.mota_id;
  if m.id is null or m.oculta or not m.disponivel or m.actualizado_em < now() - interval '15 minutes' then
    raise exception 'Esta mota não está disponível agora.';
  end if;
  if exists (select 1 from pedidos where comprador_id = new.comprador_id and estado in ('pendente', 'aceite')) then
    raise exception 'Já tens um pedido em curso. Espera que termine ou cancela-o.';
  end if;
  if (select count(*) from pedidos where comprador_id = new.comprador_id and estado = 'cancelado'
        and actualizado_em > now() - interval '24 hours') >= 3 then
    raise exception 'Cancelaste muitos pedidos hoje. Tenta outra vez amanhã.';
  end if;
  select created_at > now() - interval '3 days' into conta_nova from auth.users where id = new.comprador_id;
  if (select count(*) from pedidos where comprador_id = new.comprador_id and criado_em > now() - interval '24 hours')
     >= (case when coalesce(conta_nova, true) then 3 else 10 end) then
    raise exception 'Chegaste ao limite de pedidos por hoje.';
  end if;
  return new;
end $$;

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

  -- Não deu o código de uma reserva: 30 dias sem reservar
  ate := comprador_bloqueado_ate(new.comprador_id);
  if ate is not null then
    raise exception 'Não deste o código de uma reserva na loja. Só podes voltar a reservar a %.',
      to_char(ate at time zone 'Africa/Luanda', 'DD/MM');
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
  -- A equipa (Table Editor / SQL Editor, sem sessão da app) pode mudar tudo, ex.: perdoada
  if sistema or coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;

  if new.expira_em is distinct from old.expira_em or new.aceite_em is distinct from old.aceite_em
     or new.perdoada is distinct from old.perdoada or new.cancelada_em is distinct from old.cancelada_em then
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

-- "Estou na loja" foi retirado: vale só o código
drop function if exists cheguei_a_loja(uuid, double precision, double precision);

-- ---------- Levantar com o código ----------
-- A loja ainda pode escrever o código até 2 horas depois da hora (se a internet falhou).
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
      and rv.expira_em > now() - interval '2 hours'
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
        nome_loja || ' guardou ' || botijas || ' para ti. Dá o código na loja até às '
        || to_char(new.expira_em at time zone 'Africa/Luanda', 'HH24:MI')
        || ', senão ficas 30 dias sem usar o Tem Gás.');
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
