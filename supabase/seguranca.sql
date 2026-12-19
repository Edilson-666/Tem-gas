-- =====================================================================
-- Tem Gás — proteção contra golpes (correr uma vez no SQL Editor; pode correr outra vez)
--   1. Código de entrega: o pedido só fica "entregue" com o código do comprador
--      (ou quando o próprio comprador confirma "Recebi o gás").
--   2. Denúncias: 3 pessoas diferentes denunciam -> a loja/mota fica escondida até a equipa ver.
--   3. Limites: 1 pedido em curso de cada vez; contas novas até 3 pedidos por dia.
-- =====================================================================

-- ---------- 1. Código de entrega ----------
create table if not exists codigos_entrega (
  pedido_id   uuid primary key references pedidos (id) on delete cascade,
  codigo      text not null,
  tentativas  int not null default 0
);
alter table codigos_entrega enable row level security;
-- Só o comprador vê o código (o motoqueiro nunca o vê: tem de o pedir ao cliente).
drop policy if exists "o meu código" on codigos_entrega;
create policy "o meu código" on codigos_entrega for select to authenticated
  using (exists (select 1 from pedidos p where p.id = codigos_entrega.pedido_id and p.comprador_id = auth.uid()));
grant select on table codigos_entrega to authenticated;

create or replace function criar_codigo_entrega() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into codigos_entrega (pedido_id, codigo)
  values (new.id, lpad((floor(random() * 10000))::int::text, 4, '0'));
  return new;
end $$;
drop trigger if exists pedidos_codigo on pedidos;
create trigger pedidos_codigo after insert on pedidos for each row execute function criar_codigo_entrega();

-- Regras de estado (substitui a versão anterior):
--   motoqueiro: pendente -> aceite | recusado ; aceite -> entregue (só com o código certo)
--   comprador:  pendente | aceite -> cancelado ; aceite -> entregue ("Recebi o gás")
create or replace function validar_pedido() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  eu uuid := auth.uid();
begin
  if new.comprador_id <> old.comprador_id or new.mota_id <> old.mota_id
     or new.tamanho <> old.tamanho or new.quantidade <> old.quantidade then
    raise exception 'Só o estado do pedido pode ser alterado';
  end if;

  if new.estado = old.estado then
    return new;
  end if;

  if eu = old.mota_id then
    if not ((old.estado = 'pendente' and new.estado in ('aceite', 'recusado'))
         or (old.estado = 'aceite' and new.estado = 'entregue'
             and coalesce(current_setting('temgas.codigo_ok', true), '') = 'sim')) then
      raise exception 'Mudança de estado não permitida';
    end if;
  elsif eu = old.comprador_id then
    if not ((old.estado in ('pendente', 'aceite') and new.estado = 'cancelado')
         or (old.estado = 'aceite' and new.estado = 'entregue')) then
      raise exception 'Mudança de estado não permitida';
    end if;
  else
    raise exception 'Sem permissão';
  end if;

  if new.estado = 'entregue' then
    update motas set
      stock_6kg  = greatest(0, stock_6kg  - case when new.tamanho = '6kg'  then new.quantidade else 0 end),
      stock_12kg = greatest(0, stock_12kg - case when new.tamanho = '12kg' then new.quantidade else 0 end)
    where id = new.mota_id;
  end if;

  return new;
end $$;

-- O motoqueiro confirma a entrega com o código que o cliente lhe diz.
-- Devolve 'ok', 'errado' ou 'bloqueado' (5 tentativas erradas: o cliente confirma na app).
create or replace function confirmar_entrega(p_pedido uuid, p_codigo text) returns text
language plpgsql security definer set search_path = public as $$
declare
  p pedidos;
  c codigos_entrega;
begin
  select * into p from pedidos where id = p_pedido for update;
  if p.id is null or p.mota_id <> auth.uid() then raise exception 'Sem permissão'; end if;
  if p.estado <> 'aceite' then raise exception 'O pedido não está aceite'; end if;

  select * into c from codigos_entrega where pedido_id = p_pedido for update;
  if c.pedido_id is null then raise exception 'Pedido sem código'; end if;
  if c.tentativas >= 5 then return 'bloqueado'; end if;

  if c.codigo <> trim(coalesce(p_codigo, '')) then
    update codigos_entrega set tentativas = tentativas + 1 where pedido_id = p_pedido;
    return case when c.tentativas + 1 >= 5 then 'bloqueado' else 'errado' end;
  end if;

  perform set_config('temgas.codigo_ok', 'sim', true);
  update pedidos set estado = 'entregue' where id = p_pedido;
  perform set_config('temgas.codigo_ok', '', true);
  return 'ok';
