-- =====================================================================
-- Tem Gás — "Vou buscar": reservas nas lojas com código de levantamento,
-- contador de clientes do Tem Gás e Bónus Tem Gás (desconto da loja).
-- (correr uma vez no SQL Editor do Supabase; pode correr outra vez sem problema)
-- =====================================================================

-- Bónus Tem Gás: desconto em Kz por botija que a loja dá a quem reserva pela app (0 = sem bónus)
alter table lojas add column if not exists desconto_kz int not null default 0;
do $$ begin
  alter table lojas add constraint lojas_desconto_kz_check check (desconto_kz between 0 and 5000);
exception when duplicate_object then null;
end $$;

create table if not exists reservas (
  id            uuid primary key default gen_random_uuid(),
  comprador_id  uuid not null default auth.uid() references perfis (id) on delete cascade,
  loja_id       uuid not null references lojas (id) on delete cascade,
  tamanho       text not null check (tamanho in ('6kg', '12kg')),
  quantidade    int not null default 1 check (quantidade between 1 and 3),
  desconto_kz   int not null default 0,
  estado        text not null default 'pendente' check (estado in ('pendente', 'levantada', 'cancelada')),
  criado_em     timestamptz not null default now(),
  expira_em     timestamptz not null default now() + interval '1 hour',
  levantada_em  timestamptz
);
create index if not exists reservas_loja_idx on reservas (loja_id, estado, expira_em);
create index if not exists reservas_comprador_idx on reservas (comprador_id, estado);

-- O código: só o comprador o vê (a loja escreve-o quando o cliente o mostra no balcão)
create table if not exists codigos_reserva (
  reserva_id  uuid primary key references reservas (id) on delete cascade,
  loja_id     uuid not null references lojas (id) on delete cascade,
  codigo      text not null
);
create table if not exists tentativas_levantamento (
  loja_id  uuid not null references lojas (id) on delete cascade,
  em       timestamptz not null default now()
);

alter table reservas enable row level security;
alter table codigos_reserva enable row level security;
alter table tentativas_levantamento enable row level security;   -- sem políticas: só o servidor mexe

drop policy if exists "ver reservas" on reservas;
create policy "ver reservas" on reservas for select to authenticated using (
  reservas.comprador_id = auth.uid()
  or exists (select 1 from lojas l where l.id = reservas.loja_id and l.dono_id = auth.uid())
);
drop policy if exists "reservar" on reservas;
create policy "reservar" on reservas for insert to authenticated
  with check (reservas.comprador_id = auth.uid() and reservas.estado = 'pendente');
drop policy if exists "cancelar a minha reserva" on reservas;
create policy "cancelar a minha reserva" on reservas for update to authenticated
  using (reservas.comprador_id = auth.uid());
grant select, insert, update on table reservas to authenticated;

drop policy if exists "o meu código de levantamento" on codigos_reserva;
create policy "o meu código de levantamento" on codigos_reserva for select to authenticated
  using (exists (select 1 from reservas r where r.id = codigos_reserva.reserva_id and r.comprador_id = auth.uid()));
grant select on table codigos_reserva to authenticated;

-- A loja vê o nome de quem reservou
drop policy if exists "clientes da minha loja" on perfis;
create policy "clientes da minha loja" on perfis for select to authenticated using (
  exists (select 1 from reservas r join lojas l on l.id = r.loja_id
          where r.comprador_id = perfis.id and l.dono_id = auth.uid())
);

-- Antes de reservar: regras e disponibilidade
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
  select created_at > now() - interval '3 days' into conta_nova from auth.users where id = new.comprador_id;
  if coalesce(conta_nova, true)
     and (select count(*) from reservas where comprador_id = new.comprador_id and criado_em > now() - interval '24 hours') >= 3 then
    raise exception 'Contas novas podem fazer até 3 reservas por dia.';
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
drop trigger if exists reservas_preparar on reservas;
create trigger reservas_preparar before insert on reservas for each row execute function preparar_reserva();

-- Depois de reservar: código de 4 números, diferente dos outros códigos activos da mesma loja
create or replace function criar_codigo_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare c text;
begin
  loop
    c := lpad((floor(random() * 10000))::int::text, 4, '0');
    exit when not exists (
      select 1 from codigos_reserva cr join reservas r on r.id = cr.reserva_id
      where cr.loja_id = new.loja_id and cr.codigo = c and r.estado = 'pendente' and r.expira_em > now());
  end loop;
  insert into codigos_reserva (reserva_id, loja_id, codigo) values (new.id, new.loja_id, c);
  return new;
