-- Juntar nomes repetidos passa a poder ser desfeito.
--
-- Cada junção anota o que mudou de lugar. Desfazer devolve esses resultados ao nome antigo,
-- inclusive as versões corrigidas depois (a correção troca as linhas, mas mantém o arquivo
-- do laudo). Resultados guardados depois da junção ficam no nome que ficou.
--
-- Junções feitas antes desta mudança não têm anotação e não podem ser desfeitas.
-- De quebra, o banco passa a exigir o mesmo que a tela: só a família junta e desfaz.

create table if not exists public.analito_fusao (
  id uuid primary key default gen_random_uuid(),
  idoso_id uuid not null references public.idoso (id) on delete cascade,
  origem_id uuid not null references public.analito (id),
  destino_id uuid not null references public.analito (id),
  resultado_ids uuid[] not null,
  -- laudos em que só o nome antigo aparecia: uma versão corrigida deles volta junto
  arquivos text[] not null default '{}',
  feito_por uuid references public.usuario (id),
  feito_em timestamptz not null default now(),
  desfeito_em timestamptz,
  desfeito_por uuid references public.usuario (id)
);
create index if not exists analito_fusao_idx on public.analito_fusao (idoso_id) where desfeito_em is null;

alter table public.analito_fusao enable row level security;
revoke all on public.analito_fusao from anon, authenticated;
grant select on public.analito_fusao to authenticated;
drop policy if exists analito_fusao_sel on public.analito_fusao;
create policy analito_fusao_sel on public.analito_fusao for select using (public.is_member(idoso_id));

