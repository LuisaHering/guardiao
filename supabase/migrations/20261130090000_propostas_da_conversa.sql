-- Guardião: as propostas de registro da conversa da pessoa cuidada são montadas sozinhas,
-- ao fim da conversa, e esperam o aceite do administrador. Nada vira registro sem aceite.
-- . Só o administrador vê e decide. A pessoa cuidada não vê a lista.
-- . Uma lista pendente por conversa: uma nova leitura acrescenta o que é novo e não apaga
--   o que já esperava (a IA pode deixar de citar algo numa segunda leitura).
-- . O que já foi decidido não volta.
-- . O aviso vai só para o administrador, sem o que foi dito, e fecha quando ele decide.

create table public.proposta_conversa (
  id uuid primary key default gen_random_uuid(),
  idoso_id uuid not null references public.idoso (id) on delete cascade,
  conversa_id uuid not null references public.conversa (id) on delete cascade,
  propostas jsonb not null default '[]',
  -- até que fala da pessoa a conversa já foi lida
  ate_mensagem timestamptz not null,
  status text not null default 'pendente' check (status in ('pendente', 'revisada')),
  gerado_em timestamptz not null default now(),
  revisado_em timestamptz,
  revisado_por uuid references public.usuario (id)
);

create unique index proposta_conversa_uma_pendente on public.proposta_conversa (conversa_id) where status = 'pendente';
create index proposta_conversa_idoso on public.proposta_conversa (idoso_id, status);

alter table public.proposta_conversa enable row level security;
create policy propconv_sel on public.proposta_conversa for select using (public.is_admin(idoso_id));
create policy propconv_upd on public.proposta_conversa for update
  using (public.is_admin(idoso_id)) with check (public.is_admin(idoso_id));
revoke all on public.proposta_conversa from anon;
revoke insert, delete on public.proposta_conversa from authenticated;
grant select, update on public.proposta_conversa to authenticated;

create or replace function public.trg_proposta_decidida()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'revisada' and old.status = 'pendente' then
    new.revisado_em := now();
    new.revisado_por := auth.uid();
    perform public.marcar_avisos_lidos(new.idoso_id, array(
      select a.chave from alerta a
       where a.idoso_id = new.idoso_id and a.referencia_tipo = 'proposta_conversa' and a.referencia_id = new.id));
  end if;
  return new;
end $$;

create trigger trg_proposta_decidida before update on public.proposta_conversa
  for each row execute function public.trg_proposta_decidida();

-- Guarda o que a leitura da conversa propôs. Devolve quantas propostas esperam decisão.
create or replace function public.guardar_propostas(p_conversa uuid, p_propostas jsonb, p_ate timestamptz)
returns int language plpgsql security definer set search_path = public as $$
declare
  c conversa;
  v_decidido timestamptz;
  v_velhas jsonb;
  v_todas jsonb;
  v_id uuid;
  v_nome text;
  n int;
