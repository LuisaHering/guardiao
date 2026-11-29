-- Consulta para marcar: às vezes o que falta é marcar um médico.
--
--   falta marcar -> marcada (com ou sem o dia) -> feita
--         ^------- "não consegui" ----'           (ou apagada)
--
--  * Quem anota: qualquer pessoa da rede, à mão ou depois do "Vamos ao médico"
--    ("pediu para voltar, falta marcar").
--  * Com dia, vira uma tarefa na tela Hoje.
--  * Sem marcar há uma semana, o administrador é avisado; na véspera, todos.
--  * Quem anotou e o administrador apagam, em qualquer situação.

create table if not exists public.consulta_agendar (
  id uuid primary key default gen_random_uuid(),
  idoso_id uuid not null references public.idoso (id) on delete cascade,
  quem text not null check (char_length(btrim(quem)) between 1 and 160),
  status text not null default 'falta_marcar' check (status in ('falta_marcar', 'marcada', 'feita', 'cancelada')),
  -- marcada sem dia = "já está marcada"
  dia date,
  hora text check (hora is null or hora ~ '^([01][0-9]|2[0-3]):[0-5][0-9]$'),
  local text check (local is null or char_length(local) <= 120),
  falta_desde timestamptz not null default now(),
  -- a consulta em que o médico pediu a volta
  consulta_origem_id uuid references public.consulta (id) on delete set null,
  tarefa_id uuid references public.tarefa (id) on delete set null,
  criado_por uuid references public.usuario (id),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  editado_por uuid,
  deleted_at timestamptz
);
create index if not exists consulta_agendar_idx on public.consulta_agendar (idoso_id, status);
alter table public.tarefa add column if not exists consulta_agendar_id uuid references public.consulta_agendar (id) on delete set null;

drop trigger if exists trg_touch on public.consulta_agendar;
create trigger trg_touch before update on public.consulta_agendar
  for each row execute function public.touch_updated();

alter table public.consulta_agendar enable row level security;
revoke all on public.consulta_agendar from anon, authenticated;
grant select on public.consulta_agendar to authenticated;
drop policy if exists consulta_agendar_sel on public.consulta_agendar;
create policy consulta_agendar_sel on public.consulta_agendar for select
  using (deleted_at is null and public.is_member(idoso_id));

-- Mudou a situação: a tarefa sem resposta e os lembretes antigos saem.
create or replace function public.trg_consulta_agendar_mudou()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status is distinct from old.status or new.dia is distinct from old.dia then
    update alerta_destinatario d set lido_em = now()
      from alerta a
     where a.id = d.alerta_id and a.idoso_id = new.idoso_id and d.lido_em is null
       and (a.chave like 'consulta_marcar:' || new.id || ':%' or a.chave like 'consulta_vespera:' || new.id || ':%'
            or a.chave = 'consulta_anotada:' || new.id);
  end if;
  if new.status is distinct from old.status and new.status in ('feita', 'cancelada') and new.tarefa_id is not null then
    update tarefa set deleted_at = now()
     where id = new.tarefa_id and deleted_at is null
       and not exists (select 1 from tarefa_registro r where r.tarefa_id = new.tarefa_id and r.deleted_at is null);
  end if;
  return new;
end $$;
drop trigger if exists trg_consulta_agendar_mudou on public.consulta_agendar;
create trigger trg_consulta_agendar_mudou
  after update on public.consulta_agendar
  for each row execute function public.trg_consulta_agendar_mudou();

-- A resposta da tarefa do dia ("Fiz" ou "Não consegui") anda a consulta.
create or replace function public.trg_consulta_pela_tarefa()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  t tarefa;
begin
  select * into t from tarefa where id = new.tarefa_id;
  if t.consulta_agendar_id is null then
    return new;
  end if;
  if new.deleted_at is not null then
    update consulta_agendar set status = 'marcada', dia = t.data
     where id = t.consulta_agendar_id and tarefa_id = t.id and status in ('feita', 'falta_marcar');
  elsif new.status = 'feito' then
    update consulta_agendar set status = 'feita'
     where id = t.consulta_agendar_id and tarefa_id = t.id and status in ('marcada', 'falta_marcar');
  else
    update consulta_agendar set status = 'falta_marcar', dia = null, hora = null, falta_desde = now()
     where id = t.consulta_agendar_id and tarefa_id = t.id and status in ('marcada', 'feita');
  end if;
  return new;
