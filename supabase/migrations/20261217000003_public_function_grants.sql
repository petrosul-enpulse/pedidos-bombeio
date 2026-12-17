-- O projeto Supabase pode vir com o event trigger público rls_auto_enable().
-- Sua execução direta por anon/authenticated não é necessária e gera alerta
-- de segurança. Preservamos o trigger e retiramos somente o EXECUTE público.
begin;
do $$
begin
  if to_regprocedure('public.rls_auto_enable()') is not null then
    revoke execute on function public.rls_auto_enable()
      from public, anon, authenticated;
  end if;
end;
$$;
commit;
