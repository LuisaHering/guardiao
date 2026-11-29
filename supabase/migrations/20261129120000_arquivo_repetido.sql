-- Avisar quando o mesmo arquivo já tiver sido enviado.
--
-- Cada envio guarda a "impressão" do arquivo (um resumo do conteúdo original, de onde não
-- dá para reconstruir o arquivo). Os envios de antes desta mudança não têm impressão: para
-- eles vale o mesmo tamanho e o mesmo tipo, e a tela diz "parece".
-- O aviso não proíbe: quem envia decide.

alter table public.documento add column if not exists impressao text
  check (impressao is null or impressao ~ '^[0-9a-f]{64}$');

create or replace function public.envio_repetido(p_idoso uuid, p_impressao text, p_tamanho bigint, p_tipo text)
returns jsonb language sql security definer stable set search_path = public as $$
  select jsonb_build_object(
           'quando', d.created_at,
           'envio', d.envio,
           'quem', coalesce(nullif(u.nome, ''), 'alguém da rede'),
           'certeza', d.impressao is not null)
    from documento d
    left join usuario u on u.id = d.autor_id
   where public.is_member(p_idoso) and d.idoso_id = p_idoso and d.deleted_at is null and d.envio is not null
     and (d.impressao = p_impressao or (d.impressao is null and d.tamanho = p_tamanho and d.tipo = p_tipo))
   order by (d.impressao is not null) desc, d.created_at desc
   limit 1;
$$;
revoke all on function public.envio_repetido(uuid, text, bigint, text) from public, anon;
grant execute on function public.envio_repetido(uuid, text, bigint, text) to authenticated;

-- O menu passou a ter um item só, "Exames": os textos de aviso acompanham. Reescrevo as
-- funções a partir da definição atual, trocando apenas esses nomes.
do $$
declare
  f record;
begin
  for f in
    select oid from pg_proc
     where pronamespace = 'public'::regnamespace
       and (prosrc like '%Pedidos e resultados%' or prosrc like '%Pedidos de exame%')
  loop
    execute replace(replace(pg_get_functiondef(f.oid), 'Pedidos e resultados', 'Exames'), 'Pedidos de exame', 'Exames');
  end loop;
end $$;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  fora uuid := gen_random_uuid();
  ido uuid;
  doc uuid;
  marca text := repeat('a', 64);
  res text := '';
  r text;
  v text;
  n int;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid'),
      (fora, 'teste-fora-' || fora || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de repetido') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false);

    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    res := res || 'antes=' || (public.envio_repetido(ido, marca, 100, 'image/png') is null) || ';';
    insert into public.documento (idoso_id, nome, arquivo_url, autor_id, envio, tipo, tamanho, impressao)
      values (ido, 'resultado', ido || '/a', cui, 'resultado_exame', 'image/png', 100, marca) returning id into doc;
    res := res || 'mesmo=' || (public.envio_repetido(ido, marca, 999, 'application/pdf') ->> 'certeza') || ';';
    res := res || 'outro_arquivo=' || (public.envio_repetido(ido, repeat('b', 64), 100, 'image/png') is null) || ';';
    -- envio antigo, sem impressao: tamanho e tipo iguais, sem certeza
    set local role postgres;
    update public.documento set impressao = null where id = doc;
    set local role authenticated;
    res := res || 'antigo=' || coalesce(public.envio_repetido(ido, marca, 100, 'image/png') ->> 'certeza', 'nada') || ';';
    res := res || 'antigo_outro_tamanho=' || (public.envio_repetido(ido, marca, 101, 'image/png') is null) || ';';
    perform set_config('request.jwt.claims', json_build_object('sub', fora, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fora::text, true);
    set local role authenticated;
    res := res || 'de_fora=' || (public.envio_repetido(ido, marca, 100, 'image/png') is null) || ';';
    -- apagado deixa de contar
    set local role postgres;
    update public.documento set deleted_at = now() where id = doc;
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    res := res || 'apagado=' || (public.envio_repetido(ido, marca, 100, 'image/png') is null) || ';';
    set local role postgres;
    select count(*) into n from pg_proc where pronamespace = 'public'::regnamespace
      and (prosrc like '%Pedidos e resultados%' or prosrc like '%Pedidos de exame%');
    res := res || 'textos_antigos=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'antes=true;mesmo=true;outro_arquivo=true;antigo=false;antigo_outro_tamanho=true;de_fora=true;apagado=true;textos_antigos=0;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do arquivo repetido FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
