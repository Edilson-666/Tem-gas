-- =====================================================================
-- Tem Gás — notificações (correr uma vez no SQL Editor do Supabase)
-- O servidor envia as notificações pelo serviço gratuito do Expo.
-- =====================================================================

-- Permite ao Postgres fazer pedidos à internet
create extension if not exists pg_net;

-- O "endereço" de notificações do telemóvel de cada pessoa
create table if not exists tokens_push (
  perfil_id       uuid primary key references perfis (id) on delete cascade,
  token           text not null,
  actualizado_em  timestamptz not null default now()
);
alter table tokens_push enable row level security;
drop policy if exists "o meu token" on tokens_push;
create policy "o meu token" on tokens_push for all to authenticated
  using (perfil_id = auth.uid()) with check (perfil_id = auth.uid());
grant select, insert, update, delete on table tokens_push to authenticated;

-- Envia uma notificação a uma pessoa (se ela tiver a app com notificações ativas)
create or replace function enviar_push(destino uuid, titulo text, corpo text)
returns void language plpgsql security definer set search_path = public as $$
declare t text;
begin
  select token into t from tokens_push where perfil_id = destino;
  if t is null then return; end if;
  perform net.http_post(
    url := 'https://exp.host/--/api/v2/push/send',
    body := jsonb_build_object('to', t, 'title', titulo, 'body', corpo,
                               'sound', 'default', 'channelId', 'pedidos', 'priority', 'high'),
    headers := '{"Content-Type": "application/json"}'::jsonb
  );
end $$;
-- Só o próprio servidor pode chamar esta função (ninguém pode enviar notificações pela app)
revoke execute on function enviar_push(uuid, text, text) from public, anon, authenticated;

-- Pedidos: novo pedido → motoqueiro; mudança de estado → a outra pessoa
create or replace function avisar_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if tg_op = 'INSERT' then
    perform enviar_push(new.mota_id, 'Novo pedido de gás 🔔',
      new.quantidade || '× botija de ' || new.tamanho || coalesce(' — ' || nullif(new.referencia, ''), ''));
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
drop trigger if exists pedidos_avisar on pedidos;
create trigger pedidos_avisar after insert or update on pedidos for each row execute function avisar_pedido();

-- Lojas: quando voltam a ter gás, avisa quem pediu "avisa-me" (e o aviso fica cumprido)
create or replace function avisar_voltou_gas() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if old.stock_6kg + old.stock_12kg = 0 and new.stock_6kg + new.stock_12kg > 0 then
    for a in select comprador_id from avisos where loja_id = new.id loop
      perform enviar_push(a.comprador_id, new.nome || ' já tem gás! 🟢',
        'Corre antes que acabe.' || coalesce(' ' || nullif(new.referencia, ''), ''));
    end loop;
    delete from avisos where loja_id = new.id;
  end if;
  return new;
end $$;
drop trigger if exists lojas_avisar on lojas;
create trigger lojas_avisar after update on lojas for each row execute function avisar_voltou_gas();
