-- =====================================================================
-- Tem Gás — base de dados (Supabase / PostgreSQL)
-- Correr uma vez no SQL Editor do projecto Supabase.
-- =====================================================================

-- ---------- Tipos ----------
create type papel as enum ('comprador', 'vendedor', 'motoqueiro');
create type estado_pedido as enum ('pendente', 'aceite', 'recusado', 'cancelado', 'entregue');

-- ---------- Perfis (um por utilizador) ----------
create table perfis (
  id         uuid primary key references auth.users on delete cascade,
  nome       text not null check (char_length(nome) between 2 and 60),
  telefone   text,
  papel      papel not null default 'comprador',
  criado_em  timestamptz not null default now()
);

-- ---------- Lojas / depósitos fixos ----------
create table lojas (
  id              uuid primary key default gen_random_uuid(),
  dono_id         uuid not null unique references perfis (id) on delete cascade,
  nome            text not null check (char_length(nome) between 2 and 80),
  referencia      text,                         -- ex.: "ao lado da escola, portão azul"
  lat             double precision not null,
  lng             double precision not null,
  foto_url        text,                         -- foto da frente do local
  stock_6kg       int not null default 0 check (stock_6kg >= 0),
  stock_12kg      int not null default 0 check (stock_12kg >= 0),
  preco_6kg       int check (preco_6kg >= 0),   -- em Kz
  preco_12kg      int check (preco_12kg >= 0),
  actualizado_em  timestamptz not null default now()
);

-- ---------- Motas de 3 rodas (uma por motoqueiro) ----------
create table motas (
  id              uuid primary key references perfis (id) on delete cascade,
  disponivel      boolean not null default false,
  lat             double precision,
  lng             double precision,
  stock_6kg       int not null default 0 check (stock_6kg >= 0),
  stock_12kg      int not null default 0 check (stock_12kg >= 0),
  preco_6kg       int check (preco_6kg >= 0),
  preco_12kg      int check (preco_12kg >= 0),
  actualizado_em  timestamptz not null default now()
);

-- ---------- Pedidos de entrega (comprador -> mota) ----------
create table pedidos (
  id              uuid primary key default gen_random_uuid(),
  comprador_id    uuid not null references perfis (id) on delete cascade,
  mota_id         uuid not null references motas (id) on delete cascade,
  tamanho         text not null check (tamanho in ('6kg', '12kg')),
  quantidade      int not null default 1 check (quantidade between 1 and 5),
  lat             double precision not null,   -- onde o comprador está
  lng             double precision not null,
  referencia      text,
  estado          estado_pedido not null default 'pendente',
  criado_em       timestamptz not null default now(),
  actualizado_em  timestamptz not null default now()
);
create index pedidos_mota_idx on pedidos (mota_id, estado);
create index pedidos_comprador_idx on pedidos (comprador_id, estado);

-- ---------- "Avisar-me quando tiver gás" ----------
create table avisos (
  comprador_id  uuid not null references perfis (id) on delete cascade,
  loja_id       uuid not null references lojas (id) on delete cascade,
  criado_em     timestamptz not null default now(),
  primary key (comprador_id, loja_id)
);

-- =====================================================================
-- Gatilhos
-- =====================================================================

-- Data de actualização automática
create function tocar_actualizado() returns trigger language plpgsql as $$
begin
  new.actualizado_em := now();
  return new;
end $$;

create trigger lojas_tocar before update on lojas for each row execute function tocar_actualizado();
create trigger motas_tocar before update on motas for each row execute function tocar_actualizado();
create trigger pedidos_tocar before update on pedidos for each row execute function tocar_actualizado();

-- Regras de mudança de estado de um pedido:
--   motoqueiro: pendente -> aceite | recusado ; aceite -> entregue
--   comprador:  pendente | aceite -> cancelado
-- Ao entregar, desconta o stock da mota.
create function validar_pedido() returns trigger language plpgsql security definer set search_path = public as $$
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
         or (old.estado = 'aceite' and new.estado = 'entregue')) then
      raise exception 'Mudança de estado não permitida';
    end if;
  elsif eu = old.comprador_id then
    if not (old.estado in ('pendente', 'aceite') and new.estado = 'cancelado') then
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

