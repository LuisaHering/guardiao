-- Guardião: a tela do convite precisa saber, antes de a pessoa tocar em "Aceitar", se o
-- convite é para a conta conectada. Antes, quem abria o link com outra conta aberta no
-- navegador só descobria pelo erro, sem saber qual conta era nem como trocar.
-- Responde só sim ou não: o e-mail convidado não é revelado.

create or replace function public.convite_info(p_token text)
returns jsonb language sql security definer stable set search_path = public as $$
  select case when c.id is null then null else jsonb_build_object(
    'idoso_nome', i.nome,
    'papel', c.papel,
    'aceito', c.aceito_em is not null,
    'expirado', (c.expira_em is not null and c.expira_em < now()),
    'para_esta_conta', coalesce(
      (select lower(btrim(u.email)) = lower(btrim(c.email)) from auth.users u where u.id = auth.uid()),
      false)
  ) end
  from convite c
  join idoso i on i.id = c.idoso_id
  where c.token = p_token;
$$;

grant execute on function public.convite_info(text) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  certo uuid := gen_random_uuid();
  errado uuid := gen_random_uuid();
  ido uuid;
  tok text := gen_random_uuid()::text;
  res text := '';
  r text;
  v text;
begin
  begin
    insert into auth.users (id, email) values
      (certo, 'Convidada-' || certo || '@exemplo.invalid'),
      (errado, 'outra-' || errado || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de convite') returning id into ido;
    insert into public.convite (idoso_id, email, papel, token)
      values (ido, 'convidada-' || certo || '@exemplo.invalid', 'cuidador', tok);

    perform set_config('request.jwt.claims', json_build_object('sub', errado, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', errado::text, true);
    set local role authenticated;
    v := public.convite_info(tok) ->> 'para_esta_conta';
    set local role postgres;
    res := res || 'outra_conta=' || v || ';';

    perform set_config('request.jwt.claims', json_build_object('sub', certo, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', certo::text, true);
    set local role authenticated;
    v := public.convite_info(tok) ->> 'para_esta_conta';
    set local role postgres;
    res := res || 'conta_convidada=' || v || ';';

    raise exception 'RESULTADO_TESTE|%|%', res, 'outra_conta=false;conta_convidada=true;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do convite para esta conta FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
