-- =====================================================================
-- Tem Gás — apagar a conta a partir da app (exigido pela Play Store)
-- (correr uma vez no SQL Editor do Supabase; pode correr outra vez sem problema)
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
