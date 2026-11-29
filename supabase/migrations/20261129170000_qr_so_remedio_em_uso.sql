-- A página pública do QR passa a usar a mesma regra de "remédio em uso" das outras telas:
-- remédio que ainda não começou não aparece (mensal e "a cada N dias" com a próxima dose à
-- frente já contam). O resto da função não muda.

create or replace function public.emergencia_por_token(p_token text)
returns jsonb language sql security definer stable set search_path = public as $$
  select case when et.id is null then null else jsonb_build_object(
    'nome', i.nome,
    'data_nascimento', i.data_nascimento,
    'tipo_sanguineo', i.tipo_sanguineo,
    'alergias', (select coalesce(jsonb_agg(jsonb_build_object(
        'substancia', a.substancia, 'reacao', a.reacao, 'gravidade', a.gravidade)), '[]'::jsonb)
      from alergia a where a.idoso_id = i.id and a.deleted_at is null),
    'condicoes', (select coalesce(jsonb_agg(c.nome), '[]'::jsonb)
      from condicao c where c.idoso_id = i.id and c.ativa and c.deleted_at is null),
    'medicacoes', (select coalesce(jsonb_agg(jsonb_build_object(
        'nome', m.nome, 'dosagem', m.dosagem) order by m.nome), '[]'::jsonb)
      from medicacao m where m.idoso_id = i.id and m.ativo and m.deleted_at is null
        -- a mesma regra de emUso (src/lib/medicacao.ts)
        and ((now() at time zone 'America/Sao_Paulo')::date >= m.inicio or m.frequencia in ('mensal', 'intervalo'))
        and (m.fim is null or m.fim >= (now() at time zone 'America/Sao_Paulo')::date)),
    'contatos', (select coalesce(jsonb_agg(jsonb_build_object(
        'nome', ce.nome, 'telefone', ce.telefone, 'relacao', ce.relacao)), '[]'::jsonb)
      from contato_emergencia ce where ce.idoso_id = i.id and ce.deleted_at is null)
  ) end
  from emergencia_token et
  join idoso i on i.id = et.idoso_id
  where et.token = p_token and et.ativo = true and et.revogado_em is null and i.deleted_at is null;
$$;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  ido uuid;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v text;
  r text;
begin
  begin
    insert into public.idoso (nome) values ('Teste do QR') returning id into ido;
    insert into public.emergencia_token (idoso_id, token) values (ido, 'teste-qr-' || ido);
    insert into public.medicacao (idoso_id, nome, frequencia, inicio, fim, ativo) values
      (ido, 'a em uso', 'diaria', hoje - 5, null, true),
      (ido, 'b termina hoje', 'diaria', hoje - 5, hoje, true),
      (ido, 'c terminado', 'diaria', hoje - 5, hoje - 1, true),
      (ido, 'd comeca amanha', 'diaria', hoje + 1, null, true),
      (ido, 'e mensal a frente', 'mensal', hoje + 10, null, true),
      (ido, 'f suspenso', 'diaria', hoje - 5, null, false);

    -- quem abre o QR nao tem login
    set local role anon;
    select string_agg(x ->> 'nome', ',' order by x ->> 'nome') into v
      from jsonb_array_elements(public.emergencia_por_token('teste-qr-' || ido) -> 'medicacoes') x;
    set local role postgres;

    raise exception 'RESULTADO_TESTE|%|%', v, 'a em uso,b termina hoje,e mensal a frente';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do QR FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