create trigger pedidos_validar before update on pedidos for each row execute function validar_pedido();

-- =====================================================================
-- Segurança (Row Level Security)
-- =====================================================================
alter table perfis  enable row level security;
alter table lojas   enable row level security;
alter table motas   enable row level security;
alter table pedidos enable row level security;
alter table avisos  enable row level security;

-- Perfis: vejo o meu, e o da pessoa com quem tenho um pedido.
create policy "perfil proprio" on perfis for select to authenticated
  using (id = auth.uid()
    or exists (select 1 from pedidos p
               where (p.comprador_id = auth.uid() and p.mota_id = perfis.id)
                  or (p.mota_id = auth.uid() and p.comprador_id = perfis.id))
    or exists (select 1 from motas m where m.id = perfis.id and m.disponivel));
create policy "criar perfil" on perfis for insert to authenticated with check (id = auth.uid());
create policy "editar perfil" on perfis for update to authenticated using (id = auth.uid());

-- Lojas: todos vêem; só o dono cria/edita.
create policy "ver lojas" on lojas for select to authenticated using (true);
create policy "criar loja" on lojas for insert to authenticated with check (dono_id = auth.uid());
create policy "editar loja" on lojas for update to authenticated using (dono_id = auth.uid());

-- Motas: vêem-se as disponíveis, a minha, e a do meu pedido activo.
create policy "ver motas" on motas for select to authenticated
  using (disponivel or id = auth.uid()
    or exists (select 1 from pedidos p where p.mota_id = motas.id
               and p.comprador_id = auth.uid() and p.estado in ('pendente', 'aceite')));
create policy "criar mota" on motas for insert to authenticated with check (id = auth.uid());
create policy "editar mota" on motas for update to authenticated using (id = auth.uid());

-- Pedidos: só o comprador e o motoqueiro envolvidos.
create policy "ver pedidos" on pedidos for select to authenticated
  using (comprador_id = auth.uid() or mota_id = auth.uid());
create policy "fazer pedido" on pedidos for insert to authenticated
  with check (comprador_id = auth.uid() and estado = 'pendente');
create policy "mudar pedido" on pedidos for update to authenticated
  using (comprador_id = auth.uid() or mota_id = auth.uid());

-- Avisos: cada um gere os seus.
create policy "meus avisos" on avisos for all to authenticated
  using (comprador_id = auth.uid()) with check (comprador_id = auth.uid());

-- Autorização para a app (utilizadores com sessão) usar as tabelas.
-- Em projectos novos do Supabase isto nem sempre é dado automaticamente.
grant usage on schema public to authenticated;
grant select, insert, update, delete on table perfis, lojas, motas, pedidos, avisos to authenticated;

-- =====================================================================
-- Tempo real (mapa e pedidos actualizam-se sozinhos)
-- =====================================================================
alter publication supabase_realtime add table lojas, motas, pedidos;

-- =====================================================================
-- Fotos das lojas (Storage)
-- Cada vendedor guarda a foto na pasta com o seu id: fotos-lojas/<id>/...
-- =====================================================================
insert into storage.buckets (id, name, public) values ('fotos-lojas', 'fotos-lojas', true)
  on conflict (id) do nothing;

