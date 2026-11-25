-- "Contar como foi o dia", uma pergunta por tela. Salvar grava de uma vez: a entrada do
-- diário, como a pessoa estava e, se estiver doente ou com dor, a queixa (como sintoma,
-- para aparecer em "Queixas dos últimos 60 dias") com aviso ao administrador.
--
-- Remover a entrada leva junto o que nasceu dela.

alter table public.humor
  add column if not exists entrada_id uuid references public.entrada_diario (id) on delete set null;
alter table public.sintoma
  add column if not exists entrada_id uuid references public.entrada_diario (id) on delete set null;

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

    if not public.is_admin(p_idoso) then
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
        p_familiar_so_admin := true,
        p_excluir := v_uid
      );
    end if;
  end if;
  return v_entrada;
end $$;
revoke all on function public.registrar_dia(uuid, text, text, text, text[], text, text) from public, anon;
grant execute on function public.registrar_dia(uuid, text, text, text, text[], text, text) to authenticated;

create or replace function public.trg_entrada_removida()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update humor set deleted_at = new.deleted_at where entrada_id = new.id and deleted_at is null;
    update sintoma set deleted_at = new.deleted_at where entrada_id = new.id and deleted_at is null;
    update alerta_destinatario d set lido_em = now()
      from alerta a
     where a.id = d.alerta_id and a.idoso_id = new.idoso_id and d.lido_em is null
       and a.chave = 'dia_queixa:' || new.id;
  end if;
  return new;
end $$;

drop trigger if exists trg_entrada_removida on public.entrada_diario;
create trigger trg_entrada_removida
  after update on public.entrada_diario
  for each row execute function public.trg_entrada_removida();

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  fora uuid := gen_random_uuid();
  ido uuid;
  e1 uuid;
  e2 uuid;
  res text := '';
  r text;
  v text;
  n int;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid'),
      (fora, 'teste-fora-' || fora || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste do dia') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false);

    perform set_config('request.jwt.claims', json_build_object('sub', fora, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fora::text, true);
    set local role authenticated;
    begin
      perform public.registrar_dia(ido, 'x');
      res := res || 'de_fora=permitido;';
    exception when others then res := res || 'de_fora=bloqueado;';
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    begin
      perform public.registrar_dia(ido, '  ', null, null, array[]::text[]);
      res := res || 'vazio=permitido;';
    exception when others then res := res || 'vazio=bloqueado;';
    end;
    set local role authenticated;
    begin
      perform public.registrar_dia(ido, null, null, null, array['Inventado']);
      res := res || 'opcao_inventada=permitida;';
    exception when others then res := res || 'opcao_inventada=bloqueada;';
    end;

    -- sem queixa de saude: nem sintoma nem aviso, mesmo que venha texto de queixa
    set local role authenticated;
    perform public.registrar_dia(ido, null, null, null, array['Feliz'], 'nao era para guardar');
    select count(*) into n from public.sintoma where idoso_id = ido;
    set local role postgres;
    select count(*)::text || ' ' || n into v from public.alerta where idoso_id = ido and tipo = 'dia_com_queixa';
    res := res || 'feliz=' || v || ';';

    -- com dor: diario, humor, sintoma e aviso so para o administrador
    set local role authenticated;
    e1 := public.registrar_dia(ido, 'Comeu bem', null, null, array['Triste', 'Com dor'], 'dor no joelho');
    select (select alimentacao from public.entrada_diario where id = e1) || '|'
        || (select humor from public.humor where entrada_id = e1) || '|'
        || (select descricao from public.sintoma where entrada_id = e1) into v;
    res := res || 'dor=' || replace(v, '|', '/') || ';';
    set local role postgres;
    select string_agg(case d.usuario_id when adm then 'admin' else 'outro' end, ',') into v
      from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.idoso_id = ido and a.chave = 'dia_queixa:' || e1;
    res := res || 'avisado=' || coalesce(v, 'ninguem') || ';';

    -- remover a entrada leva humor, sintoma e o aviso nao lido
    set local role authenticated;
    update public.entrada_diario set deleted_at = now() where id = e1;
    set local role postgres;
    select (select count(*) from public.humor where entrada_id = e1 and deleted_at is null) || ' '
        || (select count(*) from public.sintoma where entrada_id = e1 and deleted_at is null) || ' '
        || (select count(*) from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
             where a.chave = 'dia_queixa:' || e1 and d.lido_em is null) into v;
    res := res || 'removida=' || v || ';';

    -- o administrador registrando nao avisa a si mesmo
    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    e2 := public.registrar_dia(ido, null, null, null, array['Doente']);
    set local role postgres;
    select count(*) into n from public.alerta where idoso_id = ido and chave = 'dia_queixa:' || e2;
    res := res || 'admin=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'de_fora=bloqueado;vazio=bloqueado;opcao_inventada=bloqueada;feliz=0 0;'
      'dor=Comeu bem/Triste, Com dor/Com dor: dor no joelho;avisado=admin;removida=0 0 0;admin=0;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do dia FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
