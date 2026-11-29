-- Quem pode alterar ou remover o que foi registrado.
--
--   alergia, condição e contato de emergência (alimentam o QR de emergência):
--       só o administrador. Adicionar continua aberto à rede.
--   diário, humor, sintoma, preferência e memória:
--       quem escreveu ou o administrador.
--   exceção: marcar um sintoma como resolvido (ou reabrir) continua aberto à rede, porque é
--       um registro do cuidado, e não uma correção do que outra pessoa escreveu.
--
-- A regra é um gatilho, e não uma política: a pessoa recebe a explicação, em vez de a
-- alteração simplesmente não acontecer. Quem é de fora continua sem enxergar as linhas (RLS).

create or replace function public.guarda_so_admin()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if auth.uid() is null or public.is_admin(old.idoso_id) then
    return new;
  end if;
  raise exception 'Só o administrador pode alterar ou remover isto.' using errcode = '42501';
end $$;

create or replace function public.guarda_autor_ou_admin()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_da_resolucao constant text[] := array['resolvido_em', 'resolvido_por', 'resolvido_mensagem_id', 'updated_at'];
begin
  if auth.uid() is null or old.autor_id = auth.uid() or public.is_admin(old.idoso_id) then
    return new;
  end if;
  if tg_table_name = 'sintoma' and (to_jsonb(new) - v_da_resolucao) = (to_jsonb(old) - v_da_resolucao) then
    return new;
  end if;
  raise exception 'Só quem escreveu ou o administrador pode alterar ou remover isto.' using errcode = '42501';
end $$;

do $$
declare t text;
begin
  foreach t in array array['alergia', 'condicao', 'contato_emergencia'] loop
    execute format('drop trigger if exists trg_guarda on public.%I', t);
    execute format('create trigger trg_guarda before update on public.%I for each row execute function public.guarda_so_admin()', t);
  end loop;
  foreach t in array array['entrada_diario', 'humor', 'sintoma', 'preferencia', 'memoria'] loop
    execute format('drop trigger if exists trg_guarda on public.%I', t);
    execute format('create trigger trg_guarda before update on public.%I for each row execute function public.guarda_autor_ou_admin()', t);
  end loop;