end $$;
drop trigger if exists trg_consulta_pela_tarefa on public.tarefa_registro;
create trigger trg_consulta_pela_tarefa
  after insert or update on public.tarefa_registro
  for each row execute function public.trg_consulta_pela_tarefa();

create or replace function public.consulta_da_rede(p_id uuid)
returns public.consulta_agendar language plpgsql security definer set search_path = public as $$
declare
  c consulta_agendar;
begin
  select * into c from consulta_agendar where id = p_id and deleted_at is null for update;
  if c.id is null or auth.uid() is null or not public.is_member(c.idoso_id) then
    raise exception 'Sem acesso a esta consulta.';
  end if;
  return c;
end $$;
revoke all on function public.consulta_da_rede(uuid) from public, anon, authenticated;

create or replace function public.anotar_consulta(p_idoso uuid, p_quem text, p_origem uuid default null)
returns uuid language plpgsql security definer set search_path = public as $$
declare
  v_uid uuid := auth.uid();
  v_quem_medico text := left(btrim(coalesce(p_quem, '')), 160);
  v_id uuid;
  v_nome text;
begin
  if v_uid is null or not public.is_member(p_idoso) then
    raise exception 'Sem acesso a este cuidado.';
  end if;
  if v_quem_medico = '' then
    raise exception 'Diga qual médico falta marcar.';
  end if;
  if p_origem is not null and not exists (select 1 from consulta where id = p_origem and idoso_id = p_idoso) then
    raise exception 'Consulta não encontrada.';
  end if;
  insert into consulta_agendar (idoso_id, quem, consulta_origem_id, criado_por)
  values (p_idoso, v_quem_medico, p_origem, v_uid)
  returning id into v_id;

  if not public.is_admin(p_idoso) then
    select coalesce(nullif(u.nome, ''), 'Alguém da rede') into v_nome from usuario u where u.id = v_uid;
    perform public.emitir_alerta(
      p_idoso := p_idoso,
      p_tipo := 'consulta_para_marcar',
      p_severidade := 'atencao',
      p_natureza := 'operacional',
      p_titulo := 'Falta marcar: ' || v_quem_medico,
      p_ref_tipo := 'consulta_agendar',
      p_ref_id := v_id,
      p_chave := 'consulta_anotada:' || v_id,
      p_texto_familiar := coalesce(v_nome, 'Alguém da rede') || ' anotou que falta marcar: ' || v_quem_medico || '.',
      p_familiar_so_admin := true,
      p_excluir := v_uid
    );
  end if;
  return v_id;
end $$;
revoke all on function public.anotar_consulta(uuid, text, uuid) from public, anon;
grant execute on function public.anotar_consulta(uuid, text, uuid) to authenticated;

-- No "Vamos ao médico": pediu para voltar e falta marcar (p_falta = true), ou deixou de faltar.
create or replace function public.volta_falta_marcar(p_consulta uuid, p_falta boolean)
returns void language plpgsql security definer set search_path = public as $$
declare
  c consulta;
  v_nome text;
begin
  select * into c from consulta where id = p_consulta and deleted_at is null;
  if c.id is null or auth.uid() is null or not public.is_member(c.idoso_id) then
    raise exception 'Sem acesso a esta consulta.';
  end if;
  if not p_falta then
    update consulta_agendar set status = 'cancelada', deleted_at = now()
     where consulta_origem_id = c.id and status = 'falta_marcar' and deleted_at is null;
    return;
  end if;
  if c.retorno_em is not null then
    perform public.registrar_volta(c.id, null);
  end if;
  if exists (select 1 from consulta_agendar
              where consulta_origem_id = c.id and deleted_at is null and status in ('falta_marcar', 'marcada')) then
    return;
  end if;
  v_nome := nullif(concat_ws(', ', nullif(btrim(c.medico), ''), nullif(btrim(c.especialidade), '')), '');
  perform public.anotar_consulta(c.idoso_id, coalesce('Volta: ' || v_nome, 'Volta ao médico'), c.id);
