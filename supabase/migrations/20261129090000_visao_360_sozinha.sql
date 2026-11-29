-- A visão 360 pode se atualizar sozinha, uma vez por dia: na primeira vez que alguém da
-- família abre o aplicativo, e só se houver registro novo desde a última.
--
-- Vem DESLIGADA: ligada, os registros vão para a IA sem ninguém tocar em nada. Só o
-- administrador liga (a política de escrita da tabela idoso já é só dele).

alter table public.idoso
  add column if not exists visao_auto boolean not null default false,
  -- último dia em que a atualização automática foi tentada (dando certo ou não)
  add column if not exists visao_auto_dia date;

-- "Sou eu que atualizo hoje?" A resposta sim acontece no máximo uma vez por dia, para
-- dois aparelhos não gastarem duas leituras e uma falha não virar várias tentativas.
create or replace function public.reservar_visao_automatica(p_idoso uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_auto boolean;
  v_dia date;
  v_ultima timestamptz;
  v_desde timestamptz;
begin
  if auth.uid() is null or not public.is_member(p_idoso) or public.papel_em(p_idoso) <> 'familiar' then
    return false;
  end if;
  select visao_auto, visao_auto_dia into v_auto, v_dia from idoso where id = p_idoso for update;
  if not coalesce(v_auto, false) or v_dia = v_hoje then
    return false;
  end if;
  select max(gerado_em) into v_ultima from visao_360 where idoso_id = p_idoso;
  if (v_ultima at time zone 'America/Sao_Paulo')::date = v_hoje then
    return false;
  end if;
  v_desde := coalesce(v_ultima, '-infinity'::timestamptz);

  if not (
    exists (select 1 from entrada_diario where idoso_id = p_idoso and deleted_at is null and created_at > v_desde
              and (alimentacao is not null or sono is not null or ocorrencias is not null))
    or exists (select 1 from humor where idoso_id = p_idoso and deleted_at is null and created_at > v_desde)
    or exists (select 1 from sintoma where idoso_id = p_idoso and deleted_at is null and created_at > v_desde)
    or exists (select 1 from registro_medicacao r join medicacao m on m.id = r.medicacao_id
                where m.idoso_id = p_idoso and r.deleted_at is null and r.registrado_em > v_desde)
    or exists (select 1 from consulta where idoso_id = p_idoso and deleted_at is null and created_at > v_desde)
    or exists (select 1 from exame where idoso_id = p_idoso and deleted_at is null and created_at > v_desde)
  ) then
    return false;
  end if;

  update idoso set visao_auto_dia = v_hoje where id = p_idoso;
  return true;
end $$;
revoke all on function public.reservar_visao_automatica(uuid) from public, anon;
grant execute on function public.reservar_visao_automatica(uuid) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ido uuid;
  res text := '';
  r text;
  v boolean;
  n int;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste da visao') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false);

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    insert into public.sintoma (idoso_id, autor_id, descricao) values (ido, adm, 'teste');
    res := res || 'desligada=' || public.reservar_visao_automatica(ido) || ';';
    update public.idoso set visao_auto = true where id = ido;

    -- quem cuida nao dispara, nem liga
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    res := res || 'cuidadora=' || public.reservar_visao_automatica(ido) || ';';
    update public.idoso set visao_auto = false where id = ido;
    set local role postgres;
    select visao_auto into v from public.idoso where id = ido;
    res := res || 'cuidadora_desliga=' || (not v) || ';';

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    res := res || 'primeira=' || public.reservar_visao_automatica(ido) || ';';
    res := res || 'segunda=' || public.reservar_visao_automatica(ido) || ';';

    -- no dia seguinte, sem registro novo desde a ultima visao: nao atualiza
    set local role postgres;
    update public.idoso set visao_auto_dia = null where id = ido;
    insert into public.visao_360 (idoso_id, conteudo, gerado_em) values (ido, '{}', now() + interval '1 second' - interval '1 day');
    update public.sintoma set created_at = now() - interval '3 days' where idoso_id = ido;
    set local role authenticated;
    res := res || 'sem_novidade=' || public.reservar_visao_automatica(ido) || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'desligada=false;cuidadora=false;cuidadora_desliga=false;primeira=true;segunda=false;sem_novidade=false;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da visão automática FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