create or replace function public.fundir_analitos(p_origem uuid, p_destino uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  o analito;
  d analito;
  v_ids uuid[];
  v_arquivos text[];
begin
  if p_origem = p_destino then
    raise exception 'Escolha dois nomes diferentes.';
  end if;
  select * into o from analito where id = p_origem and fundido_em is null for update;
  select * into d from analito where id = p_destino and fundido_em is null for update;
  if o.id is null or d.id is null then
    raise exception 'Um destes nomes já foi juntado. Atualize a página.';
  end if;
  if o.idoso_id <> d.idoso_id then
    raise exception 'Os nomes são de pessoas diferentes.';
  end if;
  if auth.uid() is null or not (public.is_admin(o.idoso_id) or coalesce(public.papel_em(o.idoso_id), '') = 'familiar') then
    raise exception 'Só a família junta nomes.';
  end if;
  if lower(coalesce(o.unidade_canonica, '')) is distinct from lower(coalesce(d.unidade_canonica, '')) then
    raise exception 'Unidades diferentes (% e %): não é seguro juntar.', o.unidade_canonica, d.unidade_canonica;
  end if;

  v_ids := array(select id from exame_resultado where analito_id = p_origem);
  v_arquivos := array(
    select distinct e.arquivo_url
      from exame_resultado r join exame e on e.id = r.exame_id
     where r.analito_id = p_origem and e.arquivo_url is not null
       and not exists (select 1 from exame_resultado r2 join exame e2 on e2.id = r2.exame_id
                        where r2.analito_id = p_destino and e2.arquivo_url = e.arquivo_url));

  update exame_resultado set analito_id = p_destino where analito_id = p_origem;
  update analito set fundido_em = p_destino where id = p_origem;
  insert into analito_fusao (idoso_id, origem_id, destino_id, resultado_ids, arquivos, feito_por)
  values (o.idoso_id, p_origem, p_destino, v_ids, v_arquivos, auth.uid());
end $$;
revoke all on function public.fundir_analitos(uuid, uuid) from public, anon;
grant execute on function public.fundir_analitos(uuid, uuid) to authenticated;

create or replace function public.desfazer_fusao(p_fusao uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  f analito_fusao;
  o analito;
  d analito;
begin
  select * into f from analito_fusao where id = p_fusao for update;
  if f.id is null or auth.uid() is null
     or not (public.is_admin(f.idoso_id) or coalesce(public.papel_em(f.idoso_id), '') = 'familiar') then
    raise exception 'Só a família desfaz uma junção.';
  end if;
  if f.desfeito_em is not null then
    raise exception 'Esta junção já foi desfeita.';
  end if;
  select * into o from analito where id = f.origem_id for update;
  select * into d from analito where id = f.destino_id for update;
  if o.fundido_em is distinct from f.destino_id then
    raise exception 'Este nome mudou depois desta junção. Não dá para desfazer.';
  end if;
  if d.fundido_em is not null then
    raise exception 'Desfaça primeiro a junção mais recente de "%".', d.nome_canonico;
  end if;
  if exists (select 1 from analito where idoso_id = f.idoso_id and fundido_em is null
                and lower(nome_canonico) = lower(o.nome_canonico)) then
    raise exception 'Já existe outro item chamado "%". Não dá para desfazer.', o.nome_canonico;
  end if;

  update analito set fundido_em = null where id = o.id;
  update exame_resultado r set analito_id = f.origem_id
   where r.analito_id = f.destino_id
     and (r.id = any (f.resultado_ids)
          or r.exame_id in (select e.id from exame e where e.idoso_id = f.idoso_id and e.arquivo_url = any (f.arquivos)));
  update analito_fusao set desfeito_em = now(), desfeito_por = auth.uid() where id = f.id;
end $$;
revoke all on function public.desfazer_fusao(uuid) from public, anon;
grant execute on function public.desfazer_fusao(uuid) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ido uuid;
  ex1 uuid;
  ex2 uuid;
  novo uuid;
  a_fica uuid;
  a_some uuid;
  a_outro uuid;
  f1 uuid;
  f2 uuid;
  res text := '';
  r text;
  v text;
  n int;
  quando timestamptz := now();
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de juncao') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false);

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    ex1 := public.confirmar_exame(ido, 'um', null, quando, ido || '/um',
      jsonb_build_array(jsonb_build_object('nome', 'Glicose', 'valor', 90, 'unidade', 'mg/dL')));
    ex2 := public.confirmar_exame(ido, 'dois', null, quando, ido || '/dois',
      jsonb_build_array(jsonb_build_object('nome', 'Glicemia', 'valor', 95, 'unidade', 'mg/dL')));
    select id into a_fica from public.analito where idoso_id = ido and nome_canonico = 'Glicose';
    select id into a_some from public.analito where idoso_id = ido and nome_canonico = 'Glicemia';

    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    begin
      perform public.fundir_analitos(a_some, a_fica);
      res := res || 'cuidadora_junta=permitido;';
    exception when others then res := res || 'cuidadora_junta=bloqueado;';
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    perform public.fundir_analitos(a_some, a_fica);
    select id into f1 from public.analito_fusao where idoso_id = ido;
    select count(*) into n from public.exame_resultado where analito_id = a_fica;
    res := res || 'juntou=' || n || ';';

    -- o exame que mudou de lugar e corrigido: a versao nova tambem volta
    novo := public.corrigir_exame(ex2, jsonb_build_object('data', quando),
      jsonb_build_array(jsonb_build_object('analito_id', a_fica, 'nome', 'Glicose', 'valor', 96, 'unidade', 'mg/dL')), null);

    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    begin
      perform public.desfazer_fusao(f1);
      res := res || 'cuidadora_desfaz=permitido;';
    exception when others then res := res || 'cuidadora_desfaz=bloqueado;';
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    perform public.desfazer_fusao(f1);
    -- so os exames visiveis (a versao anterior a correcao fica escondida)
    select (select string_agg(x.valor::int::text, ',' order by x.valor) from public.exame_resultado x
             join public.exame e on e.id = x.exame_id and e.deleted_at is null where x.analito_id = a_fica)
        || ' / ' || (select string_agg(x.valor::int::text, ',' order by x.valor) from public.exame_resultado x
             join public.exame e on e.id = x.exame_id and e.deleted_at is null where x.analito_id = a_some)
        || ' / ' || (select (fundido_em is null)::text from public.analito where id = a_some)
      into v;
    res := res || 'desfeito=' || v || ';';
    begin
      perform public.desfazer_fusao(f1);
      res := res || 'duas_vezes=permitido;';
    exception when others then res := res || 'duas_vezes=bloqueado;';
    end;

    -- em corrente: primeiro se desfaz a mais recente
    set local role authenticated;
    perform public.confirmar_exame(ido, 'tres', null, quando, ido || '/tres',
      jsonb_build_array(jsonb_build_object('nome', 'Açúcar', 'valor', 99, 'unidade', 'mg/dL')));
    select id into a_outro from public.analito where idoso_id = ido and nome_canonico = 'Açúcar';
    perform public.fundir_analitos(a_some, a_fica);
    perform public.fundir_analitos(a_fica, a_outro);
    set local role postgres;
    select id into f1 from public.analito_fusao where idoso_id = ido and origem_id = a_some and desfeito_em is null;
    select id into f2 from public.analito_fusao where idoso_id = ido and origem_id = a_fica and desfeito_em is null;
    set local role authenticated;
    begin
      perform public.desfazer_fusao(f1);
      res := res || 'fora_de_ordem=permitido;';
    exception when others then res := res || 'fora_de_ordem=bloqueado;';
    end;
    set local role authenticated;
    perform public.desfazer_fusao(f2);
    perform public.desfazer_fusao(f1);
    select count(*) into n from public.analito where idoso_id = ido and fundido_em is null;
    res := res || 'em_ordem=' || n || ';';

    -- se ja existe outro item com o nome antigo, nao desfaz
    perform public.fundir_analitos(a_some, a_fica);
    set local role postgres;
    select id into f1 from public.analito_fusao where idoso_id = ido and origem_id = a_some and desfeito_em is null;
    insert into public.analito (idoso_id, nome_canonico, unidade_canonica) values (ido, 'Glicemia', 'mg/dL');
    set local role authenticated;
    begin
      perform public.desfazer_fusao(f1);
      res := res || 'nome_repetido=permitido;';
    exception when others then res := res || 'nome_repetido=bloqueado;';
    end;

    raise exception 'RESULTADO_TESTE|%|%', res,
      'cuidadora_junta=bloqueado;juntou=2;cuidadora_desfaz=bloqueado;desfeito=90 / 96 / true;duas_vezes=bloqueado;'
      'fora_de_ordem=bloqueado;em_ordem=3;nome_repetido=bloqueado;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste de desfazer a junção FALHOU.
Obtido:   %
Esperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
