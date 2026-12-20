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
