-- Resumo de um laudo escrito (ultrassom, raio-X): a IA lê o arquivo, a família confere com
-- o laudo ao lado, e o resumo vira um exame sem valores. Assim ele aparece onde os exames
-- aparecem (Resultados, linha do tempo, Visão 360, pasta de exames) e fica fora das
-- tendências, que só usam valores.
--
-- . Só a família (administrador ou familiar) guarda o resumo, e só de um resultado já
--   marcado como laudo.
-- . Corrigir um resumo já guardado é com o administrador, como nos valores.
-- . A conclusão é a do laudo, copiada; os achados são no máximo três frases.
-- . O arquivo copiado para "exames" fica ligado ao pedido (exame_arquivo): apagar o envio
--   leva o resumo junto, como já acontece com os valores.

alter table public.exame
  add column if not exists laudo boolean not null default false,
  add column if not exists achados text[] not null default '{}',
  add column if not exists conclusao text;

create or replace function public.guardar_laudo(
  p_pedido uuid,
  p_tipo text,
  p_laboratorio text,
  p_data timestamptz,
  p_arquivo_url text,
  p_achados text[],
  p_conclusao text
)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  p pedido_exame;
  v_id uuid;
  v_tipo text := left(nullif(btrim(p_tipo), ''), 160);
  v_lab text := left(nullif(btrim(p_laboratorio), ''), 160);
  v_conclusao text := left(nullif(btrim(p_conclusao), ''), 2000);
  v_achados text[];
begin
  p := public.pedido_exame_da_rede(p_pedido);
  if not (public.is_admin(p.idoso_id) or public.papel_em(p.idoso_id) = 'familiar') then
    raise exception 'Só a família guarda o resumo de um laudo.';
  end if;
  if not p.laudo or p.status <> 'concluido' then
    raise exception 'Este resultado não está marcado como laudo.';
  end if;

  v_achados := array(
    select left(btrim(a), 400)
      from unnest(coalesce(p_achados, '{}'::text[])) with ordinality as t(a, n)
     where btrim(a) <> ''
     order by n
     limit 3);
  if v_conclusao is null and cardinality(v_achados) = 0 then
    raise exception 'O resumo está vazio.';
  end if;
  if v_tipo is null then
    raise exception 'Diga que exame é.';
  end if;
  if p_data is null then
    raise exception 'Informe a data do exame.';
  end if;

  if p.exame_arquivo is not null then
    if not public.is_admin(p.idoso_id) then
      raise exception 'O resumo já foi guardado. Corrigir é com quem administra.';
    end if;
    update exame
       set tipo = v_tipo, laboratorio = v_lab, data = p_data, achados = v_achados,
           conclusao = v_conclusao, editado_por = auth.uid()
     where idoso_id = p.idoso_id and arquivo_url = p.exame_arquivo and laudo and deleted_at is null
    returning id into v_id;
    if v_id is null then
      raise exception 'Não encontrei o resumo deste laudo.';
    end if;
    return v_id;
  end if;

  if p_arquivo_url is null or p_arquivo_url not like p.idoso_id::text || '/%' then
    raise exception 'Caminho de arquivo inválido.';
  end if;
  insert into exame (idoso_id, tipo, laboratorio, data, arquivo_url, confirmado_por, confirmado_em,
                     autor_id, laudo, achados, conclusao)
  values (p.idoso_id, v_tipo, v_lab, p_data, p_arquivo_url, auth.uid(), now(),
          auth.uid(), true, v_achados, v_conclusao)
  returning id into v_id;

  -- O resultado enviado sem pedido deixa de se chamar "Resultado de dd/mm".
  update pedido_exame
     set exame_arquivo = p_arquivo_url,
         exames = case when avulso and exames[1] like 'Resultado de %' then array[v_tipo] else exames end
   where id = p.id;
  return v_id;
end $$;
revoke all on function public.guardar_laudo(uuid, text, text, timestamptz, text, text[], text) from public, anon;
grant execute on function public.guardar_laudo(uuid, text, text, timestamptz, text, text[], text) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  fam uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ido uuid;
  d1 uuid;
  p1 uuid;
  ex uuid;
  res text := '';
  r text;
  v text;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'),
      (fam, 'teste-fam-' || fam || '@exemplo.invalid'),
      (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de resumo de laudo') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (fam, ido, 'familiar', false), (cui, ido, 'cuidador', false);

    -- quem cuida envia o laudo
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    insert into public.documento (idoso_id, nome, arquivo_url, autor_id, envio)
      values (ido, 'ultrassom', ido || '/ultrassom.pdf', cui, 'resultado_exame') returning id into d1;
    p1 := public.registrar_resultado_avulso(d1);

    -- A. antes de ser laudo, nao guarda
    perform set_config('request.jwt.claims', json_build_object('sub', fam, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fam::text, true);
    set local role authenticated;
    begin
      perform public.guardar_laudo(p1, 'US', null, now(), ido || '/c.pdf', array['a'], 'c');
      res := res || 'antes=permitido;';
    exception when others then res := res || 'antes=bloqueado;';
    end;
    perform public.marcar_laudo(p1);

    -- B. quem cuida nao guarda
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    begin
      perform public.guardar_laudo(p1, 'US', null, now(), ido || '/c.pdf', array['a'], 'c');
      res := res || 'cuidadora=permitido;';
    exception when others then res := res || 'cuidadora=bloqueado;';
    end;

    -- C. resumo vazio e recusado; o familiar guarda (no maximo 3 achados)
    perform set_config('request.jwt.claims', json_build_object('sub', fam, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fam::text, true);
    set local role authenticated;
    begin
      perform public.guardar_laudo(p1, 'US', null, now(), ido || '/c.pdf', array[' ', ''], '  ');
      res := res || 'vazio=permitido;';
    exception when others then res := res || 'vazio=bloqueado;';
    end;
    ex := public.guardar_laudo(p1, 'Ultrassonografia do joelho', 'Clinica X', now(), ido || '/copia.pdf',
      array[' achado 1 ', '', 'achado 2', 'achado 3', 'achado 4'], 'Pequeno derrame articular.');
    select laudo || ':' || cardinality(achados) || ':' || achados[1] into v from public.exame where id = ex;
    res := res || 'guardou=' || v || ';';
    select exames[1] || ':' || (exame_arquivo = ido || '/copia.pdf') into v from public.pedido_exame where id = p1;
    res := res || 'pedido=' || v || ';';

    -- D. depois de guardado, o familiar nao corrige; o administrador corrige no mesmo exame
    begin
      perform public.guardar_laudo(p1, 'Outro', null, now(), null, array['x'], null);
      res := res || 'familiar_corrige=permitido;';
    exception when others then res := res || 'familiar_corrige=bloqueado;';
    end;
    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    perform public.guardar_laudo(p1, 'Ultrassonografia do joelho direito', null, now(), null, array['y'], 'Cisto de Baker.');
    select count(*) || ':' || max(conclusao) into v from public.exame where idoso_id = ido and deleted_at is null;
    res := res || 'corrigido=' || v || ';';

    -- E. quem cuida ve o resumo (ela ve os exames)
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    select count(*) into v from public.exame where idoso_id = ido and laudo;
    res := res || 'cuidadora_ve=' || v || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'antes=bloqueado;cuidadora=bloqueado;vazio=bloqueado;guardou=true:3:achado 1;pedido=Ultrassonografia do joelho:true;'
      || 'familiar_corrige=bloqueado;corrigido=1:Cisto de Baker.;cuidadora_ve=1;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do resumo do laudo FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
