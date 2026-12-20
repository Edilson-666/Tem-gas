-- =====================================================================
-- Tem Gás — arrumações do verificador de segurança do Supabase
-- (também no fim de schema.sql). Não muda o funcionamento da app.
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
