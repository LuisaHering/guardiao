-- Guardião: a conversa diária da pessoa cuidada.
-- . As conversas que ELA começa só são lidas por ela mesma e pelo administrador: ela pode
--   falar de sentimentos e de quem cuida dela (decisão de 29/11/2026). As conversas
--   começadas pelos outros continuam como antes.
-- . Cada fala do Guardião guarda o assunto e a etapa, para o aplicativo contar o limite
--   de perguntas do dia.
-- . Se ela disser algo que pode ser urgente, a família e quem cuida são avisados, sem
--   copiar o que foi dito.

alter table public.mensagem add column if not exists meta jsonb;

create or replace function public.pode_ler_conversa(p_idoso uuid, p_dono uuid)
returns boolean language sql security definer stable set search_path = public as $$
  select public.is_member(p_idoso)
     and (
       p_dono is not distinct from auth.uid()
       or public.is_admin(p_idoso)
       -- não é uma conversa da própria pessoa cuidada (vale mesmo se o vínculo saiu)
       or not exists (select 1 from vinculo v where v.idoso_id = p_idoso and v.usuario_id = p_dono and v.papel = 'idoso')
     )
$$;

revoke all on function public.pode_ler_conversa(uuid, uuid) from public, anon;
grant execute on function public.pode_ler_conversa(uuid, uuid) to authenticated;

drop policy if exists conversa_sel on public.conversa;
create policy conversa_sel on public.conversa for select
  using (public.pode_ler_conversa(idoso_id, iniciada_por));

drop policy if exists conversa_upd on public.conversa;
create policy conversa_upd on public.conversa for update
  using (public.pode_ler_conversa(idoso_id, iniciada_por))
  with check (public.pode_ler_conversa(idoso_id, iniciada_por));

drop policy if exists msg_sel on public.mensagem;
create policy msg_sel on public.mensagem for select
  using (exists (select 1 from public.conversa c
                  where c.id = conversa_id and public.pode_ler_conversa(c.idoso_id, c.iniciada_por)));

drop policy if exists msg_ins on public.mensagem;
create policy msg_ins on public.mensagem for insert
  with check (
    exists (select 1 from public.conversa c
             where c.id = conversa_id and public.pode_ler_conversa(c.idoso_id, c.iniciada_por))
    and (
      (papel_emissor = 'user' and autor_id = auth.uid())
      or (papel_emissor = 'assistant' and autor_id is null)
    )
  );

-- Aviso de urgência: só a própria pessoa, sobre a conversa dela; no máximo um por hora.
create or replace function public.avisar_urgencia_na_conversa(p_conversa uuid)
returns boolean language plpgsql security definer set search_path = public as $$
declare
  c conversa;
  v_nome text;
  v_chave text;
  v_texto text;
begin
  select * into c from conversa where id = p_conversa;
  if not found or c.iniciada_por is distinct from auth.uid()
     or not exists (select 1 from vinculo v where v.idoso_id = c.idoso_id and v.usuario_id = auth.uid()
                     and v.papel = 'idoso' and v.deleted_at is null) then
    return false;
  end if;

  select coalesce(nullif(btrim(como_chamar), ''), nome) into v_nome from idoso where id = c.idoso_id;
  v_chave := 'urgencia_conversa:' || c.id || ':' || to_char(now() at time zone 'America/Sao_Paulo', 'YYYYMMDDHH24');
  v_texto := 'Agora há pouco, na conversa com o Guardião, ' || v_nome
    || ' falou de algo que pode ser urgente. Veja como está agora.';

  perform public.emitir_alerta(
    p_idoso := c.idoso_id,
    p_tipo := 'urgencia_conversa',
    p_severidade := 'urgente',
    p_natureza := 'operacional',
    p_titulo := 'Pode ser urgente: veja como ' || v_nome || ' está',
    p_ref_tipo := 'conversa',
    p_ref_id := c.id,
    p_chave := v_chave,
    p_texto_familiar := v_texto,
    p_texto_cuidador := v_texto,
    p_excluir := auth.uid()
  );

  -- verdadeiro se há aviso desta hora com alguém para recebê-lo
  return exists (select 1 from alerta a join alerta_destinatario d on d.alerta_id = a.id
                  where a.idoso_id = c.idoso_id and a.chave = v_chave);