end $$;
revoke all on function public.volta_falta_marcar(uuid, boolean) from public, anon;
grant execute on function public.volta_falta_marcar(uuid, boolean) to authenticated;

-- "Com quem foi a consulta?" vem depois: a volta ganha o nome do médico.
create or replace function public.trg_nome_da_volta()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_nome text := nullif(concat_ws(', ', nullif(btrim(new.medico), ''), nullif(btrim(new.especialidade), '')), '');
begin
  if v_nome is not null then
    update consulta_agendar set quem = left('Volta: ' || v_nome, 160)
     where consulta_origem_id = new.id and quem = 'Volta ao médico' and deleted_at is null;
  end if;
  return new;
end $$;
drop trigger if exists trg_nome_da_volta on public.consulta;
create trigger trg_nome_da_volta
  after update of medico, especialidade on public.consulta
  for each row execute function public.trg_nome_da_volta();

create or replace function public.marcar_consulta(
  p_id uuid, p_dia date default null, p_hora text default null, p_local text default null
) returns void language plpgsql security definer set search_path = public as $$
declare
  c consulta_agendar;
  v_uid uuid := auth.uid();
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_hora text := nullif(btrim(p_hora), '');
  v_local text := nullif(btrim(p_local), '');
  v_tarefa uuid;
  v_nome text;
begin
  c := public.consulta_da_rede(p_id);
  if c.status not in ('falta_marcar', 'marcada') then
    raise exception 'Esta consulta não está mais para marcar.';
  end if;
  if p_dia is null and c.dia is not null then
    raise exception 'Esta consulta já tem dia marcado.';
  end if;
  if p_dia is not null and (p_dia < v_hoje or p_dia > v_hoje + 730) then
    raise exception 'A consulta precisa ser de hoje em diante (até 2 anos).';
  end if;

  if c.tarefa_id is not null then
    update tarefa set deleted_at = now()
     where id = c.tarefa_id and deleted_at is null
       and not exists (select 1 from tarefa_registro r where r.tarefa_id = c.tarefa_id and r.deleted_at is null);
  end if;
  if p_dia is not null then
    insert into tarefa (idoso_id, titulo, instrucao, frequencia, data, criado_por, consulta_agendar_id)
    values (
      c.idoso_id, left('Consulta: ' || c.quem, 120),
      left(coalesce(v_hora || '. ', '') || coalesce(coalesce(v_local, c.local) || '. ', '')
        || 'Levar os documentos, a carteirinha do plano e a lista de remédios.', 300),
      'uma_vez', p_dia, v_uid, c.id)
    returning id into v_tarefa;
  end if;

  update consulta_agendar
     set status = 'marcada', dia = p_dia, hora = case when p_dia is null then null else v_hora end,
         local = coalesce(v_local, local), tarefa_id = v_tarefa
   where id = c.id;

  if not public.is_admin(c.idoso_id) then
    select coalesce(nullif(u.nome, ''), 'Alguém da rede') into v_nome from usuario u where u.id = v_uid;
    perform public.emitir_alerta(
      p_idoso := c.idoso_id,
      p_tipo := 'consulta_marcada',
      p_severidade := case when p_dia is null then 'atencao' else 'info' end,
      p_natureza := 'operacional',
      p_titulo := case when p_dia is null then 'Consulta marcada, sem o dia'
                       else 'Consulta marcada para ' || to_char(p_dia, 'DD/MM') end,
      p_ref_tipo := 'consulta_agendar',
      p_ref_id := c.id,
      p_chave := 'consulta_marcada:' || c.id || ':' || to_char(clock_timestamp(), 'YYYYMMDDHH24MISSUS'),
      p_texto_familiar := coalesce(v_nome, 'Alguém da rede')
        || case when p_dia is null then ' disse que já está marcada, sem informar o dia: ' || c.quem || '.'
                else ' marcou ' || c.quem || ' para ' || to_char(p_dia, 'DD/MM/YYYY') || coalesce(' às ' || v_hora, '') || '.' end,
      p_familiar_so_admin := true,
      p_excluir := v_uid
    );
  end if;