create policy "enviar foto da minha loja" on storage.objects for insert to authenticated
  with check (bucket_id = 'fotos-lojas' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "trocar foto da minha loja" on storage.objects for update to authenticated
  using (bucket_id = 'fotos-lojas' and (storage.foldername(name))[1] = auth.uid()::text);

-- =====================================================================
-- Notificações (também em supabase/notificacoes.sql)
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

-- =====================================================================
-- Avaliações e selo Verificada (também em supabase/avaliacoes.sql)
-- =====================================================================
-- Selo ✓ Verificada: só a equipa do Tem Gás o liga, no Table Editor do Supabase.
alter table lojas add column if not exists verificada boolean not null default false;
alter table motas add column if not exists verificada boolean not null default false;

-- Pela app ninguém consegue ligar o selo a si próprio.
create or replace function proteger_verificada() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.verificada := false;
    else
      new.verificada := old.verificada;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists lojas_verificada on lojas;
create trigger lojas_verificada before insert or update on lojas for each row execute function proteger_verificada();
drop trigger if exists motas_verificada on motas;
create trigger motas_verificada before insert or update on motas for each row execute function proteger_verificada();

-- Avaliações: 1 a 5 estrelas, a uma loja ou a um motoqueiro
create table if not exists avaliacoes (
  id         uuid primary key default gen_random_uuid(),
  autor_id   uuid not null default auth.uid() references perfis (id) on delete cascade,
  loja_id    uuid references lojas (id) on delete cascade,
  mota_id    uuid references motas (id) on delete cascade,
  pedido_id  uuid unique references pedidos (id) on delete set null,
  estrelas   smallint not null check (estrelas between 1 and 5),
  criado_em  timestamptz not null default now(),
  check ((loja_id is null) <> (mota_id is null)),
  unique (autor_id, loja_id)          -- uma avaliação por pessoa e por loja (pode mudar de ideias)
);
alter table avaliacoes enable row level security;

drop policy if exists "ver avaliações" on avaliacoes;
create policy "ver avaliações" on avaliacoes for select to authenticated using (true);

-- Loja: qualquer pessoa, menos o próprio dono.
-- Motoqueiro: só quem recebeu o gás desse motoqueiro (pedido entregue), uma vez por pedido.
drop policy if exists "avaliar" on avaliacoes;
create policy "avaliar" on avaliacoes for insert to authenticated with check (
  avaliacoes.autor_id = auth.uid() and (
    (avaliacoes.loja_id is not null
      and not exists (select 1 from lojas l where l.id = avaliacoes.loja_id and l.dono_id = auth.uid()))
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
    and not exists (select 1 from lojas l where l.id = avaliacoes.loja_id and l.dono_id = auth.uid())
  );
drop policy if exists "apagar a minha avaliação" on avaliacoes;
create policy "apagar a minha avaliação" on avaliacoes for delete to authenticated
  using (avaliacoes.autor_id = auth.uid());

grant select, insert, update, delete on table avaliacoes to authenticated;

-- Média e número de avaliações de cada loja ou motoqueiro
create or replace view notas with (security_invoker = true) as
  select coalesce(loja_id, mota_id) as alvo_id,
         round(avg(estrelas)::numeric, 1)::float8 as media,
         count(*)::int as total
  from avaliacoes
  group by 1;
grant select on notas to authenticated;

-- Tempo real (as médias actualizam-se sozinhas na app)
do $$ begin
  alter publication supabase_realtime add table avaliacoes;
exception when duplicate_object then null;
end $$;

-- =====================================================================
-- Apagar a conta (também em supabase/apagar-conta.sql)
-- =====================================================================

-- A app apaga primeiro a foto da loja (precisa de ver e apagar os ficheiros da sua pasta)
drop policy if exists "ver as minhas fotos" on storage.objects;
create policy "ver as minhas fotos" on storage.objects for select to authenticated
  using (bucket_id = 'fotos-lojas' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "apagar fotos da minha loja" on storage.objects;
create policy "apagar fotos da minha loja" on storage.objects for delete to authenticated
  using (bucket_id = 'fotos-lojas' and (storage.foldername(name))[1] = auth.uid()::text);

-- Apaga a conta de quem a chama. Tudo o resto (perfil, loja, mota, pedidos, avisos,
-- avaliações feitas, notificações) é apagado em cascata.
create or replace function apagar_minha_conta() returns void
language plpgsql security definer set search_path = public as $$
declare eu uuid := auth.uid();
begin
  if eu is null then
    raise exception 'Sem sessão';
  end if;
  delete from auth.users where id = eu;
end $$;
revoke execute on function apagar_minha_conta() from public, anon;
grant execute on function apagar_minha_conta() to authenticated;

-- =====================================================================
-- Proteção contra golpes (também em supabase/seguranca.sql)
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
