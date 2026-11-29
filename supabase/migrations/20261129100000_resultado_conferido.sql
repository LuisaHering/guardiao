-- Dois defeitos faziam um resultado conferido parecer "para conferir":
--  1. o aviso "Resultado de exame enviado" continuava não lido depois de conferido;
--  2. o resultado enviado sem pedido seguia chamado "Resultado de dd/mm", igual a outro
--     ainda por conferir. Conferido, ele passa a ter o nome do exame.

create or replace function public.trg_nome_do_resultado()
returns trigger language plpgsql security definer set search_path = public as $$
declare
  v_tipo text;
begin
  if new.avulso and new.status = 'concluido' and old.status is distinct from 'concluido'
     and new.exame_arquivo is not null then
    select nullif(btrim(tipo), '') into v_tipo from exame
     where idoso_id = new.idoso_id and arquivo_url = new.exame_arquivo and deleted_at is null
     order by created_at desc limit 1;
    if v_tipo is not null then
      new.exames := array[left(v_tipo, 160)];
    end if;
  end if;
  return new;
end $$;

drop trigger if exists trg_nome_do_resultado on public.pedido_exame;
create trigger trg_nome_do_resultado
  before update on public.pedido_exame
  for each row execute function public.trg_nome_do_resultado();

create or replace function public.trg_aviso_do_resultado()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if old.status = 'resultado_enviado' and new.status <> 'resultado_enviado' then
    update alerta_destinatario d set lido_em = now()
      from alerta a
     where a.id = d.alerta_id and a.idoso_id = new.idoso_id and d.lido_em is null
       and a.chave like 'exame_resultado:' || new.id || ':%';
  end if;
  return new;
end $$;

drop trigger if exists trg_aviso_do_resultado on public.pedido_exame;
create trigger trg_aviso_do_resultado
  after update on public.pedido_exame
  for each row execute function public.trg_aviso_do_resultado();

-- O que já estava assim.
update public.alerta_destinatario d set lido_em = now()
  from public.alerta a
  join public.pedido_exame p on a.chave like 'exame_resultado:' || p.id || ':%'
 where a.id = d.alerta_id and a.idoso_id = p.idoso_id and d.lido_em is null
   and p.status <> 'resultado_enviado';

update public.pedido_exame p
   set exames = array[left(e.tipo, 160)]
  from public.exame e
 where p.avulso and p.status = 'concluido' and e.idoso_id = p.idoso_id and e.arquivo_url = p.exame_arquivo
   and e.deleted_at is null and nullif(btrim(e.tipo), '') is not null and p.exames[1] like 'Resultado de %';

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  ido uuid;
  d1 uuid;
  p1 uuid;
  res text := '';
  r text;
  v text;
  n int;
  valores jsonb := jsonb_build_array(jsonb_build_object('nome', 'Glicose', 'valor', 90, 'unidade', 'mg/dL'));
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (cui, 'teste-cui-' || cui || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste do nome') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (cui, ido, 'cuidador', false);

    perform set_config('request.jwt.claims', json_build_object('sub', cui, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', cui::text, true);
    set local role authenticated;
    insert into public.documento (idoso_id, nome, arquivo_url, autor_id, envio)
      values (ido, 'laudo', ido || '/laudo', cui, 'resultado_exame') returning id into d1;
    p1 := public.registrar_resultado_avulso(d1);
    set local role postgres;
    select count(*) into n from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave like 'exame_resultado:' || p1 || ':%' and d.lido_em is null;
    res := res || 'aviso_antes=' || n || ';';

    set local role authenticated;
    perform public.confirmar_valores(p1,
      jsonb_build_object('tipo', 'Hemograma', 'data', '2026-11-20T12:00:00-03:00', 'arquivo', ido || '/x.pdf'), valores);
    set local role postgres;
    select count(*) into n from public.alerta_destinatario d join public.alerta a on a.id = d.alerta_id
     where a.chave like 'exame_resultado:' || p1 || ':%' and d.lido_em is null;
    select exames[1] into v from public.pedido_exame where id = p1;
    res := res || 'depois=' || n || ' ' || v || ';';

    raise exception 'RESULTADO_TESTE|%|%', res, 'aviso_antes=1;depois=0 Hemograma;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste do resultado conferido FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
