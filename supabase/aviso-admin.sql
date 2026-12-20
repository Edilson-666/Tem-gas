-- =====================================================================
-- Tem Gás — o administrador recebe uma notificação quando chega uma verificação
-- (também no fim de schema.sql). Correr uma vez no SQL Editor.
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
