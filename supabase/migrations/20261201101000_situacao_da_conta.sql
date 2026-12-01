-- Guardião: quem entra sem estar ligado a ninguém caía direto em "criar perfil do idoso".
-- Quem foi removido da rede, ou criou a conta pelo convite e voltou sem o link, podia
-- cadastrar uma pessoa cuidada duplicada. Esta função diz à tela o que há para essa conta:
-- os convites pendentes para o e-mail dela e se o acesso foi removido. Só da própria conta.

create or replace function public.situacao_da_conta()
returns jsonb language sql stable security definer set search_path = public as $$
  select jsonb_build_object(
    'convites', coalesce((
      select jsonb_agg(jsonb_build_object(
               'token', c.token,
               'nome', coalesce(nullif(btrim(i.como_chamar), ''), i.nome),
               'papel', c.papel) order by c.created_at desc)
        from convite c
        join idoso i on i.id = c.idoso_id and i.deleted_at is null
        join auth.users u on u.id = auth.uid()
       where lower(btrim(c.email)) = lower(btrim(u.email))
         and c.aceito_em is null
         and (c.expira_em is null or c.expira_em > now())), '[]'::jsonb),
    'removido', exists (select 1 from vinculo v where v.usuario_id = auth.uid() and v.deleted_at is not null)
      and not exists (select 1 from vinculo v where v.usuario_id = auth.uid() and v.deleted_at is null)
  )
  where auth.uid() is not null
$$;

revoke all on function public.situacao_da_conta() from public, anon;
grant execute on function public.situacao_da_conta() to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  novo uuid := gen_random_uuid();
  ex uuid := gen_random_uuid();
  ido uuid;
  sit jsonb;
  res text := '';
  r text;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'c-adm-' || adm || '@exemplo.invalid'), (novo, 'C-Novo-' || novo || '@exemplo.invalid'), (ex, 'c-ex-' || ex || '@exemplo.invalid');
    insert into public.idoso (nome, como_chamar) values ('Teste de conta', 'Seu Teste') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin, deleted_at) values
      (adm, ido, 'familiar', true, null), (ex, ido, 'cuidador', false, now());
    insert into public.convite (idoso_id, email, papel, admin, token, expira_em, aceito_em) values
      (ido, ' c-novo-' || novo || '@exemplo.invalid', 'cuidador', false, 'valido-' || novo, now() + interval '1 day', null),
      (ido, 'c-novo-' || novo || '@exemplo.invalid', 'familiar', false, 'vencido-' || novo, now() - interval '1 day', null),
      (ido, 'c-novo-' || novo || '@exemplo.invalid', 'familiar', false, 'aceito-' || novo, null, now()),
      (ido, 'outra-pessoa@exemplo.invalid', 'familiar', false, 'outro-' || novo, null, null);

    perform set_config('request.jwt.claims', json_build_object('sub', novo, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', novo::text, true);
    set local role authenticated;
    sit := public.situacao_da_conta();
    set local role postgres;
    res := res || 'novo=' || jsonb_array_length(sit -> 'convites') || ' ' || (sit -> 'convites' -> 0 ->> 'nome')
      || ' ' || (sit -> 'convites' -> 0 ->> 'papel') || ' removido=' || (sit ->> 'removido') || ';';

    perform set_config('request.jwt.claims', json_build_object('sub', ex, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ex::text, true);
    set local role authenticated;
    sit := public.situacao_da_conta();
    set local role postgres;
    res := res || 'removida=' || jsonb_array_length(sit -> 'convites') || ' removido=' || (sit ->> 'removido') || ';';

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    sit := public.situacao_da_conta();
    set local role postgres;
    res := res || 'ativo=' || jsonb_array_length(sit -> 'convites') || ' removido=' || (sit ->> 'removido') || ';';
    res := res || 'anon=' || has_function_privilege('anon', 'public.situacao_da_conta()', 'execute') || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'novo=1 Seu Teste cuidador removido=false;removida=0 removido=true;ativo=0 removido=false;anon=false;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da situação da conta FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
