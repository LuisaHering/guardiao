-- Guardião: ninguém do aplicativo precisa esvaziar uma tabela inteira. A permissão vinha
-- do padrão do Supabase e não passa pelas regras de acesso (RLS). Pela API ela não é
-- usada, mas não deve existir. Vale também para as tabelas criadas daqui em diante.

revoke truncate on all tables in schema public from anon, authenticated;
alter default privileges in schema public revoke truncate on tables from anon, authenticated;

-- Teste (se falhar, a migração é recusada) ------------------------------------------
do $$
declare
  n int;
begin
  select count(*) into n
    from information_schema.role_table_grants
   where table_schema = 'public' and privilege_type = 'TRUNCATE' and grantee in ('anon', 'authenticated');
  if n <> 0 then
    raise exception 'Teste da permissão de esvaziar tabelas FALHOU: % permissões restantes.', n;
  end if;
end $$;
