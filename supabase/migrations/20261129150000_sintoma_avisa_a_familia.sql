-- Um sintoma anotado avisa a família: todos os familiares, menos quem anotou. Com força 4 ou
-- 5 o aviso é urgente. A queixa que nasce de "Contar como foi o dia" já tem o próprio aviso
-- (registrar_dia) e não gera um segundo.
--
-- Remover o sintoma tira o aviso que ainda não foi lido.

create or replace function public.trg_alerta_sintoma()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_quem text;
  v_forte boolean := coalesce(new.gravidade, 0) >= 4;
  v_forca text := (array['bem fraco', 'fraco', 'mais ou menos', 'forte', 'muito forte'])[new.gravidade];
begin
  if auth.uid() is null or new.entrada_id is not null then
    return new;
  end if;
  select coalesce(nullif(u.nome, ''), 'Alguém da rede') into v_quem from usuario u where u.id = auth.uid();
  perform public.emitir_alerta(
    p_idoso := new.idoso_id,
    p_tipo := 'sintoma_novo',
    p_severidade := case when v_forte then 'urgente' else 'atencao' end,
    p_natureza := 'clinico',
    p_titulo := case when v_forte then 'Sintoma forte' else 'Sintoma novo' end,
    p_ref_tipo := 'sintoma',
    p_ref_id := new.id,
    p_chave := 'sintoma:' || new.id,
    p_texto_familiar := coalesce(v_quem, 'Alguém da rede') || ' anotou um sintoma: '
      || rtrim(left(new.descricao, 200), '. ') || coalesce(' (força: ' || v_forca || ')', '') || '.',
    p_excluir := auth.uid()
  );
  return new;
end $$;

drop trigger if exists trg_alerta_sintoma on public.sintoma;
create trigger trg_alerta_sintoma
  after insert on public.sintoma
  for each row execute function public.trg_alerta_sintoma();

create or replace function public.trg_sintoma_removido()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.deleted_at is null and new.deleted_at is not null then
    update alerta_destinatario d set lido_em = now()
      from alerta a
     where a.id = d.alerta_id and a.idoso_id = new.idoso_id and d.lido_em is null
       and a.chave = 'sintoma:' || new.id;
  end if;
  return new;
end $$;

drop trigger if exists trg_sintoma_removido on public.sintoma;
create trigger trg_sintoma_removido
  after update on public.sintoma
  for each row execute function public.trg_sintoma_removido();

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  fam uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ido uuid;
  forte uuid;
  fraco uuid;
  do_admin uuid;
  dia uuid;
  res text := '';
  r text;
  v text;
  n int;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (fam, 'teste-fam-' || fam || '@exemplo.invalid'),
      (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de sintoma') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (fam, ido, 'familiar', false), (cui, ido, 'cuidador', false);

    -- quem cuida anota: avisa os dois familiares, e nao quem anotou
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    insert into public.sintoma (idoso_id, autor_id, descricao, gravidade) values (ido, cui, 'tontura.', 4) returning id into forte;
    insert into public.sintoma (idoso_id, autor_id, descricao, gravidade) values (ido, cui, 'coceira', 2) returning id into fraco;
    dia := public.registrar_dia(ido, null, null, null, array['Com dor'], 'joelho');
    set local role postgres;

    select string_agg(case d.usuario_id when adm then 'admin' when fam then 'familiar' else 'outro' end, ','
                      order by case d.usuario_id when adm then 1 when fam then 2 else 3 end)
      into v from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave = 'sintoma:' || forte;
    res := res || 'avisados=' || coalesce(v, 'ninguem') || ';';
    select a.severidade || ' ' || a.natureza || ' ' || a.titulo into v from public.alerta a where a.chave = 'sintoma:' || forte;
    res := res || 'forte=' || v || ';';
    select d.texto like '% anotou um sintoma: tontura (força: forte).' into v
      from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave = 'sintoma:' || forte and d.usuario_id = adm;
    res := res || 'texto=' || v || ';';
    select a.severidade || ' ' || a.titulo into v from public.alerta a where a.chave = 'sintoma:' || fraco;
    res := res || 'fraco=' || v || ';';
    -- a queixa do dia nao gera aviso de sintoma
    select count(*) into n from public.alerta a where a.idoso_id = ido and a.tipo = 'sintoma_novo';
    res := res || 'avisos_de_sintoma=' || n || ';';

    -- o administrador anotando avisa o outro familiar, e nao a si mesmo
    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    insert into public.sintoma (idoso_id, autor_id, descricao) values (ido, adm, 'febre') returning id into do_admin;
    set local role postgres;
    select string_agg(case d.usuario_id when adm then 'admin' when fam then 'familiar' else 'outro' end, ',')
      into v from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave = 'sintoma:' || do_admin;
    res := res || 'do_admin=' || coalesce(v, 'ninguem') || ';';

    -- remover o sintoma tira o aviso nao lido
    set local role authenticated;
    update public.sintoma set deleted_at = now() where id = forte;
    set local role postgres;
    select count(*) into n from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave = 'sintoma:' || forte and d.lido_em is null;
    res := res || 'removido=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'avisados=admin,familiar;forte=urgente clinico Sintoma forte;texto=true;fraco=atencao Sintoma novo;'
      'avisos_de_sintoma=2;do_admin=familiar;removido=0;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do aviso de sintoma FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