begin
  select * into c from conversa where id = p_conversa;
  if c.id is null or auth.uid() is null
     or not exists (select 1 from vinculo v where v.idoso_id = c.idoso_id and v.usuario_id = c.iniciada_por and v.papel = 'idoso')
     or not (c.iniciada_por = auth.uid() or public.is_admin(c.idoso_id)) then
    raise exception 'Sem permissão para esta conversa.';
  end if;
  if jsonb_typeof(p_propostas) is distinct from 'array' or jsonb_array_length(p_propostas) > 100 or p_ate is null then
    raise exception 'Propostas inválidas.';
  end if;
  -- uma gravação por vez em cada conversa
  perform pg_advisory_xact_lock(hashtext('propostas:' || p_conversa::text));

  select max(ate_mensagem) into v_decidido from proposta_conversa where conversa_id = p_conversa and status = 'revisada';
  if v_decidido is not null and p_ate <= v_decidido then
    return 0;
  end if;
  select propostas into v_velhas from proposta_conversa where conversa_id = p_conversa and status = 'pendente';
  v_velhas := coalesce(v_velhas, '[]'::jsonb);

  with novas as (
    select x.e, x.ordem
      from jsonb_array_elements(p_propostas) with ordinality as x(e, ordem)
     where coalesce((x.e ->> 'jaRegistrado')::boolean, false) = false
       and (v_decidido is null or (x.e ->> 'quando')::timestamptz > v_decidido)
       and not exists (select 1 from jsonb_array_elements(v_velhas) as o(v)
                        where o.v ->> 'mensagemId' = x.e ->> 'mensagemId' and o.v -> 'dados' ->> 'tipo' = x.e -> 'dados' ->> 'tipo')
  ), todas as (
    select o.v as e, 0 as grupo, o.ordem from jsonb_array_elements(v_velhas) with ordinality as o(v, ordem)
    union all
    select novas.e, 1, novas.ordem from novas
  )
  select coalesce(jsonb_agg(jsonb_set(t.e, '{id}', to_jsonb('p' || t.posicao)) order by t.posicao), '[]'::jsonb)
    into v_todas
    from (select todas.e, row_number() over (order by todas.grupo, todas.ordem) as posicao from todas) t;
  n := jsonb_array_length(v_todas);

  update proposta_conversa
     set propostas = v_todas, ate_mensagem = greatest(ate_mensagem, p_ate), gerado_em = now()
   where conversa_id = p_conversa and status = 'pendente'
  returning id into v_id;
  if v_id is null then
    -- sem nada a decidir, fica só a marca de até onde a conversa foi lida
    insert into proposta_conversa (idoso_id, conversa_id, propostas, ate_mensagem, status)
    values (c.idoso_id, p_conversa, v_todas, p_ate, case when n = 0 then 'revisada' else 'pendente' end)
    returning id into v_id;
  end if;

  if n > jsonb_array_length(v_velhas) then
    perform public.marcar_avisos_lidos(c.idoso_id, array(
      select a.chave from alerta a
       where a.idoso_id = c.idoso_id and a.referencia_tipo = 'proposta_conversa' and a.referencia_id = v_id));
    select coalesce(nullif(btrim(como_chamar), ''), nome) into v_nome from idoso where id = c.idoso_id;
    perform public.emitir_alerta(
      p_idoso := c.idoso_id,
      p_tipo := 'propostas_conversa',
      p_severidade := case when v_todas @> '[{"dados":{"tipo":"sintoma"}}]' then 'atencao' else 'info' end,
      p_natureza := 'operacional',
      p_titulo := 'Conversa com o Guardião: há registros para revisar',
      p_ref_tipo := 'proposta_conversa',
      p_ref_id := v_id,
      p_chave := 'propostas:' || v_id || ':' || n,
      p_texto_familiar := v_nome || ' conversou com o Guardião. '
        || case when n = 1 then 'Há 1 registro esperando o seu aceite.' else 'Há ' || n || ' registros esperando o seu aceite.' end,
      p_familiar_so_admin := true
    );
  end if;
  return n;
end $$;

revoke all on function public.guardar_propostas(uuid, jsonb, timestamptz) from public, anon;
grant execute on function public.guardar_propostas(uuid, jsonb, timestamptz) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  ele uuid := gen_random_uuid();
  adm uuid := gen_random_uuid();
  fam uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  quem uuid;
  ido uuid;
  conv uuid;
  m1 jsonb;
  m2 jsonb;
  m3 jsonb;
  m4 jsonb;
  ja jsonb;
  res text := '';
  r text;
  v text;
  n int;
