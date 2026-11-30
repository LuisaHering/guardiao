-- Guardião: o que está fora da faixa continua valendo até um resultado mais recente
-- DO MESMO ITEM mostrar que voltou à faixa.
--
-- . Um exame novo que não mediu o item não apaga o resultado anterior.
-- . Um resultado mais novo sem faixa no laudo não diz que voltou: vale o anterior.
-- . Há no máximo um aviso aberto por item, o do resultado que está valendo. Quando um
--   resultado mais novo chega, o aviso anterior é fechado.
-- . Itens que já estavam fora da faixa antes de os avisos existirem passam a ter aviso.
--
-- A mesma regra, para as telas, está em lib/tendencia.ts (foraDaFaixaAgora, com testes).

create or replace function public.sincronizar_avisos_fora_da_faixa(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  r record;
  v_data text;
  v_lado text;
  v_chaves text[] := '{}';
begin
  for r in
    select *
      from (
        select distinct on (a.id)
               er.id, er.valor, er.unidade, er.ref_min, er.ref_max, a.nome_canonico, e.data, e.laboratorio
          from exame_resultado er
          join exame e on e.id = er.exame_id
          join analito a on a.id = er.analito_id
         where e.idoso_id = p_idoso and e.deleted_at is null and e.data is not null
           and a.fundido_em is null and er.valor is not null
           and (er.ref_min is not null or er.ref_max is not null)
         order by a.id, e.data desc, e.created_at desc, er.id
      ) vigente
     where (vigente.ref_min is not null and vigente.valor < vigente.ref_min)
        or (vigente.ref_max is not null and vigente.valor > vigente.ref_max)
     order by vigente.data, vigente.nome_canonico
  loop
    v_chaves := array_append(v_chaves, 'exame_fora:' || r.id);
    v_data := to_char(r.data at time zone 'America/Sao_Paulo', 'DD/MM/YYYY');
    v_lado := case when r.ref_min is not null and r.valor < r.ref_min then 'abaixo' else 'acima' end;

    -- a chave impede um segundo aviso do mesmo resultado, mesmo depois de lido
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'exame_fora_da_faixa',
      p_severidade := 'atencao',
      p_natureza := 'clinico',
      p_titulo := 'Resultado fora da faixa: ' || r.nome_canonico,
      p_ref_tipo := 'exame_resultado',
      p_ref_id := r.id,
      p_chave := 'exame_fora:' || r.id,
      p_texto_familiar := r.nome_canonico || ': ' || public.fmt_num(r.valor) || ' ' || coalesce(r.unidade, '')
        || ' (faixa do laudo: ' || public.faixa_texto(r.ref_min, r.ref_max) || '), exame de ' || v_data
        || coalesce(' no ' || nullif(r.laboratorio, ''), '') || '. '
        || 'O resultado está ' || v_lado || ' da faixa impressa no laudo.',
      p_texto_titular := 'O resultado de ' || r.nome_canonico || ' no seu exame de ' || v_data
        || ' ficou ' || v_lado || ' da faixa de referência do laudo. '
        || 'Vale conversar com seu médico na próxima consulta. Sua família também foi avisada.'
    );
  end loop;

  -- fecha o que deixou de valer (voltou à faixa, foi superado ou o exame saiu)
  perform public.marcar_avisos_lidos(p_idoso, array(
    select a.chave from alerta a
     where a.idoso_id = p_idoso and a.tipo = 'exame_fora_da_faixa' and a.chave is not null
       and not (a.chave = any (v_chaves))));
end $$;

revoke all on function public.sincronizar_avisos_fora_da_faixa(uuid) from public, anon, authenticated;

