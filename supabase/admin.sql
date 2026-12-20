-- =====================================================================
-- Tem Gás — conta de administrador e verificação de identidade
-- (também no fim de schema.sql). Correr uma vez no SQL Editor.
--
-- Depois, para tornar a SUA conta administradora (troque pelo seu e-mail do Google):
--   update perfis set admin = true
--   where id = (select id from auth.users where email = 'o-seu-email@gmail.com');
-- =====================================================================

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
