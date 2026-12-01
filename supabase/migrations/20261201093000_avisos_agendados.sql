-- Guardião: os avisos que dependem do calendário (sem registro de remédio há dias, exame
-- ou consulta sem marcar há uma semana, véspera de exame ou consulta) eram criados só
-- quando alguém abria o aplicativo. O da véspera, por exemplo, se perdia se ninguém
-- abrisse naquele dia. Agora o banco os cria sozinho, de hora em hora (pg_cron).
--
-- Cada regra passa a morar numa função interna, sem a checagem de quem chama. As funções
-- de sempre (chamadas pelo aplicativo) só checam o vínculo e chamam a interna; o
-- agendador chama as internas para todas as pessoas cuidadas. Ninguém de fora executa as
-- internas nem o agendador.
--
-- Limite: o aviso fica pronto no aplicativo, mas ninguém é avisado fora dele (e-mail ou
-- notificação no celular ainda não existem).

-- alertas_silencio_de: a regra de gerar_alertas_silencio, sem a checagem de quem chama
create or replace function public.alertas_silencio_de(p_idoso uuid)
returns void
language plpgsql security definer set search_path = public as $$
declare
  v_ultimo date;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_dias int;
  v_ep text;
  v_desde text;
begin

  -- Último dia que recebeu algum registro.
  select max((rm.registrado_em at time zone 'America/Sao_Paulo')::date) into v_ultimo
  from registro_medicacao rm
  join medicacao m on m.id = rm.medicacao_id
  where m.idoso_id = p_idoso and rm.deleted_at is null;

  -- Sem nenhum registro anterior não é silêncio (cadastro novo não dispara alarme).
  if v_ultimo is null then
    return;
  end if;

  -- Dias já encerrados, depois do último registro, que tinham dose prevista.
  select count(*) into v_dias
  from generate_series(greatest(v_ultimo + 1, v_hoje - 90), v_hoje - 1, interval '1 day') g(dia)
  where exists (
    select 1 from medicacao m
    where m.idoso_id = p_idoso and public.med_vale_no_dia(m, g.dia::date)
  );

  v_ep := to_char(v_ultimo, 'YYYY-MM-DD');
  v_desde := to_char(v_ultimo, 'DD/MM');

  update alerta_destinatario d
     set lido_em = now()
    from alerta a
   where a.id = d.alerta_id
     and a.idoso_id = p_idoso
     and a.tipo in ('silencio_registro', 'silencio_escalado')
     and d.lido_em is null
     and (v_dias < 3 or a.chave not in ('silencio:' || v_ep, 'silencio_escalado:' || v_ep));

  if v_dias >= 3 then
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'silencio_registro',
      p_severidade := 'info',
      p_natureza := 'operacional',
      p_titulo := 'Sem registro de medicação desde ' || v_desde,
      p_ref_tipo := 'silencio',
      p_ref_id := null,
      p_chave := 'silencio:' || v_ep,
      p_texto_cuidador := 'Ninguém registra a medicação desde ' || v_desde || '. Quando puder, marque o que foi dado.'
    );
  end if;

  if v_dias >= 5 then
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'silencio_escalado',
      p_severidade := 'atencao',
      p_natureza := 'operacional',
      p_titulo := 'Sem registro de medicação desde ' || v_desde,
      p_ref_tipo := 'silencio',
      p_ref_id := null,
      p_chave := 'silencio_escalado:' || v_ep,
      p_texto_familiar := 'Não há registro de medicação desde ' || v_desde || ', e o aviso já tinha ido para quem cuida. Isto é sobre o registro, não necessariamente sobre a saúde: pode valer um contato para saber se está tudo bem.',
      p_familiar_so_admin := true
    );
  end if;
end $$;
revoke all on function public.alertas_silencio_de(uuid) from public, anon, authenticated;

create or replace function public.gerar_alertas_silencio(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_idoso) then
    return;
  end if;
  perform public.alertas_silencio_de(p_idoso);
end $$;

revoke all on function public.gerar_alertas_silencio(uuid) from public, anon;
grant execute on function public.gerar_alertas_silencio(uuid) to authenticated;