end $$;
drop trigger if exists reservas_codigo on reservas;
create trigger reservas_codigo after insert on reservas for each row execute function criar_codigo_reserva();

-- Mudanças: o cliente só cancela; "levantada" só com o código certo (função abaixo)
create or replace function validar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.comprador_id <> old.comprador_id or new.loja_id <> old.loja_id or new.tamanho <> old.tamanho
     or new.quantidade <> old.quantidade or new.desconto_kz <> old.desconto_kz
     or new.criado_em <> old.criado_em or new.expira_em <> old.expira_em then
    raise exception 'Só o estado da reserva pode mudar';
  end if;
  if new.estado = old.estado then return new; end if;
  if old.estado <> 'pendente' then raise exception 'Esta reserva já terminou'; end if;
  if new.estado = 'levantada' and coalesce(current_setting('temgas.codigo_ok', true), '') = 'sim' then
    new.levantada_em := now();
    return new;
  end if;
  if new.estado = 'cancelada' and auth.uid() = old.comprador_id then return new; end if;
  raise exception 'Mudança não permitida';
end $$;
drop trigger if exists reservas_validar on reservas;
create trigger reservas_validar before update on reservas for each row execute function validar_reserva();

-- A loja escreve o código que o cliente mostra. Devolve o resultado e os dados da reserva.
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
    where rv.loja_id = minha.id and rv.estado = 'pendente' and rv.expira_em > now()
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
revoke execute on function confirmar_levantamento(text) from public, anon;
grant execute on function confirmar_levantamento(text) to authenticated;

-- Notificações
create or replace function avisar_reserva() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  dono uuid;
  nome_cliente text;
  nome_loja text;
begin
  select dono_id, nome into dono, nome_loja from lojas where id = new.loja_id;
  if tg_op = 'INSERT' then
    select nome into nome_cliente from perfis where id = new.comprador_id;
    perform enviar_push(dono, 'Cliente a caminho 🚶',
      coalesce(nome_cliente, 'Um cliente') || ' vem buscar ' || new.quantidade || '× botija de '
      || replace(new.tamanho, 'kg', ' kg') || '. Fica reservada durante 1 hora.');
  elsif new.estado <> old.estado then
    if new.estado = 'levantada' then
      perform enviar_push(new.comprador_id, 'Botija levantada ✅',
        'Obrigado por comprares na ' || nome_loja || ' pelo Tem Gás! Avalia a loja na app.');
    elsif new.estado = 'cancelada' then
      perform enviar_push(dono, 'Reserva cancelada', 'O cliente cancelou a reserva.');
    end if;
  end if;
  return new;
end $$;
drop trigger if exists reservas_avisar on reservas;
create trigger reservas_avisar after insert or update on reservas for each row execute function avisar_reserva();

-- Avaliações de lojas: só quem levantou lá uma botija pelo Tem Gás
drop policy if exists "avaliar" on avaliacoes;
create policy "avaliar" on avaliacoes for insert to authenticated with check (
  avaliacoes.autor_id = auth.uid() and (
    (avaliacoes.loja_id is not null
      and exists (select 1 from reservas r where r.loja_id = avaliacoes.loja_id
                  and r.comprador_id = auth.uid() and r.estado = 'levantada'))
    or
    (avaliacoes.mota_id is not null
      and exists (select 1 from pedidos p
                  where p.id = avaliacoes.pedido_id and p.comprador_id = auth.uid()
                    and p.mota_id = avaliacoes.mota_id and p.estado = 'entregue'))
  )
);
drop policy if exists "mudar a minha avaliação" on avaliacoes;
create policy "mudar a minha avaliação" on avaliacoes for update to authenticated
  using (avaliacoes.autor_id = auth.uid())
  with check (
    avaliacoes.autor_id = auth.uid() and avaliacoes.loja_id is not null
    and exists (select 1 from reservas r where r.loja_id = avaliacoes.loja_id
                and r.comprador_id = auth.uid() and r.estado = 'levantada')
  );

-- Tempo real: a loja vê os clientes a chegar sem recarregar
do $$ begin
  alter publication supabase_realtime add table reservas;
exception when duplicate_object then null;
end $$;