end $$;
revoke all on function public.marcar_consulta(uuid, date, text, text) from public, anon;
grant execute on function public.marcar_consulta(uuid, date, text, text) to authenticated;

create or replace function public.consulta_feita(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  c consulta_agendar;
begin
  c := public.consulta_da_rede(p_id);
  if c.status not in ('falta_marcar', 'marcada') then
    raise exception 'Esta consulta já foi encerrada.';
  end if;
  update consulta_agendar set status = 'feita' where id = c.id;
end $$;
revoke all on function public.consulta_feita(uuid) from public, anon;
grant execute on function public.consulta_feita(uuid) to authenticated;

create or replace function public.apagar_consulta_agendar(p_id uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  c consulta_agendar;
begin
  c := public.consulta_da_rede(p_id);
  if c.criado_por is distinct from auth.uid() and not public.is_admin(c.idoso_id) then
    raise exception 'Só quem anotou ou o administrador apaga.';
  end if;
  update consulta_agendar set status = 'cancelada', deleted_at = now() where id = c.id;
  update alerta_destinatario d set lido_em = now()
    from alerta a
   where a.id = d.alerta_id and a.idoso_id = c.idoso_id and d.lido_em is null
     and a.referencia_tipo = 'consulta_agendar' and a.referencia_id = c.id;
  -- Se havia dia marcado, quem cuida precisa saber que saiu da lista.
  if c.dia is not null and c.status = 'marcada' then
    perform public.emitir_alerta(
      p_idoso := c.idoso_id,
      p_tipo := 'consulta_apagada',
      p_severidade := 'atencao',
      p_natureza := 'operacional',
      p_titulo := 'Consulta tirada da lista',
      p_ref_tipo := 'consulta_agendar',
      p_ref_id := c.id,
      p_chave := 'consulta_apagada:' || c.id,
      p_texto_cuidador := 'A consulta de ' || to_char(c.dia, 'DD/MM') || ' (' || c.quem || ') foi tirada da lista.',
      p_excluir := auth.uid()
    );
  end if;
end $$;
revoke all on function public.apagar_consulta_agendar(uuid) from public, anon;
grant execute on function public.apagar_consulta_agendar(uuid) to authenticated;

-- Lembretes, gerados quando alguém abre o aplicativo (como os de exame).
create or replace function public.gerar_alertas_consultas(p_idoso uuid)
returns void language plpgsql security definer set search_path = public as $$
declare
  c consulta_agendar;
  v_hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  v_texto text;
begin
  if not public.is_member(p_idoso) then
    return;
  end if;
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
revoke all on function public.gerar_alertas_consultas(uuid) from public, anon;
grant execute on function public.gerar_alertas_consultas(uuid) to authenticated;

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  fora uuid := gen_random_uuid();
  ido uuid;
  cons uuid;
  c1 uuid;
  c2 uuid;
  tar uuid;
  hoje date := (now() at time zone 'America/Sao_Paulo')::date;
  res text := '';
  r text;
  v text;
  n int;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid'),
      (fora, 'teste-fora-' || fora || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste de consulta') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false);

    perform set_config('request.jwt.claims', json_build_object('sub', fora, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fora::text, true);
    set local role authenticated;
    begin
      perform public.anotar_consulta(ido, 'Cardiologista');
      res := res || 'de_fora=permitido;';
    exception when others then res := res || 'de_fora=bloqueado;';
    end;

    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    begin
      perform public.anotar_consulta(ido, '   ');
      res := res || 'sem_nome=permitido;';
    exception when others then res := res || 'sem_nome=bloqueado;';
    end;
    set local role authenticated;
    c1 := public.anotar_consulta(ido, 'Cardiologista');
    set local role postgres;
    select count(*) into n from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave = 'consulta_anotada:' || c1 and d.usuario_id = adm and d.lido_em is null;
    res := res || 'admin_avisado=' || n || ';';

    -- sem dia, depois com dia: vira tarefa; "fiz" encerra
    set local role authenticated;
    perform public.marcar_consulta(c1, null);
    select status || ' ' || (dia is null) into v from public.consulta_agendar where id = c1;
    res := res || 'sem_dia=' || v || ';';
    begin
      perform public.marcar_consulta(c1, hoje - 1);
      res := res || 'dia_passado=permitido;';
    exception when others then res := res || 'dia_passado=bloqueado;';
    end;
    set local role authenticated;
    perform public.marcar_consulta(c1, hoje, '09:00', 'Clínica');
    select tarefa_id into tar from public.consulta_agendar where id = c1;
    select titulo into v from public.tarefa where id = tar and deleted_at is null;
    res := res || 'tarefa=' || coalesce(v, 'nenhuma') || ';';
    insert into public.tarefa_registro (tarefa_id, data, status, registrado_por) values (tar, hoje, 'nao_consegui', cui);
    select status || ' ' || (dia is null) into v from public.consulta_agendar where id = c1;
    res := res || 'nao_consegui=' || v || ';';
    update public.tarefa_registro set status = 'feito' where tarefa_id = tar;
    select status into v from public.consulta_agendar where id = c1;
    res := res || 'fiz=' || v || ';';

    -- volta do "Vamos ao medico": cria uma so, ganha o nome depois, e sai se deixar de faltar
    insert into public.consulta (idoso_id, autor_id, data, status_processamento) values (ido, cui, now(), 'pendente')
      returning id into cons;
    perform public.volta_falta_marcar(cons, true);
    perform public.volta_falta_marcar(cons, true);
    update public.consulta set medico = 'Dra. Ana' where id = cons;
    select count(*) || ' ' || max(quem) into v from public.consulta_agendar where consulta_origem_id = cons;
    res := res || 'volta=' || v || ';';
    perform public.volta_falta_marcar(cons, false);
    select count(*) into n from public.consulta_agendar where consulta_origem_id = cons;
    res := res || 'volta_desfeita=' || n || ';';

    -- uma semana sem marcar avisa o admin uma vez so
    c2 := public.anotar_consulta(ido, 'Dentista');
    set local role postgres;
    update public.consulta_agendar set falta_desde = now() - interval '8 days' where id = c2;
    set local role authenticated;
    perform public.gerar_alertas_consultas(ido);
    perform public.gerar_alertas_consultas(ido);
    set local role postgres;
    select count(*) into n from public.alerta where idoso_id = ido and tipo = 'consulta_falta_marcar';
    res := res || 'lembrete=' || n || ';';

    -- apagar: quem anotou pode; some da lista e os avisos saem dos nao lidos
    set local role authenticated;
    perform public.apagar_consulta_agendar(c2);
    select count(*) into n from public.consulta_agendar where id = c2;
    set local role postgres;
    select count(*)::text into v from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.referencia_id = c2 and d.lido_em is null;
    res := res || 'apagada=' || n || ' ' || v || ';';

    raise exception 'RESULTADO_TESTE|%|%', res,
      'de_fora=bloqueado;sem_nome=bloqueado;admin_avisado=1;sem_dia=marcada true;dia_passado=bloqueado;'
      'tarefa=Consulta: Cardiologista;nao_consegui=falta_marcar true;fiz=feita;volta=1 Volta: Dra. Ana;'
      'volta_desfeita=0;lembrete=1;apagada=0 0;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da consulta para marcar FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
