-- =====================================================================
-- Correcções de segurança (corre DEPOIS de local-escondido.sql)
-- Pode correr-se mais do que uma vez.
--
-- 1. Denúncias: só contam para esconder quem já teve contacto com a loja/mota
--    e tem conta com mais de 7 dias (3 contas falsas já não chegam).
-- 2. Pedidos: só a motas disponíveis e não escondidas; limites de cancelamentos.
-- 3. Reservas: limites de cancelamentos e de reservas por dia.
-- 4. Telefone: sai da tabela perfis; só se vê com um pedido em curso.
-- 5. Fotos das lojas: o bucket deixa de ser público; só quem pode ver o local
--    exacto consegue abrir a foto (links temporários).
-- =====================================================================

-- ---------- 1. Denúncias ----------
create or replace function esconder_denunciados() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('temgas.sistema', 'sim', true);
  if new.loja_id is not null and (
      select count(distinct d.autor_id) from denuncias d
      join auth.users u on u.id = d.autor_id
      where d.loja_id = new.loja_id
        and u.created_at < now() - interval '7 days'
        and exists (select 1 from reservas r where r.loja_id = d.loja_id and r.comprador_id = d.autor_id)
    ) >= 3 then
    update lojas set oculta = true where id = new.loja_id;
  end if;
  if new.mota_id is not null and (
      select count(distinct d.autor_id) from denuncias d
      join auth.users u on u.id = d.autor_id
      where d.mota_id = new.mota_id
        and u.created_at < now() - interval '7 days'
        and exists (select 1 from pedidos p where p.mota_id = d.mota_id and p.comprador_id = d.autor_id)
    ) >= 3 then
    update motas set oculta = true where id = new.mota_id;
  end if;
  perform set_config('temgas.sistema', '', true);
  return new;
end $$;

-- ---------- 2. Pedidos ----------
create or replace function limitar_pedidos() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  conta_nova boolean;
  m motas;
begin
  if new.comprador_id = new.mota_id then
    raise exception 'Não podes fazer um pedido à tua própria mota';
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
drop trigger if exists pedidos_limitar on pedidos;
create trigger pedidos_limitar before insert on pedidos for each row execute function limitar_pedidos();

-- ---------- 3. Reservas ----------
create or replace function preparar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  l lojas;
  stock int;
  reservadas int;
  conta_nova boolean;
begin
  select * into l from lojas where id = new.loja_id;
  if l.id is null or l.oculta then raise exception 'Esta loja não está disponível.'; end if;
  if l.dono_id = new.comprador_id then raise exception 'Não podes reservar na tua própria loja.'; end if;
  if exists (select 1 from reservas where comprador_id = new.comprador_id and estado = 'pendente' and expira_em > now()) then
    raise exception 'Já tens uma reserva activa. Levanta-a ou cancela-a primeiro.';
  end if;
  -- Reservar e cancelar logo a seguir mostrava o local exacto de qualquer loja: limitar.
  if (select count(*) from reservas where comprador_id = new.comprador_id and estado = 'cancelada'
        and criado_em > now() - interval '24 hours') >= 2 then
    raise exception 'Cancelaste muitas reservas hoje. Tenta outra vez amanhã.';
  end if;
  select created_at > now() - interval '3 days' into conta_nova from auth.users where id = new.comprador_id;
  if (select count(*) from reservas where comprador_id = new.comprador_id and criado_em > now() - interval '24 hours')
     >= (case when coalesce(conta_nova, true) then 3 else 6 end) then
    raise exception 'Chegaste ao limite de reservas por hoje.';
  end if;

  stock := case when new.tamanho = '6kg' then l.stock_6kg else l.stock_12kg end;
  select coalesce(sum(quantidade), 0) into reservadas from reservas
    where loja_id = new.loja_id and tamanho = new.tamanho and estado = 'pendente' and expira_em > now();
  if stock - reservadas < new.quantidade then
    raise exception 'Já não há botijas de % livres nesta loja.', replace(new.tamanho, 'kg', ' kg');
  end if;

  new.estado := 'pendente';
  new.desconto_kz := l.desconto_kz;
  new.criado_em := now();
  new.expira_em := now() + interval '1 hour';
  new.levantada_em := null;
  return new;
end $$;

-- ---------- 4. Telefone ----------
-- Fica numa tabela à parte que ninguém lê directamente (sem políticas nem permissões).
create table if not exists contactos (
  perfil_id  uuid primary key references auth.users (id) on delete cascade,
  telefone   text not null
);
alter table contactos enable row level security;
revoke all on table contactos from anon, authenticated;

insert into contactos (perfil_id, telefone)
  select id, trim(telefone) from perfis where nullif(trim(telefone), '') is not null
  on conflict (perfil_id) do update set telefone = excluded.telefone;
update perfis set telefone = null where telefone is not null;

-- Quem grava o telefone no perfil (versões antigas da app incluídas): vai para contactos.
create or replace function guardar_contacto() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.telefone is not null then
    if auth.uid() is null or new.id = auth.uid() then
      if nullif(trim(new.telefone), '') is null then
        delete from contactos where perfil_id = new.id;
      else
        insert into contactos (perfil_id, telefone) values (new.id, trim(new.telefone))
          on conflict (perfil_id) do update set telefone = excluded.telefone;
      end if;
    end if;
    new.telefone := null;
  end if;
  return new;
end $$;
drop trigger if exists perfis_contacto on perfis;
create trigger perfis_contacto before insert or update on perfis for each row execute function guardar_contacto();

-- O telefone de alguém: o meu; o do motoqueiro que aceitou o meu pedido;
-- o do cliente que me fez um pedido (pendente ou aceite).
create or replace function telefone_de(p_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.telefone from contactos c
  where c.perfil_id = p_id and auth.uid() is not null and (
    p_id = auth.uid()
    or exists (select 1 from pedidos p where p.comprador_id = auth.uid() and p.mota_id = p_id and p.estado = 'aceite')
    or exists (select 1 from pedidos p where p.mota_id = auth.uid() and p.comprador_id = p_id
               and p.estado in ('pendente', 'aceite')));
$$;
revoke execute on function telefone_de(uuid) from public, anon;
grant execute on function telefone_de(uuid) to authenticated;

-- ---------- 5. Fotos das lojas ----------
update storage.buckets set public = false where id = 'fotos-lojas';

-- Guardar só o caminho do ficheiro (<id do dono>/<nome>), não o endereço público.
update lojas_local set foto_url = regexp_replace(foto_url, '^.*/fotos-lojas/', '')
  where foto_url like 'http%';

-- A foto tem de estar na pasta do dono da loja (ninguém aponta para a foto de outra loja).
create or replace function validar_foto_loja() returns trigger
language plpgsql security definer set search_path = public as $$
declare dono uuid;
begin
  if new.foto_url is not null then
    new.foto_url := regexp_replace(new.foto_url, '^.*/fotos-lojas/', '');
    select dono_id into dono from lojas where id = new.loja_id;
    if dono is null or new.foto_url not like dono::text || '/%' then
      raise exception 'Foto inválida';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists lojas_local_foto on lojas_local;
create trigger lojas_local_foto before insert or update on lojas_local
  for each row execute function validar_foto_loja();

-- Abrir a foto: quem consegue ler o local exacto dessa loja (o dono, ou quem reservou).
-- A consulta a lojas_local respeita as regras de lojas_local.
drop policy if exists "ver foto da loja reservada" on storage.objects;
create policy "ver foto da loja reservada" on storage.objects for select to authenticated using (
  bucket_id = 'fotos-lojas'
  and exists (select 1 from public.lojas_local ll where ll.foto_url = objects.name)
);
