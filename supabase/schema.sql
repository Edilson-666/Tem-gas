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
        'Abre o Tem Gás e reserva com "Vou buscar".');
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

-- =====================================================================
-- Reservas "Vou buscar" e Bónus Tem Gás (também em supabase/reservas.sql)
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

-- =====================================================================
-- Local escondido (também em supabase/local-escondido.sql)
-- =====================================================================
-- Local da loja escondido até o cliente dizer "Vou buscar"
-- (corre depois de reservas.sql)
--
-- * No mapa, toda a gente vê só uma ZONA aproximada (300–600 m ao lado).
-- * O local exacto, o ponto de referência e a foto ficam na tabela
--   lojas_local, que só o dono e quem tem uma reserva activa conseguem ler.
-- =====================================================================

create table if not exists lojas_local (
  loja_id    uuid primary key references lojas (id) on delete cascade,
  lat        double precision not null,
  lng        double precision not null,
  referencia text,
  foto_url   text
);
alter table lojas_local enable row level security;
grant select, insert, update on table lojas_local to authenticated;

alter table lojas add column if not exists lat_aprox double precision;
alter table lojas add column if not exists lng_aprox double precision;

-- Um ponto ao acaso entre 300 e 600 m do local verdadeiro
create or replace function zona_aproximada(p_lat double precision, p_lng double precision,
  out lat double precision, out lng double precision)
language plpgsql volatile as $$
declare
  ang double precision := random() * 2 * pi();
  dist double precision := 300 + random() * 300;
begin
  lat := p_lat + (dist * cos(ang)) / 111320.0;
  lng := p_lng + (dist * sin(ang)) / (111320.0 * cos(radians(p_lat)));
end $$;

-- Passar os dados que já existem e tirar o local exacto da tabela lojas
do $$
begin
  if exists (select 1 from information_schema.columns
             where table_schema = 'public' and table_name = 'lojas' and column_name = 'lat') then
    execute $q$
      insert into lojas_local (loja_id, lat, lng, referencia, foto_url)
      select id, lat, lng, referencia, foto_url from lojas
      on conflict (loja_id) do nothing;
      update lojas l set lat_aprox = z.lat, lng_aprox = z.lng
      from lojas_local ll, lateral zona_aproximada(ll.lat, ll.lng) z
      where ll.loja_id = l.id;
    $q$;
    alter table lojas drop column lat, drop column lng, drop column referencia, drop column foto_url;
  end if;
end $$;

-- Quando o dono grava ou muda o local, sorteia uma nova zona aproximada
create or replace function actualizar_zona() returns trigger
language plpgsql security definer set search_path = public as $$
declare z record;
begin
  if tg_op = 'INSERT' or new.lat is distinct from old.lat or new.lng is distinct from old.lng then
    select * into z from zona_aproximada(new.lat, new.lng);
    update lojas set lat_aprox = z.lat, lng_aprox = z.lng where id = new.loja_id;
  end if;
  return new;
end $$;
drop trigger if exists lojas_local_zona on lojas_local;
create trigger lojas_local_zona after insert or update on lojas_local
  for each row execute function actualizar_zona();

-- Ninguém muda a zona aproximada à mão (só o sistema, pela função acima)
create or replace function proteger_zona() returns trigger
language plpgsql as $$
begin
  if auth.role() = 'authenticated' and current_user = 'authenticated'
     and (new.lat_aprox is distinct from old.lat_aprox or new.lng_aprox is distinct from old.lng_aprox) then
    new.lat_aprox := old.lat_aprox;
    new.lng_aprox := old.lng_aprox;
  end if;
  return new;
end $$;
drop trigger if exists lojas_proteger_zona on lojas;
create trigger lojas_proteger_zona before update on lojas for each row execute function proteger_zona();

-- Quem pode ver o local exacto: o dono, ou quem tem lá uma reserva activa
-- (ou levantou há menos de 3 horas)
drop policy if exists "ver local exacto" on lojas_local;
create policy "ver local exacto" on lojas_local for select to authenticated using (
  exists (select 1 from lojas l where l.id = lojas_local.loja_id and l.dono_id = auth.uid())
  or exists (select 1 from reservas r
             where r.loja_id = lojas_local.loja_id and r.comprador_id = auth.uid()
               and ((r.estado = 'pendente' and r.expira_em > now())
                 or (r.estado = 'levantada' and r.levantada_em > now() - interval '3 hours'))));
drop policy if exists "gravar o meu local" on lojas_local;
create policy "gravar o meu local" on lojas_local for insert to authenticated with check (
  exists (select 1 from lojas l where l.id = lojas_local.loja_id and l.dono_id = auth.uid()));
drop policy if exists "mudar o meu local" on lojas_local;
create policy "mudar o meu local" on lojas_local for update to authenticated using (
  exists (select 1 from lojas l where l.id = lojas_local.loja_id and l.dono_id = auth.uid()));

