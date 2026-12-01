-- Guardião: o PDF de uma diretiva é guardado antes do registro. Se o registro falha, o
-- arquivo ficava órfão. Agora quem o enviou pode apagá-lo, mas só enquanto nenhuma
-- diretiva o usa: uma diretiva registrada continua sem poder ser apagada.

-- Lida sem as regras de acesso de quem chama: quem cuida não lê diretivas, mas a
-- resposta tem de ser a mesma para todos.
create or replace function public.diretiva_usa_arquivo(p_nome text)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from diretiva where pdf_url = p_nome);
$$;

revoke all on function public.diretiva_usa_arquivo(text) from public, anon;
grant execute on function public.diretiva_usa_arquivo(text) to authenticated;

drop policy if exists diretivas_del_orfa on storage.objects;
create policy diretivas_del_orfa on storage.objects for delete to authenticated
  using (
    bucket_id = 'diretivas'
    and owner_id = (select auth.uid())::text
    and not public.diretiva_usa_arquivo(name)
  );

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  outro uuid := gen_random_uuid();
  ido uuid;
  res text := '';
  r text;
  n int;
  v text;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (outro, 'teste-outro-' || outro || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de diretiva órfã') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (outro, ido, 'familiar', true);

    insert into storage.objects (bucket_id, name, owner_id) values
      ('diretivas', ido || '/orfa.pdf', adm::text),
      ('diretivas', ido || '/registrada.pdf', adm::text),
      ('diretivas', ido || '/de-outro.pdf', outro::text);
    insert into public.diretiva (idoso_id, pdf_url) values (ido, ido || '/registrada.pdf');

    -- como o serviço de arquivos faz ao apagar pela API
    perform set_config('storage.allow_delete_query', 'true', true);
    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    delete from storage.objects where bucket_id = 'diretivas' and name like ido || '/%';
    get diagnostics n = row_count;
    set local role postgres;

    select string_agg(split_part(name, '/', 2), ',' order by name) into v
      from storage.objects where bucket_id = 'diretivas' and name like ido || '/%';
    res := res || 'apagados=' || n || ';ficaram=' || v || ';';

    raise exception 'RESULTADO_TESTE|%|%', res, 'apagados=1;ficaram=de-outro.pdf,registrada.pdf;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da diretiva órfã FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