end $$;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  fam uuid := gen_random_uuid();
  fora uuid := gen_random_uuid();
  ido uuid;
  ale uuid;
  con uuid;
  tel uuid;
  sin uuid;
  pre uuid;
  mem uuid;
  dia uuid;
  meu uuid;
  pre_cui uuid;
  ale_cui uuid;
  res text := '';
  r text;
  v text;
  n int;
  passo record;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid'),
      (fam, 'teste-fam-' || fam || '@exemplo.invalid'), (fora, 'teste-fora-' || fora || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de permissao') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false), (fam, ido, 'familiar', false);

    insert into public.alergia (idoso_id, autor_id, substancia) values (ido, adm, 'dipirona') returning id into ale;
    insert into public.condicao (idoso_id, autor_id, nome) values (ido, adm, 'condicao') returning id into con;
    insert into public.contato_emergencia (idoso_id, nome) values (ido, 'contato') returning id into tel;
    insert into public.sintoma (idoso_id, autor_id, descricao) values (ido, adm, 'dor') returning id into sin;
    insert into public.preferencia (idoso_id, autor_id, chave) values (ido, adm, 'cafe') returning id into pre;
    insert into public.memoria (idoso_id, autor_id, titulo) values (ido, adm, 'infancia') returning id into mem;
    insert into public.entrada_diario (idoso_id, autor_id, alimentacao) values (ido, adm, 'bem') returning id into dia;

    -- cada tentativa: quem, o nome do passo e o comando
    for passo in
      select * from (values
        (cui, 'cui_alergia', format('update public.alergia set deleted_at = now() where id = %L', ale)),
        (cui, 'cui_condicao', format('update public.condicao set deleted_at = now() where id = %L', con)),
        (cui, 'cui_contato', format('update public.contato_emergencia set deleted_at = now() where id = %L', tel)),
        (fam, 'fam_alergia', format('update public.alergia set substancia = %L where id = %L', 'outra', ale)),
        (cui, 'cui_diario_alheio', format('update public.entrada_diario set deleted_at = now() where id = %L', dia)),
        (cui, 'cui_edita_sintoma', format('update public.sintoma set descricao = %L where id = %L', 'x', sin)),
        (cui, 'cui_apaga_sintoma', format('update public.sintoma set deleted_at = now() where id = %L', sin)),
        (cui, 'cui_resolve_e_edita', format('update public.sintoma set resolvido_em = now(), descricao = %L where id = %L', 'x', sin)),
        (cui, 'cui_resolve', format('update public.sintoma set resolvido_em = now(), resolvido_por = %L where id = %L', cui, sin)),
        (cui, 'cui_reabre', format('update public.sintoma set resolvido_em = null, resolvido_por = null where id = %L', sin)),
        (cui, 'cui_preferencia', format('update public.preferencia set deleted_at = now() where id = %L', pre)),
        (fam, 'fam_memoria', format('update public.memoria set titulo = %L where id = %L', 'x', mem)),
        (fora, 'fora_sintoma', format('update public.sintoma set resolvido_em = now() where id = %L', sin)),
        (adm, 'adm_alergia', format('update public.alergia set deleted_at = now() where id = %L', ale)),
        (adm, 'adm_contato', format('update public.contato_emergencia set deleted_at = now() where id = %L', tel))
      ) as t(quem, nome, comando)
    loop
      perform set_config('request.jwt.claims', json_build_object('sub', passo.quem, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', passo.quem::text, true);
      begin
        set local role authenticated;
        execute passo.comando;
        get diagnostics n = row_count;
        set local role postgres;
        res := res || passo.nome || '=' || case when n = 0 then 'nada' else 'feito' end || ';';
      exception when insufficient_privilege then
        set local role postgres;
        res := res || passo.nome || '=barrado;';
      end;
    end loop;

    -- quem cuida adiciona alergia, mas depois nao tira; o administrador corrige o que e dela
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    insert into public.alergia (idoso_id, autor_id, substancia) values (ido, cui, 'latex') returning id into ale_cui;
    insert into public.preferencia (idoso_id, autor_id, chave) values (ido, cui, 'radio') returning id into pre_cui;
    begin
      update public.alergia set deleted_at = now() where id = ale_cui;
      res := res || 'cui_a_propria_alergia=feito;';
    exception when insufficient_privilege then
      res := res || 'cui_a_propria_alergia=barrado;';
    end;

    -- quem cuida remove o proprio dia, e vao junto o humor e a queixa
    set local role authenticated;
    meu := public.registrar_dia(ido, null, null, null, array['Com dor'], 'joelho');
    update public.entrada_diario set deleted_at = now() where id = meu;
    set local role postgres;
    select (select count(*) from public.humor where entrada_id = meu and deleted_at is null) || ' '
        || (select count(*) from public.sintoma where entrada_id = meu and deleted_at is null) into v;
    res := res || 'proprio_dia=' || v || ';';

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    update public.preferencia set deleted_at = now() where id = pre_cui;
    get diagnostics n = row_count;
    set local role postgres;
    res := res || 'adm_no_alheio=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'cui_alergia=barrado;cui_condicao=barrado;cui_contato=barrado;fam_alergia=barrado;'
      'cui_diario_alheio=barrado;cui_edita_sintoma=barrado;cui_apaga_sintoma=barrado;cui_resolve_e_edita=barrado;'
      'cui_resolve=feito;cui_reabre=feito;cui_preferencia=barrado;fam_memoria=barrado;fora_sintoma=nada;'
      'adm_alergia=feito;adm_contato=feito;cui_a_propria_alergia=barrado;proprio_dia=0 0;adm_no_alheio=1;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste de permissao FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
