-- =====================================================================
-- Tem Gás — avaliações com estrelas e selo "Verificada"
-- (correr uma vez no SQL Editor do Supabase; pode correr outra vez sem problema)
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
