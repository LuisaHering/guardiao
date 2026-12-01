-- Guardião: quem volta por um convite volta com o que o convite diz.
-- Antes, reativar um vínculo removido mudava só o papel: um administrador removido e
-- convidado de novo como cuidador voltava administrador.

create or replace function public.aceitar_convite(p_token text)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_conv convite;
  v_uid uuid;
  v_email text;
begin
  v_uid := auth.uid();
  if v_uid is null then
    raise exception 'sem sessao';
  end if;

  select * into v_conv from convite where token = p_token;
  if v_conv.id is null then
    raise exception 'Este convite não é válido.';
  end if;
  if v_conv.aceito_em is not null then
    raise exception 'Este convite já foi aceito.';
  end if;
  if v_conv.expira_em is not null and v_conv.expira_em < now() then
    raise exception 'Este convite expirou. Peça um novo.';
  end if;

  select email into v_email from auth.users where id = v_uid;
  if lower(btrim(coalesce(v_email, ''))) <> lower(btrim(v_conv.email)) then
    raise exception 'Este convite foi feito para outro e-mail. Entre com a conta do e-mail convidado.';
  end if;

  insert into vinculo (usuario_id, idoso_id, papel, admin, pode_contribuir, convite_id)
    values (v_uid, v_conv.idoso_id, v_conv.papel, v_conv.admin, true, v_conv.id)
    on conflict (usuario_id, idoso_id)
      do update set deleted_at = null,
                    papel = excluded.papel,
                    admin = excluded.admin,
                    pode_contribuir = excluded.pode_contribuir,
                    convite_id = excluded.convite_id;

  update convite set aceito_em = now() where id = v_conv.id;

  return v_conv.idoso_id;
end $$;

revoke all on function public.aceitar_convite(text) from public, anon;
grant execute on function public.aceitar_convite(text) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  ex uuid := gen_random_uuid();
  ido uuid;
  tok text := gen_random_uuid()::text;
  res text := '';
  r text;
  v text;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (ex, 'teste-ex-' || ex || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de reconvite') returning id into ido;
    -- era administrador e foi removido
    insert into public.vinculo (usuario_id, idoso_id, papel, admin, deleted_at) values
      (adm, ido, 'familiar', true, null), (ex, ido, 'familiar', true, now());
    insert into public.convite (idoso_id, email, papel, admin, token)
      values (ido, 'teste-ex-' || ex || '@exemplo.invalid', 'cuidador', false, tok);

    perform set_config('request.jwt.claims', json_build_object('sub', ex, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ex::text, true);
    set local role authenticated;
    perform public.aceitar_convite(tok);
    set local role postgres;

    select papel || ' admin=' || admin || ' ativo=' || (deleted_at is null) into v
      from public.vinculo where usuario_id = ex and idoso_id = ido;
    res := res || 'voltou=' || v || ';';
    res := res || 'anon_executa=' || has_function_privilege('anon', 'public.aceitar_convite(text)', 'execute') || ';';

    raise exception 'RESULTADO_TESTE|%|%', res, 'voltou=cuidador admin=false ativo=true;anon_executa=false;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do reconvite FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