begin
  begin
    insert into auth.users (id, email) values
      (ele, 'teste-ele-' || ele || '@exemplo.invalid'), (adm, 'teste-adm-' || adm || '@exemplo.invalid'),
      (fam, 'teste-fam-' || fam || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de propostas') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (ele, ido, 'idoso', false), (adm, ido, 'familiar', true), (fam, ido, 'familiar', false), (cui, ido, 'cuidador', false);
    insert into public.conversa (idoso_id, iniciada_por, tipo, status) values (ido, ele, 'checkin_diario', 'pendente') returning id into conv;

    m1 := '{"id":"p0","mensagemId":"a","quando":"2026-11-30T10:00:00Z","jaRegistrado":false,"dados":{"tipo":"sintoma"}}';
    m2 := '{"id":"p1","mensagemId":"b","quando":"2026-11-30T10:01:00Z","jaRegistrado":false,"dados":{"tipo":"memoria"}}';
    ja := '{"id":"p2","mensagemId":"c","quando":"2026-11-30T10:02:00Z","jaRegistrado":true,"dados":{"tipo":"humor"}}';
    m3 := '{"id":"p0","mensagemId":"d","quando":"2026-11-30T10:05:00Z","jaRegistrado":false,"dados":{"tipo":"preferencia"}}';
    m4 := '{"id":"p0","mensagemId":"e","quando":"2026-11-30T11:00:00Z","jaRegistrado":false,"dados":{"tipo":"diario"}}';

    -- quem cuida não grava
    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    begin
      set local role authenticated;
      perform public.guardar_propostas(conv, jsonb_build_array(m1), '2026-11-30T10:00:00Z');
      set local role postgres;
      res := res || 'cuidadora_grava=sim;';
    exception when others then
      set local role postgres;
      res := res || 'cuidadora_grava=nao;';
    end;

    -- a leitura ao fim da conversa dele: o que já está registrado não entra
    perform set_config('request.jwt.claims', json_build_object('sub', ele, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ele::text, true);
    set local role authenticated;
    n := public.guardar_propostas(conv, jsonb_build_array(m1, m2, ja), '2026-11-30T10:02:00Z');
    set local role postgres;
    res := res || 'pendentes=' || n || ';';

    -- uma segunda leitura sem a primeira proposta não a apaga, e soma a nova
    set local role authenticated;
    n := public.guardar_propostas(conv, jsonb_build_array(m2, m3), '2026-11-30T10:05:00Z');
    set local role postgres;
    select string_agg(e ->> 'mensagemId' || ':' || (e ->> 'id'), ',') into v
      from public.proposta_conversa p, jsonb_array_elements(p.propostas) e where p.conversa_id = conv and p.status = 'pendente';
    res := res || 'depois=' || n || ' ' || v || ';';

    -- quem vê a lista
    foreach quem in array array[ele, adm, fam, cui] loop
      perform set_config('request.jwt.claims', json_build_object('sub', quem, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', quem::text, true);
      set local role authenticated;
      select count(*) into n from public.proposta_conversa where idoso_id = ido;
      set local role postgres;
      res := res || case quem when ele then 'ele_ve=' when adm then 'admin_ve=' when fam then 'familiar_ve=' else 'cuidadora_ve=' end || n || ';';
    end loop;

    select count(*) into n from public.alerta a join public.alerta_destinatario d on d.alerta_id = a.id
     where a.idoso_id = ido and a.tipo = 'propostas_conversa' and d.lido_em is null;
    res := res || 'avisos_abertos=' || n || ';';
    select count(*) into n from public.alerta a join public.alerta_destinatario d on d.alerta_id = a.id
     where a.idoso_id = ido and a.tipo = 'propostas_conversa' and d.usuario_id <> adm;
    res := res || 'aviso_a_outros=' || n || ';';

    -- o administrador decide: o aviso fecha e o que foi decidido não volta
    perform set_config('request.jwt.claims', json_build_object('sub', adm, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', adm::text, true);
    set local role authenticated;
    update public.proposta_conversa set status = 'revisada' where conversa_id = conv and status = 'pendente';
    set local role postgres;
    select count(*) into n from public.alerta a join public.alerta_destinatario d on d.alerta_id = a.id
     where a.idoso_id = ido and a.tipo = 'propostas_conversa' and d.lido_em is null;
    res := res || 'avisos_depois=' || n || ';';

    perform set_config('request.jwt.claims', json_build_object('sub', ele, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', ele::text, true);
    set local role authenticated;
    n := public.guardar_propostas(conv, jsonb_build_array(m1, m2, m3, m4), '2026-11-30T11:00:00Z');
    set local role postgres;
    res := res || 'so_o_novo=' || n || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'cuidadora_grava=nao;pendentes=2;depois=3 a:p1,b:p2,d:p3;ele_ve=0;admin_ve=1;familiar_ve=0;cuidadora_ve=0;'
      || 'avisos_abertos=1;aviso_a_outros=0;avisos_depois=0;so_o_novo=1;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste das propostas da conversa FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