-- O aviso "já tem gás" deixa de usar o ponto de referência (agora é privado)
create or replace function avisar_voltou_gas() returns trigger
language plpgsql security definer set search_path = public as $$
declare a record;
begin
  if old.stock_6kg + old.stock_12kg = 0 and new.stock_6kg + new.stock_12kg > 0 then
    for a in select comprador_id from avisos where loja_id = new.id loop
      perform enviar_push(a.comprador_id, new.nome || ' já tem gás! 🟢', 'Abre o Tem Gás e reserva com "Vou buscar".');
    end loop;
    delete from avisos where loja_id = new.id;
  end if;
  return new;
end $$;

-- =====================================================================
-- =====================================================================
-- Correcções de segurança (também em supabase/correcoes-seguranca.sql)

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

-- =====================================================================
-- "Vou buscar" com confirmação da loja (também em supabase/reservas-confirmacao.sql)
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

-- =====================================================================
-- Conta de administrador e verificação de identidade (também em supabase/admin.sql)
-- ---------- 1. Quem é administrador ----------
alter table perfis add column if not exists admin boolean not null default false;

create or replace function e_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select admin from perfis where id = auth.uid()), false);
$$;
revoke execute on function e_admin() from public, anon;
grant execute on function e_admin() to authenticated;

-- Ninguém se faz administrador pela app (só pelo SQL Editor / Table Editor).
create or replace function proteger_admin() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon') then
    if tg_op = 'INSERT' then
      new.admin := false;
    else
      new.admin := old.admin;
    end if;
  end if;
  return new;
end $$;
drop trigger if exists perfis_admin on perfis;
create trigger perfis_admin before insert or update on perfis for each row execute function proteger_admin();

-- ---------- 2. Pedidos de verificação ----------
create table if not exists verificacoes (
  id             uuid primary key default gen_random_uuid(),
  perfil_id      uuid not null references perfis (id) on delete cascade,
  papel          text not null check (papel in ('vendedor', 'motoqueiro')),
  nome_completo  text not null check (char_length(nome_completo) between 5 and 80),
  numero_bi      text not null check (char_length(numero_bi) between 6 and 20),
  foto_bi_frente text not null,
  foto_bi_verso  text not null,
  foto_rosto     text not null,
  estado         text not null default 'pendente' check (estado in ('pendente', 'aprovada', 'reprovada')),
  motivo         text check (char_length(motivo) <= 300),
  criado_em      timestamptz not null default now(),
  analisada_em   timestamptz,
  analisada_por  uuid references perfis (id) on delete set null
);
create index if not exists verificacoes_perfil_idx on verificacoes (perfil_id, criado_em desc);
create unique index if not exists verificacoes_uma_pendente on verificacoes (perfil_id) where estado = 'pendente';
alter table verificacoes enable row level security;
revoke all on table verificacoes from anon, authenticated;
grant select on table verificacoes to authenticated;
drop policy if exists "a minha verificação" on verificacoes;
create policy "a minha verificação" on verificacoes for select to authenticated
  using (perfil_id = auth.uid() or e_admin());

-- Documentos: pasta privada <id da pessoa>/... — só a própria pessoa e o administrador vêem.
insert into storage.buckets (id, name, public) values ('documentos', 'documentos', false)
  on conflict (id) do update set public = false;
drop policy if exists "enviar os meus documentos" on storage.objects;
create policy "enviar os meus documentos" on storage.objects for insert to authenticated
  with check (bucket_id = 'documentos' and (storage.foldername(name))[1] = auth.uid()::text);
drop policy if exists "ver documentos" on storage.objects;
create policy "ver documentos" on storage.objects for select to authenticated
  using (bucket_id = 'documentos' and ((storage.foldername(name))[1] = auth.uid()::text or public.e_admin()));
drop policy if exists "apagar os meus documentos" on storage.objects;
create policy "apagar os meus documentos" on storage.objects for delete to authenticated
  using (bucket_id = 'documentos' and (storage.foldername(name))[1] = auth.uid()::text);

