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