end $$;
revoke execute on function confirmar_entrega(uuid, text) from public, anon;
grant execute on function confirmar_entrega(uuid, text) to authenticated;

-- ---------- 3. Limites de pedidos ----------
create or replace function limitar_pedidos() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  conta_nova boolean;
begin
  if new.comprador_id = new.mota_id then
    raise exception 'Não podes fazer um pedido à tua própria mota';
  end if;
  if exists (select 1 from pedidos where comprador_id = new.comprador_id and estado in ('pendente', 'aceite')) then
    raise exception 'Já tens um pedido em curso. Espera que termine ou cancela-o.';
  end if;
  select created_at > now() - interval '3 days' into conta_nova from auth.users where id = new.comprador_id;
  if coalesce(conta_nova, true)
     and (select count(*) from pedidos where comprador_id = new.comprador_id and criado_em > now() - interval '24 hours') >= 3 then
    raise exception 'Contas novas podem fazer até 3 pedidos por dia.';
  end if;
  return new;
end $$;
drop trigger if exists pedidos_limitar on pedidos;
create trigger pedidos_limitar before insert on pedidos for each row execute function limitar_pedidos();

-- ---------- 2. Denúncias ----------
alter table lojas add column if not exists oculta boolean not null default false;
alter table motas add column if not exists oculta boolean not null default false;

-- "verificada" e "oculta" só mudam pela equipa (Table Editor) ou pelo próprio servidor.
create or replace function proteger_verificada() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon')
     and coalesce(current_setting('temgas.sistema', true), '') <> 'sim' then
    if tg_op = 'INSERT' then
      new.verificada := false;
      new.oculta := false;
    else
      new.verificada := old.verificada;
      new.oculta := old.oculta;
    end if;
  end if;
  return new;
end $$;

create table if not exists denuncias (
  id         uuid primary key default gen_random_uuid(),
  autor_id   uuid not null default auth.uid() references perfis (id) on delete cascade,
  loja_id    uuid references lojas (id) on delete cascade,
  mota_id    uuid references motas (id) on delete cascade,
  motivo     text not null check (motivo in ('golpe', 'pagamento_adiantado', 'sem_gas', 'preco_errado', 'local_falso', 'mau_atendimento', 'outro')),
  detalhe    text check (char_length(detalhe) <= 500),
  criado_em  timestamptz not null default now(),
  check ((loja_id is null) <> (mota_id is null)),
  unique (autor_id, loja_id),
  unique (autor_id, mota_id)
);
alter table denuncias enable row level security;
drop policy if exists "denunciar" on denuncias;
create policy "denunciar" on denuncias for insert to authenticated with check (
  denuncias.autor_id = auth.uid()
  and coalesce(denuncias.mota_id, '00000000-0000-0000-0000-000000000000'::uuid) <> auth.uid()
  and not exists (select 1 from lojas l where l.id = denuncias.loja_id and l.dono_id = auth.uid())
);
drop policy if exists "as minhas denúncias" on denuncias;
create policy "as minhas denúncias" on denuncias for select to authenticated using (denuncias.autor_id = auth.uid());
grant select, insert on table denuncias to authenticated;

-- 3 pessoas diferentes -> esconde a loja/mota (a equipa revê no Table Editor: oculta = false para voltar)
create or replace function esconder_denunciados() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  perform set_config('temgas.sistema', 'sim', true);
  if new.loja_id is not null and (select count(distinct autor_id) from denuncias where loja_id = new.loja_id) >= 3 then
    update lojas set oculta = true where id = new.loja_id;
  end if;
  if new.mota_id is not null and (select count(distinct autor_id) from denuncias where mota_id = new.mota_id) >= 3 then
    update motas set oculta = true where id = new.mota_id;
  end if;
  perform set_config('temgas.sistema', '', true);
  return new;
end $$;
drop trigger if exists denuncias_esconder on denuncias;
create trigger denuncias_esconder after insert on denuncias for each row execute function esconder_denunciados();

-- Escondidas não aparecem a ninguém (só ao dono)
drop policy if exists "ver lojas" on lojas;
create policy "ver lojas" on lojas for select to authenticated using (not oculta or dono_id = auth.uid());
drop policy if exists "ver motas" on motas;
create policy "ver motas" on motas for select to authenticated
  using (id = auth.uid()
    or (not oculta and (disponivel
        or exists (select 1 from pedidos p where p.mota_id = motas.id
                   and p.comprador_id = auth.uid() and p.estado in ('pendente', 'aceite')))));