-- Ao conferir um exame: não avisa sobre resultado que um exame mais recente já superou.
create or replace function public.gerar_alertas_exame(p_exame uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_idoso uuid;
begin
  select idoso_id into v_idoso from exame where id = p_exame;
  if not found then
    return;
  end if;
  if not public.is_member(v_idoso) then
    raise exception 'Sem acesso a este idoso.';
  end if;
  perform public.sincronizar_avisos_fora_da_faixa(v_idoso);
end $$;

revoke all on function public.gerar_alertas_exame(uuid) from public, anon;
grant execute on function public.gerar_alertas_exame(uuid) to authenticated;

-- A rotina que o sino e a tela de Alertas já chamam passa a manter a regra em dia.
create or replace function public.gerar_alertas_exames(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p pedido_exame;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_texto text;
begin
  if not public.is_member(p_idoso) then
    return;
  end if;

  perform public.sincronizar_avisos_fora_da_faixa(p_idoso);

  for p in select * from pedido_exame
            where idoso_id = p_idoso and status = 'falta_marcar'
              and v_hoje - (falta_desde at time zone 'America/Sao_Paulo')::date >= 7
  loop
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'exame_falta_marcar',
      p_severidade := 'atencao',
      p_natureza := 'operacional',
      p_titulo := 'Exame sem marcar há uma semana',
      p_ref_tipo := 'pedido_exame',
      p_ref_id := p.id,
      p_chave := 'exame_marcar:' || p.id || ':' || to_char(p.falta_desde, 'YYYYMMDDHH24MISS'),
      p_texto_familiar := 'O exame (' || array_to_string(p.exames, ', ') || ') está sem marcar desde '
        || to_char(p.falta_desde at time zone 'America/Sao_Paulo', 'DD/MM') || '.',
      p_familiar_so_admin := true
    );
  end loop;

  for p in select * from pedido_exame
            where idoso_id = p_idoso and status = 'marcado' and dia = v_hoje + 1
  loop
    v_texto := 'Amanhã' || coalesce(' às ' || p.hora, '') || ' tem exame: ' || array_to_string(p.exames, ', ')
      || coalesce(' (' || p.laboratorio || ')', '') || '. '
      || coalesce('Preparo: ' || p.preparo, 'Confirme o preparo com o laboratório.')
      || ' Levar o pedido, a carteirinha do plano e o RG.';
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'exame_vespera',
      p_severidade := 'atencao',
      p_natureza := 'operacional',
      p_titulo := 'Amanhã tem exame',
      p_ref_tipo := 'pedido_exame',
      p_ref_id := p.id,
      p_chave := 'exame_vespera:' || p.id || ':' || p.dia,
      p_texto_familiar := v_texto,
      p_texto_cuidador := v_texto,
      p_familiar_so_admin := true
    );
  end loop;
end $$;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ido uuid;
  col uuid;
  gli uuid;
  exa uuid;
  res text := '';
  r text;
  n int;

begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste fora da faixa') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false);
    insert into public.analito (idoso_id, nome_canonico) values (ido, 'Colesterol') returning id into col;
    insert into public.analito (idoso_id, nome_canonico) values (ido, 'Glicose') returning id into gli;

    -- 10/03: colesterol acima, glicose dentro. 20/09: os dois acima.
    insert into public.exame (idoso_id, data, confirmado_por) values (ido, '2026-03-10 12:00-03', adm) returning id into exa;
    insert into public.exame_resultado (exame_id, analito_id, valor, ref_min, ref_max)
      values (exa, col, 215, null, 190), (exa, gli, 92, 70, 99);
    insert into public.exame (idoso_id, data, confirmado_por) values (ido, '2026-09-20 12:00-03', adm) returning id into exa;
    insert into public.exame_resultado (exame_id, analito_id, valor, ref_min, ref_max)
      values (exa, col, 201, null, 190), (exa, gli, 100, 70, 99);

    create temp view abertos_teste as
      select string_agg(an.nome_canonico || ' ' || to_char(e.data at time zone 'America/Sao_Paulo', 'DD/MM'), ','
               order by an.nome_canonico, e.data) as lista, a.idoso_id
        from public.alerta a
        join public.exame_resultado er on er.id = a.referencia_id
        join public.exame e on e.id = er.exame_id
        join public.analito an on an.id = er.analito_id
       where a.tipo = 'exame_fora_da_faixa'
         and exists (select 1 from public.alerta_destinatario d where d.alerta_id = a.id and d.lido_em is null)
       group by a.idoso_id;

    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    perform public.gerar_alertas_exames(ido);
    set local role postgres;
    res := res || 'inicio=' || coalesce((select lista from abertos_teste where idoso_id = ido), 'nenhum') || ';';
    select count(*) into n from public.alerta a join public.alerta_destinatario d on d.alerta_id = a.id
     where a.idoso_id = ido and a.tipo = 'exame_fora_da_faixa' and d.usuario_id = cui;
    res := res || 'para_quem_cuida=' || n || ';';

    -- 20/11 mede só a glicose: o colesterol continua valendo
    insert into public.exame (idoso_id, data, confirmado_por) values (ido, '2026-11-20 12:00-03', adm) returning id into exa;
    insert into public.exame_resultado (exame_id, analito_id, valor, ref_min, ref_max) values (exa, gli, 130, 70, 99);
    set local role authenticated;
    perform public.gerar_alertas_exames(ido);
    perform public.gerar_alertas_exames(ido);
    set local role postgres;
    res := res || 'exame_sem_colesterol=' || coalesce((select lista from abertos_teste where idoso_id = ido), 'nenhum') || ';';

    -- glicose volta à faixa
    insert into public.exame (idoso_id, data, confirmado_por) values (ido, '2026-11-22 12:00-03', adm) returning id into exa;
    insert into public.exame_resultado (exame_id, analito_id, valor, ref_min, ref_max) values (exa, gli, 90, 70, 99);
    set local role authenticated;
    perform public.gerar_alertas_exames(ido);
    set local role postgres;
    res := res || 'glicose_voltou=' || coalesce((select lista from abertos_teste where idoso_id = ido), 'nenhum') || ';';

    -- colesterol sem faixa no laudo não diz que voltou
    insert into public.exame (idoso_id, data, confirmado_por) values (ido, '2026-11-23 12:00-03', adm) returning id into exa;
    insert into public.exame_resultado (exame_id, analito_id, valor) values (exa, col, 170);
    set local role authenticated;
    perform public.gerar_alertas_exames(ido);
    set local role postgres;
    res := res || 'sem_faixa=' || coalesce((select lista from abertos_teste where idoso_id = ido), 'nenhum') || ';';

    insert into public.exame (idoso_id, data, confirmado_por) values (ido, '2026-11-24 12:00-03', adm) returning id into exa;
    insert into public.exame_resultado (exame_id, analito_id, valor, ref_min, ref_max) values (exa, col, 180, null, 190);
    set local role authenticated;
    perform public.gerar_alertas_exames(ido);
    set local role postgres;
    res := res || 'colesterol_voltou=' || coalesce((select lista from abertos_teste where idoso_id = ido), 'nenhum') || ';';

    -- exame antigo conferido depois não ressuscita nada
    insert into public.exame (idoso_id, data, confirmado_por) values (ido, '2026-01-05 12:00-03', adm) returning id into exa;
    insert into public.exame_resultado (exame_id, analito_id, valor, ref_min, ref_max) values (exa, gli, 150, 70, 99);
    set local role authenticated;
    perform public.gerar_alertas_exame(exa);
    set local role postgres;
    res := res || 'antigo=' || coalesce((select lista from abertos_teste where idoso_id = ido), 'nenhum') || ';';
    select count(*) into n from public.alerta where idoso_id = ido and tipo = 'exame_fora_da_faixa';
    res := res || 'avisos_criados=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'inicio=Colesterol 20/09,Glicose 20/09;para_quem_cuida=0;'
      || 'exame_sem_colesterol=Colesterol 20/09,Glicose 20/11;glicose_voltou=Colesterol 20/09;'
      || 'sem_faixa=Colesterol 20/09;colesterol_voltou=nenhum;antigo=nenhum;avisos_criados=3;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da regra de fora da faixa FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