-- Enviar a verificação (loja ou motoqueiro). Fotos têm de estar na pasta da própria pessoa.
create or replace function pedir_verificacao(p_nome text, p_bi text, p_frente text, p_verso text, p_rosto text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  eu perfis;
  novo uuid;
  pasta text := auth.uid()::text || '/';
begin
  select * into eu from perfis where id = auth.uid();
  if eu.id is null then raise exception 'Sem sessão'; end if;
  if eu.papel not in ('vendedor', 'motoqueiro') then
    raise exception 'A verificação é para lojas e motoqueiros.';
  end if;
  if exists (select 1 from verificacoes where perfil_id = eu.id and estado = 'pendente') then
    raise exception 'Já enviaste os documentos. Aguarda a resposta.';
  end if;
  if (select count(*) from verificacoes where perfil_id = eu.id and criado_em > now() - interval '1 day') >= 3 then
    raise exception 'Tentaste muitas vezes hoje. Volta amanhã.';
  end if;
  if p_frente not like pasta || '%' or p_verso not like pasta || '%' or p_rosto not like pasta || '%' then
    raise exception 'Fotos inválidas';
  end if;
  insert into verificacoes (perfil_id, papel, nome_completo, numero_bi, foto_bi_frente, foto_bi_verso, foto_rosto)
    values (eu.id, eu.papel::text, trim(p_nome), upper(regexp_replace(p_bi, '\s', '', 'g')), p_frente, p_verso, p_rosto)
    returning id into novo;
  return novo;
end $$;
revoke execute on function pedir_verificacao(text, text, text, text, text) from public, anon;
grant execute on function pedir_verificacao(text, text, text, text, text) to authenticated;

-- Quem já foi aprovado e cria a loja/mota depois, já fica verificado.
create or replace function proteger_verificada() returns trigger
language plpgsql security definer set search_path = public as $$
declare dono uuid;
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon')
     and coalesce(current_setting('temgas.sistema', true), '') <> 'sim' then
    if tg_op = 'INSERT' then
      if tg_table_name = 'lojas' then dono := new.dono_id; else dono := new.id; end if;
      new.verificada := exists (select 1 from verificacoes v where v.perfil_id = dono and v.estado = 'aprovada');
      new.oculta := false;
    else
      new.verificada := old.verificada;
      new.oculta := old.oculta;
    end if;
  end if;
  return new;
end $$;

-- ---------- 3. Painel do administrador ----------
create or replace function exigir_admin() returns void
language plpgsql stable security definer set search_path = public as $$
begin
  if not e_admin() then raise exception 'Só o administrador.'; end if;
end $$;
revoke execute on function exigir_admin() from public, anon, authenticated;

-- Números gerais
create or replace function admin_resumo() returns json
language plpgsql stable security definer set search_path = public as $$
declare hoje timestamptz := date_trunc('day', now() at time zone 'Africa/Luanda') at time zone 'Africa/Luanda';
begin
  perform exigir_admin();
  return json_build_object(
    'pessoas',            (select count(*) from perfis),
    'compradores',        (select count(*) from perfis where papel = 'comprador'),
    'vendedores',         (select count(*) from perfis where papel = 'vendedor'),
    'motoqueiros',        (select count(*) from perfis where papel = 'motoqueiro'),
    'novos_hoje',         (select count(*) from perfis where criado_em >= hoje),
    'lojas',              (select count(*) from lojas),
    'lojas_verificadas',  (select count(*) from lojas where verificada),
    'motas',              (select count(*) from motas),
    'motas_verificadas',  (select count(*) from motas where verificada),
    'motas_online',       (select count(*) from motas where disponivel and actualizado_em > now() - interval '15 minutes'),
    'escondidas',         (select count(*) from lojas where oculta) + (select count(*) from motas where oculta),
    'verificacoes',       (select count(*) from verificacoes where estado = 'pendente'),
    'reservas_hoje',      (select count(*) from reservas where criado_em >= hoje),
    'levantadas_hoje',    (select count(*) from reservas where levantada_em >= hoje),
    'pedidos_hoje',       (select count(*) from pedidos where criado_em >= hoje),
    'entregues_hoje',     (select count(*) from pedidos where estado = 'entregue' and actualizado_em >= hoje),
    'denuncias_7d',       (select count(*) from denuncias where criado_em > now() - interval '7 days'),
    'clientes_bloqueados',(select count(*) from perfis p where comprador_bloqueado_ate(p.id) is not null)
  );
end $$;

-- Verificações (pendentes primeiro)
create or replace function admin_verificacoes(p_estado text default 'pendente') returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform exigir_admin();
  return coalesce((select json_agg(x order by x.criado_em) from (
    select v.*, p.nome, p.papel as papel_actual, c.telefone, u.email,
           (select l.nome from lojas l where l.dono_id = v.perfil_id) as loja_nome
    from verificacoes v
    join perfis p on p.id = v.perfil_id
    left join contactos c on c.perfil_id = v.perfil_id
    left join auth.users u on u.id = v.perfil_id
    where v.estado = p_estado
    order by v.criado_em limit 100) x), '[]'::json);
end $$;

-- Aprovar ou reprovar
create or replace function admin_analisar_verificacao(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v verificacoes;
begin
  perform exigir_admin();
  select * into v from verificacoes where id = p_id for update;
  if v.id is null then raise exception 'Verificação não encontrada.'; end if;
  if v.estado <> 'pendente' then raise exception 'Esta verificação já foi analisada.'; end if;
  if not p_aprovar and nullif(trim(coalesce(p_motivo, '')), '') is null then
    raise exception 'Escreve o motivo da recusa.';
  end if;

  update verificacoes set estado = case when p_aprovar then 'aprovada' else 'reprovada' end,
    motivo = case when p_aprovar then null else left(trim(p_motivo), 300) end,
    analisada_em = now(), analisada_por = auth.uid()
  where id = p_id;

  perform set_config('temgas.sistema', 'sim', true);
  update lojas set verificada = p_aprovar where dono_id = v.perfil_id;
  update motas set verificada = p_aprovar where id = v.perfil_id;
  perform set_config('temgas.sistema', '', true);

  if p_aprovar then
    perform enviar_push(v.perfil_id, 'Conta verificada ✅', 'Já tens o selo de verificado no Tem Gás.');
  else
    perform enviar_push(v.perfil_id, 'Verificação recusada', 'Motivo: ' || left(trim(p_motivo), 120) || '. Podes enviar de novo.');
  end if;
end $$;

-- Pessoas (pesquisa por nome, telefone, e-mail ou nome da loja)
create or replace function admin_pessoas(p_pesquisa text default '') returns json
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || lower(trim(coalesce(p_pesquisa, ''))) || '%';
begin
  perform exigir_admin();
  return coalesce((select json_agg(x order by x.criado_em desc) from (
    select p.id, p.nome, p.papel, p.admin, p.criado_em, c.telefone, u.email,
           l.id as loja_id, l.nome as loja_nome, l.verificada as loja_verificada, l.oculta as loja_oculta,
           (select count(*) from denuncias d where d.loja_id = l.id) as loja_denuncias,
           (m.id is not null) as tem_mota, m.verificada as mota_verificada, m.oculta as mota_oculta,
           (select count(*) from denuncias d where d.mota_id = m.id) as mota_denuncias,
           comprador_bloqueado_ate(p.id) as bloqueado_ate,
           (select v.estado from verificacoes v where v.perfil_id = p.id order by v.criado_em desc limit 1) as verificacao
    from perfis p
    left join contactos c on c.perfil_id = p.id
    left join auth.users u on u.id = p.id
    left join lojas l on l.dono_id = p.id
    left join motas m on m.id = p.id
    where q = '%%' or lower(p.nome) like q or coalesce(c.telefone, '') like q
       or lower(coalesce(u.email, '')) like q or lower(coalesce(l.nome, '')) like q
    order by p.criado_em desc limit 200) x), '[]'::json);
end $$;

-- Marcar loja/mota: verificada ou escondida (p_alvo: 'loja' | 'mota'; p_campo: 'verificada' | 'oculta')
create or replace function admin_marcar(p_perfil uuid, p_alvo text, p_campo text, p_valor boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  if p_campo not in ('verificada', 'oculta') or p_alvo not in ('loja', 'mota') then
    raise exception 'Opção inválida';
  end if;
  perform set_config('temgas.sistema', 'sim', true);
  if p_alvo = 'loja' then
    if p_campo = 'verificada' then update lojas set verificada = p_valor where dono_id = p_perfil;
    else update lojas set oculta = p_valor where dono_id = p_perfil; end if;
  else
    if p_campo = 'verificada' then update motas set verificada = p_valor where id = p_perfil;
    else update motas set oculta = p_valor where id = p_perfil; end if;
  end if;
  perform set_config('temgas.sistema', '', true);
end $$;

-- Denúncias recentes
create or replace function admin_denuncias() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform exigir_admin();
  return coalesce((select json_agg(x order by x.criado_em desc) from (
    select d.id, d.motivo, d.detalhe, d.criado_em, a.nome as autor,
           case when d.loja_id is not null then 'loja' else 'mota' end as alvo,
           coalesce(l.dono_id, d.mota_id) as alvo_perfil,
           coalesce(l.nome, pm.nome) as alvo_nome,
           coalesce(l.oculta, m.oculta) as alvo_oculta
    from denuncias d
    join perfis a on a.id = d.autor_id
    left join lojas l on l.id = d.loja_id
    left join motas m on m.id = d.mota_id
    left join perfis pm on pm.id = d.mota_id
    order by d.criado_em desc limit 100) x), '[]'::json);
end $$;

-- Reservas recentes (para perdoar castigos)
create or replace function admin_reservas() returns json
language plpgsql stable security definer set search_path = public as $$
begin
  perform exigir_admin();
  return coalesce((select json_agg(x order by x.criado_em desc) from (
    select r.id, r.estado, r.tamanho, r.quantidade, r.criado_em, r.expira_em, r.perdoada,
           c.nome as cliente, l.nome as loja,
           (r.estado = 'pendente' and r.expira_em < now() - interval '2 hours') as castigo_cliente,
           (r.estado = 'cancelada_loja') as castigo_loja
    from reservas r
    join perfis c on c.id = r.comprador_id
    join lojas l on l.id = r.loja_id
    order by r.criado_em desc limit 150) x), '[]'::json);
end $$;

-- Perdoar: tira o castigo de 30 dias do cliente, ou a advertência da loja
create or replace function admin_perdoar(p_reserva uuid) returns void
language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  perform set_config('temgas.sistema', 'sim', true);
  update reservas set perdoada = true where id = p_reserva;
  perform set_config('temgas.sistema', '', true);
end $$;

do $$
declare f text;
begin
  foreach f in array array['admin_resumo()', 'admin_verificacoes(text)', 'admin_analisar_verificacao(uuid, boolean, text)',
    'admin_pessoas(text)', 'admin_marcar(uuid, text, text, boolean)', 'admin_denuncias()', 'admin_reservas()',
    'admin_perdoar(uuid)'] loop
    execute format('revoke execute on function %s from public, anon', f);
    execute format('grant execute on function %s to authenticated', f);
  end loop;
end $$;

-- O administrador vê o telefone de qualquer pessoa
create or replace function telefone_de(p_id uuid) returns text
language sql stable security definer set search_path = public as $$
  select c.telefone from contactos c
  where c.perfil_id = p_id and auth.uid() is not null and (
    p_id = auth.uid()
    or e_admin()
    or exists (select 1 from pedidos p where p.comprador_id = auth.uid() and p.mota_id = p_id and p.estado = 'aceite')
    or exists (select 1 from pedidos p where p.mota_id = auth.uid() and p.comprador_id = p_id
               and p.estado in ('pendente', 'aceite')));
$$;

-- =====================================================================
-- Verificação obrigatória para comprar e vender; província e cidade (também em supabase/verificacao-todos.sql)
-- ---------- 1. Perfil: verificado, província e cidade ----------
alter table perfis add column if not exists verificado boolean not null default false;
alter table perfis add column if not exists provincia  text check (char_length(provincia) between 2 and 40);
alter table perfis add column if not exists cidade     text check (char_length(cidade) between 2 and 60);

-- Quem já estava verificado (pedido aprovado, loja/mota com selo) ou é administrador, fica verificado.
update perfis p set verificado = true
where not p.verificado and (
  p.admin
  or exists (select 1 from verificacoes v where v.perfil_id = p.id and v.estado = 'aprovada')
  or exists (select 1 from lojas l where l.dono_id = p.id and l.verificada)
  or exists (select 1 from motas m where m.id = p.id and m.verificada));
-- A loja e a mota de quem está verificado também ficam com o selo.
update lojas set verificada = true where not verificada and dono_id in (select id from perfis where verificado);
update motas set verificada = true where not verificada and id in (select id from perfis where verificado);

-- "admin" e "verificado" não se mudam pela app (só o administrador, pelas funções abaixo).
create or replace function proteger_admin() returns trigger
language plpgsql as $$
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon')
     and coalesce(current_setting('temgas.sistema', true), '') <> 'sim' then
    if tg_op = 'INSERT' then
      new.admin := false;
      new.verificado := false;
    else
      new.admin := old.admin;
      new.verificado := old.verificado;
    end if;
  end if;
  return new;
end $$;

create or replace function eu_verificado() returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select verificado from perfis where id = auth.uid()), false);
$$;
revoke execute on function eu_verificado() from public, anon;
grant execute on function eu_verificado() to authenticated;

-- ---------- 2. Pedido de verificação: também para compradores, com província e cidade ----------
alter table verificacoes drop constraint if exists verificacoes_papel_check;
alter table verificacoes add constraint verificacoes_papel_check check (papel in ('comprador', 'vendedor', 'motoqueiro'));
alter table verificacoes add column if not exists provincia text;
alter table verificacoes add column if not exists cidade    text;

drop function if exists pedir_verificacao(text, text, text, text, text);
create or replace function pedir_verificacao(
  p_nome text, p_bi text, p_provincia text, p_cidade text, p_frente text, p_verso text, p_rosto text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  eu perfis;
  novo uuid;
  pasta text := auth.uid()::text || '/';
  prov text := trim(coalesce(p_provincia, ''));
  cid text := trim(coalesce(p_cidade, ''));
begin
  select * into eu from perfis where id = auth.uid();
  if eu.id is null then raise exception 'Sem sessão'; end if;
  if eu.verificado then raise exception 'A tua conta já está verificada.'; end if;
  if exists (select 1 from verificacoes where perfil_id = eu.id and estado = 'pendente') then
    raise exception 'Já enviaste os documentos. Aguarda a resposta.';
  end if;
  if (select count(*) from verificacoes where perfil_id = eu.id and criado_em > now() - interval '1 day') >= 3 then
    raise exception 'Tentaste muitas vezes hoje. Volta amanhã.';
  end if;
  if char_length(prov) not between 2 and 40 then raise exception 'Escolhe a tua província.'; end if;
  if char_length(cid) not between 2 and 60 then raise exception 'Escreve a tua cidade ou município.'; end if;
  if p_frente not like pasta || '%' or p_verso not like pasta || '%' or p_rosto not like pasta || '%' then
    raise exception 'Fotos inválidas';
  end if;
  update perfis set provincia = prov, cidade = cid where id = eu.id;
  insert into verificacoes (perfil_id, papel, nome_completo, numero_bi, provincia, cidade,
                            foto_bi_frente, foto_bi_verso, foto_rosto)
    values (eu.id, eu.papel::text, trim(p_nome), upper(regexp_replace(p_bi, '\s', '', 'g')), prov, cid,
            p_frente, p_verso, p_rosto)
    returning id into novo;
  return novo;
end $$;
revoke execute on function pedir_verificacao(text, text, text, text, text, text, text) from public, anon;
grant execute on function pedir_verificacao(text, text, text, text, text, text, text) to authenticated;

-- Loja/mota criada por quem já está verificado nasce verificada.
create or replace function proteger_verificada() returns trigger
language plpgsql security definer set search_path = public as $$
declare dono uuid;
begin
  if coalesce(auth.role(), '') in ('authenticated', 'anon')
     and coalesce(current_setting('temgas.sistema', true), '') <> 'sim' then
    if tg_op = 'INSERT' then
      if tg_table_name = 'lojas' then dono := new.dono_id; else dono := new.id; end if;
      new.verificada := coalesce((select verificado from perfis where id = dono), false);
      new.oculta := false;
    else
      new.verificada := old.verificada;
      new.oculta := old.oculta;
    end if;
  end if;
  return new;
end $$;

-- ---------- 3. Aprovar / verificar ----------
create or replace function admin_analisar_verificacao(p_id uuid, p_aprovar boolean, p_motivo text default null)
returns void language plpgsql security definer set search_path = public as $$
declare v verificacoes;
begin
  perform exigir_admin();
  select * into v from verificacoes where id = p_id for update;
  if v.id is null then raise exception 'Verificação não encontrada.'; end if;
  if v.estado <> 'pendente' then raise exception 'Esta verificação já foi analisada.'; end if;
  if not p_aprovar and nullif(trim(coalesce(p_motivo, '')), '') is null then
    raise exception 'Escreve o motivo da recusa.';
  end if;

  update verificacoes set estado = case when p_aprovar then 'aprovada' else 'reprovada' end,
    motivo = case when p_aprovar then null else left(trim(p_motivo), 300) end,
    analisada_em = now(), analisada_por = auth.uid()
  where id = p_id;

  if p_aprovar then
    perform set_config('temgas.sistema', 'sim', true);
    update perfis set verificado = true where id = v.perfil_id;
    update lojas set verificada = true where dono_id = v.perfil_id;
    update motas set verificada = true where id = v.perfil_id;
    perform set_config('temgas.sistema', '', true);
    perform enviar_push(v.perfil_id, 'Conta verificada ✅', 'Já podes comprar e vender no Tem Gás.');
  else
    perform enviar_push(v.perfil_id, 'Verificação recusada', 'Motivo: ' || left(trim(p_motivo), 120) || '. Podes enviar de novo.');
  end if;
end $$;

-- Verificar ou tirar a verificação de uma pessoa directamente (sem pedido).
create or replace function admin_verificar_pessoa(p_perfil uuid, p_valor boolean)
returns void language plpgsql security definer set search_path = public as $$
begin
  perform exigir_admin();
  perform set_config('temgas.sistema', 'sim', true);
  update perfis set verificado = p_valor where id = p_perfil;
  update lojas set verificada = p_valor where dono_id = p_perfil;
  update motas set verificada = p_valor where id = p_perfil;
  if p_valor then
    update verificacoes set estado = 'aprovada', analisada_em = now(), analisada_por = auth.uid()
      where perfil_id = p_perfil and estado = 'pendente';
  end if;
  perform set_config('temgas.sistema', '', true);
  if p_valor then
    perform enviar_push(p_perfil, 'Conta verificada ✅', 'Já podes comprar e vender no Tem Gás.');
  end if;
end $$;
revoke execute on function admin_verificar_pessoa(uuid, boolean) from public, anon;
grant execute on function admin_verificar_pessoa(uuid, boolean) to authenticated;

-- ---------- 4. O mapa: só lojas e motas verificadas ----------
drop policy if exists "ver lojas" on lojas;
create policy "ver lojas" on lojas for select to authenticated
  using (dono_id = auth.uid() or (verificada and not oculta and not loja_bloqueada(id)));

drop policy if exists "ver motas" on motas;
create policy "ver motas" on motas for select to authenticated
  using (id = auth.uid()
    or (not oculta and ((verificada and disponivel)
        or exists (select 1 from pedidos p where p.mota_id = motas.id
                   and p.comprador_id = auth.uid() and p.estado in ('pendente', 'aceite')))));

-- ---------- 5. Comprar: só com a conta verificada, e só a quem está verificado ----------
create or replace function exigir_verificado() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if coalesce(auth.role(), '') not in ('authenticated', 'anon') then return new; end if;
  if not eu_verificado() then
    raise exception 'Para comprar tens de verificar a tua conta: Perfil → Verificação de identidade.';
  end if;
  if tg_table_name = 'reservas' then
    if not exists (select 1 from lojas where id = new.loja_id and verificada) then
      raise exception 'Esta loja ainda não foi verificada.';
    end if;
  else
    if not exists (select 1 from motas where id = new.mota_id and verificada) then
      raise exception 'Este motoqueiro ainda não foi verificado.';
    end if;
  end if;
  return new;
end $$;
drop trigger if exists reservas_verificado on reservas;
create trigger reservas_verificado before insert on reservas for each row execute function exigir_verificado();
drop trigger if exists pedidos_verificado on pedidos;
create trigger pedidos_verificado before insert on pedidos for each row execute function exigir_verificado();

-- ---------- 6. Painel: províncias ----------
create or replace function admin_resumo() returns json
language plpgsql stable security definer set search_path = public as $$
declare hoje timestamptz := date_trunc('day', now() at time zone 'Africa/Luanda') at time zone 'Africa/Luanda';
begin
  perform exigir_admin();
  return json_build_object(
    'pessoas',            (select count(*) from perfis),
    'verificados',        (select count(*) from perfis where verificado),
    'compradores',        (select count(*) from perfis where papel = 'comprador'),
    'vendedores',         (select count(*) from perfis where papel = 'vendedor'),
    'motoqueiros',        (select count(*) from perfis where papel = 'motoqueiro'),
    'novos_hoje',         (select count(*) from perfis where criado_em >= hoje),
    'lojas',              (select count(*) from lojas),
    'lojas_verificadas',  (select count(*) from lojas where verificada),
    'motas',              (select count(*) from motas),
    'motas_verificadas',  (select count(*) from motas where verificada),
    'motas_online',       (select count(*) from motas where verificada and disponivel and actualizado_em > now() - interval '15 minutes'),
    'escondidas',         (select count(*) from lojas where oculta) + (select count(*) from motas where oculta),
    'verificacoes',       (select count(*) from verificacoes where estado = 'pendente'),
    'reservas_hoje',      (select count(*) from reservas where criado_em >= hoje),
    'levantadas_hoje',    (select count(*) from reservas where levantada_em >= hoje),
    'pedidos_hoje',       (select count(*) from pedidos where criado_em >= hoje),
    'entregues_hoje',     (select count(*) from pedidos where estado = 'entregue' and actualizado_em >= hoje),
    'denuncias_7d',       (select count(*) from denuncias where criado_em > now() - interval '7 days'),
    'clientes_bloqueados',(select count(*) from perfis p where comprador_bloqueado_ate(p.id) is not null),
    'provincias',         coalesce((select json_agg(x order by x.total desc) from (
                             select coalesce(provincia, 'Sem província') as provincia, count(*) as total,
                                    count(*) filter (where papel = 'comprador') as compradores,
                                    count(*) filter (where papel <> 'comprador') as vendedores
                             from perfis group by 1) x), '[]'::json)
  );
end $$;

drop function if exists admin_pessoas(text);
create or replace function admin_pessoas(p_pesquisa text default '', p_provincia text default null) returns json
language plpgsql stable security definer set search_path = public as $$
declare q text := '%' || lower(trim(coalesce(p_pesquisa, ''))) || '%';
begin
  perform exigir_admin();
  return coalesce((select json_agg(x order by x.criado_em desc) from (
    select p.id, p.nome, p.papel, p.admin, p.verificado, p.provincia, p.cidade, p.criado_em, c.telefone, u.email,
           l.id as loja_id, l.nome as loja_nome, l.verificada as loja_verificada, l.oculta as loja_oculta,
           (select count(*) from denuncias d where d.loja_id = l.id) as loja_denuncias,
           (m.id is not null) as tem_mota, m.verificada as mota_verificada, m.oculta as mota_oculta,
           (select count(*) from denuncias d where d.mota_id = m.id) as mota_denuncias,
           comprador_bloqueado_ate(p.id) as bloqueado_ate,
           (select v.estado from verificacoes v where v.perfil_id = p.id order by v.criado_em desc limit 1) as verificacao
    from perfis p
    left join contactos c on c.perfil_id = p.id
    left join auth.users u on u.id = p.id
    left join lojas l on l.dono_id = p.id
    left join motas m on m.id = p.id
    where (q = '%%' or lower(p.nome) like q or coalesce(c.telefone, '') like q
           or lower(coalesce(u.email, '')) like q or lower(coalesce(l.nome, '')) like q
           or lower(coalesce(p.cidade, '')) like q)
      and (p_provincia is null
           or (p_provincia = 'Sem província' and p.provincia is null)
           or p.provincia = p_provincia)
    order by p.criado_em desc limit 300) x), '[]'::json);
end $$;
revoke execute on function admin_pessoas(text, text) from public, anon;
grant execute on function admin_pessoas(text, text) to authenticated;

-- =====================================================================
-- Tem Gás — as botijas pelo nome que se usa em Angola: gás laranja (12 kg) e gás azul (6 kg)
-- (também em supabase/gas-cores.sql). Muda só os textos das notificações e das mensagens.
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


-- =====================================================================
-- Tem Gás — o administrador recebe uma notificação quando chega uma verificação
-- (também em supabase/aviso-admin.sql). Correr uma vez no SQL Editor.
-- =====================================================================
create or replace function avisar_admin_verificacao() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  a uuid;
  quem text;
  tipo text := case new.papel when 'vendedor' then 'Loja' when 'motoqueiro' then 'Motoqueiro' else 'Cliente' end;
begin
  select nome into quem from perfis where id = new.perfil_id;
  for a in select id from perfis where admin and id <> new.perfil_id loop
    perform enviar_push(a, 'Nova verificação para aprovar 🛡️',
      tipo || ': ' || coalesce(quem, 'alguém') || coalesce(' · ' || new.cidade, '') || coalesce(', ' || new.provincia, '')
      || '. Abre Admin → Verificar.');
  end loop;
  return new;
end $$;
drop trigger if exists verificacoes_avisar_admin on verificacoes;
create trigger verificacoes_avisar_admin after insert on verificacoes
  for each row execute function avisar_admin_verificacao();

-- =====================================================================
-- Tem Gás — arrumações do verificador de segurança do Supabase
-- (também em supabase/arrumacao-seguranca.sql). Não muda o funcionamento da app.
-- =====================================================================

-- 1. Funções com o "caminho de pesquisa" fixo (ninguém consegue trocar as tabelas que elas usam)
alter function tocar_actualizado() set search_path = public;
alter function proteger_zona() set search_path = public;
alter function proteger_admin() set search_path = public;
alter function zona_aproximada(double precision, double precision) set search_path = public;
alter function bloqueado_ate(integer, timestamp with time zone) set search_path = public;
alter function nome_gas(text) set search_path = public;

-- 2. Funções de gatilho: correm sozinhas quando os dados mudam; a app não as chama directamente.
--    (O Postgres não verifica esta permissão quando o gatilho dispara.)
do $$
declare f regprocedure;
begin
  for f in select p.oid::regprocedure from pg_proc p join pg_namespace n on n.oid = p.pronamespace
           where n.nspname = 'public' and p.prorettype = 'trigger'::regtype loop
    execute format('revoke execute on function %s from public, anon, authenticated', f);
  end loop;
end $$;

-- 3. Quem não entrou na app não precisa de saber se uma loja está bloqueada
revoke execute on function loja_bloqueada(uuid) from public, anon;
grant execute on function loja_bloqueada(uuid) to authenticated;
-- Gráficos do painel Admin: contas novas, reservas e pedidos por dia (hora de Luanda).
create or replace function admin_graficos(p_dias int default 14) returns json
language plpgsql stable security definer set search_path = public as $$
declare
  n int := least(greatest(coalesce(p_dias, 14), 1), 90);
  hoje date := (now() at time zone 'Africa/Luanda')::date;
begin
  perform exigir_admin();
  return (
    select json_agg(json_build_object(
      'dia', d.dia,
      'contas',     (select count(*) from perfis   where (criado_em    at time zone 'Africa/Luanda')::date = d.dia),
      'reservas',   (select count(*) from reservas where (criado_em    at time zone 'Africa/Luanda')::date = d.dia),
      'levantadas', (select count(*) from reservas where (levantada_em at time zone 'Africa/Luanda')::date = d.dia),
      'pedidos',    (select count(*) from pedidos  where (criado_em    at time zone 'Africa/Luanda')::date = d.dia),
      'entregues',  (select count(*) from pedidos  where estado = 'entregue'
                                                 and (actualizado_em at time zone 'Africa/Luanda')::date = d.dia)
    ) order by d.dia)
    from (select (hoje - g)::date as dia from generate_series(0, n - 1) g) d
  );
end $$;

revoke execute on function admin_graficos(int) from public, anon;
grant execute on function admin_graficos(int) to authenticated;

-- Limites das fotos (BI, rosto e frente da loja): até 8 MB e só imagens.
update storage.buckets
   set file_size_limit = 8388608,
       allowed_mime_types = array['image/jpeg','image/png','image/webp','image/heic','image/heif']
 where id in ('documentos', 'fotos-lojas');
