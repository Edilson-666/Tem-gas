-- =====================================================================
-- Tem Gás — verificação obrigatória para comprar e vender, e província/cidade de cada pessoa
-- (também no fim de schema.sql). Correr uma vez no SQL Editor, depois de admin.sql.
--
-- · Toda a gente que entra pode ver o mapa.
-- · Para COMPRAR (reservar ou pedir a uma mota) a conta tem de estar verificada.
-- · Lojas e motas só aparecem no mapa depois de verificadas.
-- · Só o administrador aprova.
-- =====================================================================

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