end $$;

revoke all on function public.avisar_urgencia_na_conversa(uuid) from public, anon;
grant execute on function public.avisar_urgencia_na_conversa(uuid) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  ele uuid := gen_random_uuid();
  adm uuid := gen_random_uuid();
  fam uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  quem uuid;
  ido uuid;
  dele uuid;
  deoutro uuid;
  res text := '';
  r text;
  v text;
  n int;
  avisou boolean;
begin
  begin
    insert into auth.users (id, email) values
      (ele, 'teste-ele-' || ele || '@exemplo.invalid'), (adm, 'teste-adm-' || adm || '@exemplo.invalid'),
      (fam, 'teste-fam-' || fam || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de conversa') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (ele, ido, 'idoso', false), (adm, ido, 'familiar', true), (fam, ido, 'familiar', false), (cui, ido, 'cuidador', false);
    insert into public.conversa (idoso_id, iniciada_por, tipo, status) values (ido, ele, 'checkin_diario', 'pendente') returning id into dele;
    insert into public.conversa (idoso_id, iniciada_por, tipo, status) values (ido, cui, 'livre', 'pendente') returning id into deoutro;
    insert into public.mensagem (conversa_id, papel_emissor, conteudo, autor_id) values
      (dele, 'user', 'segredo', ele), (deoutro, 'user', 'recado', cui);

    -- quem lê: conversas / mensagens
    foreach quem in array array[ele, adm, fam, cui] loop
      perform set_config('request.jwt.claims', json_build_object('sub', quem, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', quem::text, true);
      set local role authenticated;
      select (select count(*) from public.conversa where idoso_id = ido) || '/'
          || (select count(*) from public.mensagem where conversa_id in (dele, deoutro)) into v;
      set local role postgres;
      res := res || case quem when ele then 'ele=' when adm then 'admin=' when fam then 'familiar=' else 'cuidadora=' end || v || ';';
    end loop;

    -- quem cuida não escreve na conversa dele nem dispara o aviso por ela
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    begin
      set local role authenticated;
      insert into public.mensagem (conversa_id, papel_emissor, conteudo, autor_id) values (dele, 'user', 'x', cui);
      set local role postgres;
      res := res || 'intrusa=escreveu;';
    exception when others then
      set local role postgres;
      res := res || 'intrusa=bloqueada;';
    end;
    set local role authenticated;
    avisou := public.avisar_urgencia_na_conversa(dele);
    set local role postgres;
    res := res || 'aviso_por_outra=' || avisou || ';';

    -- o aviso dele vai para a família e para quem cuida, uma vez por hora, sem a fala
    perform set_config('request.jwt.claims', json_build_object('sub', ele, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ele::text, true);
    set local role authenticated;
    avisou := public.avisar_urgencia_na_conversa(dele);
    perform public.avisar_urgencia_na_conversa(dele);
    set local role postgres;
    select count(distinct a.id) || ' para ' || count(*) into v
      from public.alerta a join public.alerta_destinatario d on d.alerta_id = a.id
     where a.idoso_id = ido and a.tipo = 'urgencia_conversa';
    res := res || 'aviso=' || avisou || ' ' || v || ';';
    select count(*) into n from public.alerta a join public.alerta_destinatario d on d.alerta_id = a.id
     where a.idoso_id = ido and a.tipo = 'urgencia_conversa' and (d.usuario_id = ele or d.texto ilike '%segredo%');
    res := res || 'para_ele_ou_com_a_fala=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'ele=2/2;admin=2/2;familiar=1/1;cuidadora=1/1;intrusa=bloqueada;aviso_por_outra=false;'
      || 'aviso=true 1 para 3;para_ele_ou_com_a_fala=0;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da conversa do idoso FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
