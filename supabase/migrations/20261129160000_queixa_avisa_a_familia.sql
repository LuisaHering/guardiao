-- "Doente" e "Com dor" no relato do dia passam a avisar a família toda, como o sintoma:
-- todos os familiares, menos quem contou (decisão de 29/11/2026). Antes avisava só o
-- administrador, e ninguém quando era ele quem registrava. O resto da função não muda.

create or replace function public.registrar_dia(
  p_idoso uuid,
  p_alimentacao text default null,
  p_sono text default null,
  p_ocorrencias text default null,
  p_humores text[] default null,
  p_queixa text default null,
  p_foto text default null
) returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_alimentacao text := nullif(btrim(p_alimentacao), '');
  v_sono text := nullif(btrim(p_sono), '');
  v_ocorrencias text := nullif(btrim(p_ocorrencias), '');
  v_queixa text := nullif(btrim(p_queixa), '');
  v_humores text[] := coalesce(p_humores, array[]::text[]);
  v_mal text[];
  v_descricao text;
  v_entrada uuid;
  v_quem text;
begin
  if v_uid is null or not public.is_member(p_idoso) then
    raise exception 'Sem acesso a este cuidado.';
  end if;
  if not v_humores <@ array['Feliz', 'Bem', 'Triste', 'Com raiva', 'Com ansiedade', 'Sem energia', 'Doente', 'Com dor'] then
    raise exception 'Opção desconhecida.';
  end if;
  if v_alimentacao is null and v_sono is null and v_ocorrencias is null and cardinality(v_humores) = 0 then
    raise exception 'Responda pelo menos uma pergunta.';
  end if;
  if greatest(length(v_alimentacao), length(v_sono), length(v_ocorrencias)) > 2000 or length(v_queixa) > 500 then
    raise exception 'O texto ficou grande demais.';
  end if;
  if p_foto is not null and p_foto not like p_idoso::text || '/%' then
    raise exception 'Caminho de arquivo inválido.';
  end if;

  insert into entrada_diario (idoso_id, autor_id, alimentacao, sono, ocorrencias, foto_url)
  values (p_idoso, v_uid, v_alimentacao, v_sono, v_ocorrencias, p_foto)
  returning id into v_entrada;

  if cardinality(v_humores) > 0 then
    insert into humor (idoso_id, autor_id, humor, entrada_id)
    values (p_idoso, v_uid, array_to_string(v_humores, ', '), v_entrada);
  end if;

  v_mal := array(select x from unnest(v_humores) x where x in ('Doente', 'Com dor'));
  if cardinality(v_mal) > 0 then
    v_descricao := array_to_string(v_mal, ' e ') || coalesce(': ' || v_queixa, '');
    insert into sintoma (idoso_id, autor_id, descricao, entrada_id)
    values (p_idoso, v_uid, v_descricao, v_entrada);

    select coalesce(nullif(u.nome, ''), 'Alguém da rede') into v_quem from usuario u where u.id = v_uid;
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'dia_com_queixa',
      p_severidade := 'atencao',
      p_natureza := 'clinico',
      p_titulo := array_to_string(v_mal, ' e '),
      p_ref_tipo := 'entrada_diario',
      p_ref_id := v_entrada,
      p_chave := 'dia_queixa:' || v_entrada,
      p_texto_familiar := coalesce(v_quem, 'Alguém da rede') || ' contou como foi o dia e marcou: ' || v_descricao
        || case when v_queixa is null then '. Não disse o que está sentindo.' else '' end,
      p_excluir := v_uid
    );
  end if;
  return v_entrada;
end $$;
revoke all on function public.registrar_dia(uuid, text, text, text, text[], text, text) from public, anon;
grant execute on function public.registrar_dia(uuid, text, text, text, text[], text, text) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  fam uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ido uuid;
  e1 uuid;
  res text := '';
  r text;
  v text;
  n int;
  passo record;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (fam, 'teste-fam-' || fam || '@exemplo.invalid'),
      (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste da queixa') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (fam, ido, 'familiar', false), (cui, ido, 'cuidador', false);

    for passo in
      select * from (values (cui, 'cuidadora', 'Com dor'), (adm, 'admin', 'Doente'), (fam, 'familiar', 'Com dor')) as t(quem, nome, humor)
    loop
      perform set_config('request.jwt.claims', json_build_object('sub', passo.quem, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', passo.quem::text, true);
      set local role authenticated;
      e1 := public.registrar_dia(ido, null, null, null, array[passo.humor], 'joelho');
      set local role postgres;
      select string_agg(case d.usuario_id when adm then 'admin' when fam then 'familiar' else 'cuidadora' end, ','
                        order by case d.usuario_id when adm then 1 when fam then 2 else 3 end)
        into v from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
       where a.chave = 'dia_queixa:' || e1;
      res := res || passo.nome || '>' || coalesce(v, 'ninguem') || ';';
    end loop;

    -- um aviso por relato, sem o aviso de sintoma junto; remover o relato tira o nao lido
    select count(*) into n from public.alerta where idoso_id = ido and tipo = 'sintoma_novo';
    res := res || 'sintoma=' || n || ';';
    set local role authenticated;
    update public.entrada_diario set deleted_at = now() where id = e1;
    set local role postgres;
    select count(*) into n from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave = 'dia_queixa:' || e1 and d.lido_em is null;
    res := res || 'removido=' || n || ';';

    -- sem queixa, nenhum aviso
    set local role authenticated;
    e1 := public.registrar_dia(ido, null, null, null, array['Feliz']);
    set local role postgres;
    select count(*) into n from public.alerta where idoso_id = ido and chave = 'dia_queixa:' || e1;
    res := res || 'feliz=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'cuidadora>admin,familiar;admin>familiar;familiar>admin;sintoma=0;removido=0;feliz=0;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da queixa FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