-- alertas_exames_de: a regra de gerar_alertas_exames, sem a checagem de quem chama
create or replace function public.alertas_exames_de(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  p pedido_exame;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_texto text;
begin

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
revoke all on function public.alertas_exames_de(uuid) from public, anon, authenticated;

create or replace function public.gerar_alertas_exames(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_idoso) then
    return;
  end if;
  perform public.alertas_exames_de(p_idoso);
end $$;

revoke all on function public.gerar_alertas_exames(uuid) from public, anon;
grant execute on function public.gerar_alertas_exames(uuid) to authenticated;

-- alertas_consultas_de: a regra de gerar_alertas_consultas, sem a checagem de quem chama
create or replace function public.alertas_consultas_de(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  c consulta_agendar;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_texto text;
begin
  for c in select * from consulta_agendar
            where idoso_id = p_idoso and deleted_at is null and status = 'falta_marcar'
              and v_hoje - (falta_desde at time zone 'America/Sao_Paulo')::date >= 7
  loop
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'consulta_falta_marcar',
      p_severidade := 'atencao',
      p_natureza := 'operacional',
      p_titulo := 'Consulta sem marcar há uma semana',
      p_ref_tipo := 'consulta_agendar',
      p_ref_id := c.id,
      p_chave := 'consulta_marcar:' || c.id || ':' || to_char(c.falta_desde, 'YYYYMMDDHH24MISS'),
      p_texto_familiar := c.quem || ' está sem marcar desde '
        || to_char(c.falta_desde at time zone 'America/Sao_Paulo', 'DD/MM') || '.',
      p_familiar_so_admin := true
    );
  end loop;
  for c in select * from consulta_agendar
            where idoso_id = p_idoso and deleted_at is null and status = 'marcada' and dia = v_hoje + 1
  loop
    v_texto := 'Amanhã' || coalesce(' às ' || c.hora, '') || ' tem consulta: ' || c.quem
      || coalesce(' (' || c.local || ')', '') || '. Levar os documentos, a carteirinha do plano e a lista de remédios.';
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'consulta_vespera',
      p_severidade := 'atencao',
      p_natureza := 'operacional',
      p_titulo := 'Amanhã tem consulta',
      p_ref_tipo := 'consulta_agendar',
      p_ref_id := c.id,
      p_chave := 'consulta_vespera:' || c.id || ':' || c.dia,
      p_texto_familiar := v_texto,
      p_texto_cuidador := v_texto,
      p_familiar_so_admin := true
    );
  end loop;
end $$;
revoke all on function public.alertas_consultas_de(uuid) from public, anon, authenticated;

create or replace function public.gerar_alertas_consultas(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not public.is_member(p_idoso) then
    return;
  end if;
  perform public.alertas_consultas_de(p_idoso);
end $$;

revoke all on function public.gerar_alertas_consultas(uuid) from public, anon;
grant execute on function public.gerar_alertas_consultas(uuid) to authenticated;

-- Para todas as pessoas cuidadas. Uma falha numa não impede as outras.
create or replace function public.rodar_alertas_agendados()
returns void language plpgsql security definer set search_path = public as $$
declare
  v_id uuid;
begin
  for v_id in select id from idoso where deleted_at is null loop
    begin
      perform public.alertas_silencio_de(v_id);
      perform public.alertas_exames_de(v_id);
      perform public.alertas_consultas_de(v_id);
    exception when others then
      raise warning 'Avisos agendados falharam para %: %', v_id, sqlerrm;
    end;
  end loop;
end $$;

revoke all on function public.rodar_alertas_agendados() from public, anon, authenticated;

create extension if not exists pg_cron with schema pg_catalog;

select cron.unschedule(jobid) from cron.job where jobname = 'guardiao-avisos';
select cron.schedule('guardiao-avisos', '7 * * * *', 'select public.rodar_alertas_agendados()');

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  fora uuid := gen_random_uuid();
  ido uuid;
  res text := '';
  r text;
  n int;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (fora, 'teste-fora-' || fora || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de avisos agendados') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values (adm, ido, 'familiar', true);
    insert into public.pedido_exame (idoso_id, exames, falta_desde)
      values (ido, array['TSH'], now() - interval '8 days');

    -- quem não é da rede chama a função de sempre: nada acontece
    perform set_config('request.jwt.claims', json_build_object('sub', fora, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fora::text, true);
    set local role authenticated;
    perform public.gerar_alertas_exames(ido);
    set local role postgres;
    select count(*) into n from public.alerta where idoso_id = ido and tipo = 'exame_falta_marcar';
    res := res || 'de_fora=' || n || ';';

    -- o agendador roda sem ninguém logado
    perform set_config('request.jwt.claims', '', true);
    perform set_config('request.jwt.claim.sub', '', true);
    perform public.rodar_alertas_agendados();
    select count(*) into n from public.alerta a join public.alerta_destinatario d on d.alerta_id = a.id
     where a.idoso_id = ido and a.tipo = 'exame_falta_marcar' and d.usuario_id = adm;
    res := res || 'agendado=' || n || ';';

    res := res || 'internas_fechadas=' || (
      not has_function_privilege('authenticated', 'public.alertas_exames_de(uuid)', 'execute')
      and not has_function_privilege('anon', 'public.alertas_silencio_de(uuid)', 'execute')
      and not has_function_privilege('authenticated', 'public.rodar_alertas_agendados()', 'execute')) || ';';
    res := res || 'agendado_no_cron=' || exists (select 1 from cron.job where jobname = 'guardiao-avisos') || ';';

    raise exception 'RESULTADO_TESTE|%|%', res, 'de_fora=0;agendado=1;internas_fechadas=true;agendado_no_cron=true;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste dos avisos agendados FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
