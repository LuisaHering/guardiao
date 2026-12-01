-- Guardião: a Visão 360 e as Observações só são gravadas por quem pode lê-las (família e
-- titular). Antes, quem cuida não as lia, mas podia gravar uma com qualquer texto, e a
-- família a leria como se fosse da IA. Ninguém altera uma visão depois de gravada.

drop policy if exists visao_360_ins on public.visao_360;
create policy visao_360_ins on public.visao_360 for insert
  with check (public.pode_ler_clinico(idoso_id));

drop policy if exists visao_360_upd on public.visao_360;
revoke update on public.visao_360 from authenticated;

drop policy if exists insight_ins on public.insight;
create policy insight_ins on public.insight for insert
  with check (public.pode_ler_clinico(idoso_id) and gerado_por = auth.uid());

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  fam uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ele uuid := gen_random_uuid();
  quem uuid;
  ido uuid;
  res text := '';
  r text;
begin
  begin
    insert into auth.users (id, email) values
      (fam, 'v-fam-' || fam || '@exemplo.invalid'), (cui, 'v-cui-' || cui || '@exemplo.invalid'), (ele, 'v-ele-' || ele || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de visão') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (fam, ido, 'familiar', false), (cui, ido, 'cuidador', false), (ele, ido, 'idoso', false);

    foreach quem in array array[fam, cui, ele] loop
      perform set_config('request.jwt.claims', json_build_object('sub', quem, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', quem::text, true);
      res := res || case quem when fam then 'familiar' when cui then 'cuidadora' else 'titular' end || '=';
      begin
        set local role authenticated;
        insert into public.visao_360 (idoso_id, conteudo) values (ido, '{}');
        set local role postgres; res := res || 'visao ';
      exception when others then set local role postgres; res := res || '- '; end;
      begin
        set local role authenticated;
        insert into public.insight (idoso_id, periodo_dias, itens, base, gerado_por) values (ido, 30, '{}', '{}', quem);
        set local role postgres; res := res || 'observacao;';
      exception when others then set local role postgres; res := res || '-;'; end;
    end loop;

    -- ninguém grava observação em nome de outra pessoa, nem altera uma visão
    perform set_config('request.jwt.claims', json_build_object('sub', fam, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fam::text, true);
    begin
      set local role authenticated;
      insert into public.insight (idoso_id, periodo_dias, itens, base, gerado_por) values (ido, 30, '{}', '{}', ele);
      set local role postgres; res := res || 'em_nome_de_outro=sim;';
    exception when others then set local role postgres; res := res || 'em_nome_de_outro=nao;'; end;
    res := res || 'altera_visao=' || has_table_privilege('authenticated', 'public.visao_360', 'UPDATE') || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'familiar=visao observacao;cuidadora=- -;titular=visao observacao;em_nome_de_outro=nao;altera_visao=false;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da visão e das observações FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
