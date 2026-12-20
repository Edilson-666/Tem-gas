-- =====================================================================
-- Tem Gás — as botijas pelo nome que se usa em Angola: gás laranja (12 kg) e gás azul (6 kg)
-- (também no fim de schema.sql). Muda só os textos das notificações e das mensagens.
-- =====================================================================
create or replace function nome_gas(t text) returns text
language sql immutable as $$
  select case t when '12kg' then 'gás laranja' when '6kg' then 'gás azul' else t end;
$$;

create or replace function avisar_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform enviar_push(new.mota_id, 'Novo pedido de gás 🔔',
      new.quantidade || '× botija de ' || nome_gas(new.tamanho) || coalesce(' — ' || nullif(new.referencia, ''), ''));
  elsif new.estado <> old.estado then
    if new.estado = 'aceite' then
      perform enviar_push(new.comprador_id, 'Pedido aceite ✅', 'O motoqueiro está a caminho com o teu gás.');
    elsif new.estado = 'recusado' then
      perform enviar_push(new.comprador_id, 'Pedido recusado', 'Este motoqueiro não pode agora. Tenta outra mota no mapa.');
    elsif new.estado = 'entregue' then
      perform enviar_push(new.comprador_id, 'Gás entregue 🔥', 'Obrigado por usares o Tem Gás!');
    elsif new.estado = 'cancelado' then
      perform enviar_push(new.mota_id, 'Pedido cancelado', 'O cliente cancelou o pedido.');
    end if;
  end if;
  return new;
end $$;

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
    raise exception 'Já não há % botija(s) de % livres nesta loja.', new.quantidade, nome_gas(new.tamanho);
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
      greatest(stock - guardadas, 0), nome_gas(r.tamanho);
  end if;

  update reservas set estado = 'pendente', aceite_em = now(), expira_em = now() + interval '1 hour'
    where id = p_reserva;
  perform set_config('temgas.sistema', '', true);
  return 'aceite';
end $$;

create or replace function avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dono uuid;
  nome_cliente text;
  nome_loja text;
  botijas text := new.quantidade || '× botija de ' || nome_gas(new.tamanho);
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

