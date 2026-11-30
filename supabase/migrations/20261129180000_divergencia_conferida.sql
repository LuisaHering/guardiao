-- "Já conferi", na Visão 360: quem da família conferiu uma divergência, quando e, se quiser,
-- o que aconteceu. Os registros que divergiam não mudam. A anotação é clínica: quem cuida não
-- lê. Voltar para conferir esconde a linha (deleted_at); nada é apagado.

create table if not exists public.divergencia_conferida (
  id uuid primary key default gen_random_uuid(),
  idoso_id uuid not null references public.idoso (id) on delete cascade,
  -- os registros que divergiam: com os mesmos, a divergência não volta
  registros text[] not null check (cardinality(registros) between 2 and 20),
  tema text not null check (length(tema) <= 300),
  nota text check (length(nota) <= 500),
  conferido_por uuid not null default auth.uid() references public.usuario (id),
  conferido_em timestamptz not null default now(),
  deleted_at timestamptz
);
create index if not exists divergencia_conferida_idoso on public.divergencia_conferida (idoso_id) where deleted_at is null;

alter table public.divergencia_conferida enable row level security;
grant select, insert, update on public.divergencia_conferida to authenticated;

drop policy if exists divconf_sel on public.divergencia_conferida;
create policy divconf_sel on public.divergencia_conferida for select
  using (public.pode_ler_clinico(idoso_id));

drop policy if exists divconf_ins on public.divergencia_conferida;
create policy divconf_ins on public.divergencia_conferida for insert
  with check (public.papel_em(idoso_id) = 'familiar' and conferido_por = auth.uid() and deleted_at is null);

drop policy if exists divconf_upd on public.divergencia_conferida;
create policy divconf_upd on public.divergencia_conferida for update
  using (public.papel_em(idoso_id) = 'familiar')
  with check (public.papel_em(idoso_id) = 'familiar');

-- quem conferiu e o que anotou não se reescrevem: só dá para voltar a mostrar
create or replace function public.guarda_divergencia_conferida()
returns trigger language plpgsql set search_path = public as $$
begin
  if auth.uid() is not null and (to_jsonb(new) - 'deleted_at') is distinct from (to_jsonb(old) - 'deleted_at') then
    raise exception 'Uma conferência não é reescrita.' using errcode = '42501';
  end if;
  return new;
end $$;

drop trigger if exists trg_guarda on public.divergencia_conferida;
create trigger trg_guarda before update on public.divergencia_conferida
  for each row execute function public.guarda_divergencia_conferida();

-- Teste (desfeito no fim; se falhar, a migração é recusada) -------------------------
do $$
declare
  adm uuid := gen_random_uuid();
  fam uuid := gen_random_uuid();
  cui uuid := gen_random_uuid();
  fora uuid := gen_random_uuid();
  ido uuid;
  linha uuid;
  res text := '';
  r text;
  n int;
  passo record;
begin
  begin
    insert into auth.users (id, email) values
      (adm, 'teste-adm-' || adm || '@exemplo.invalid'), (fam, 'teste-fam-' || fam || '@exemplo.invalid'),
      (cui, 'teste-cui-' || cui || '@exemplo.invalid'), (fora, 'teste-fora-' || fora || '@exemplo.invalid');
    insert into public.idoso (nome) values ('Teste da conferencia') returning id into ido;
    insert into public.vinculo (usuario_id, idoso_id, papel, admin) values
      (adm, ido, 'familiar', true), (fam, ido, 'familiar', false), (cui, ido, 'cuidador', false);

    perform set_config('request.jwt.claims', json_build_object('sub', fam, 'role', 'authenticated')::text, true);
    perform set_config('request.jwt.claim.sub', fam::text, true);
    set local role authenticated;
    insert into public.divergencia_conferida (idoso_id, registros, tema, nota)
    values (ido, array['sintoma:a', 'diario:b'], 'dia 22', 'era so um incomodo') returning id into linha;
    begin
      insert into public.divergencia_conferida (idoso_id, registros, tema, conferido_por)
      values (ido, array['sintoma:a', 'diario:b'], 'x', adm);
      res := res || 'em_nome_de_outro=feito;';
    exception when insufficient_privilege then res := res || 'em_nome_de_outro=barrado;';
    end;
    set local role postgres;

    for passo in select * from (values (adm, 'admin'), (cui, 'cuidadora'), (fora, 'de_fora')) as t(quem, nome)
    loop
      perform set_config('request.jwt.claims', json_build_object('sub', passo.quem, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', passo.quem::text, true);
      set local role authenticated;
      select count(*) into n from public.divergencia_conferida where idoso_id = ido;
      set local role postgres;
      res := res || passo.nome || '_le=' || n || ';';
    end loop;

    for passo in
      select * from (values
        (cui, 'cuidadora_grava', format('insert into public.divergencia_conferida (idoso_id, registros, tema) values (%L, array[''a:1'',''b:2''], ''x'')', ido)),
        (cui, 'cuidadora_volta', format('update public.divergencia_conferida set deleted_at = now() where id = %L', linha)),
        (adm, 'admin_reescreve', format('update public.divergencia_conferida set nota = ''outra'' where id = %L', linha)),
        (adm, 'admin_volta', format('update public.divergencia_conferida set deleted_at = now() where id = %L', linha))
      ) as t(quem, nome, comando)
    loop
      perform set_config('request.jwt.claims', json_build_object('sub', passo.quem, 'role', 'authenticated')::text, true);
      perform set_config('request.jwt.claim.sub', passo.quem::text, true);
      begin
        set local role authenticated;
        execute passo.comando;
        get diagnostics n = row_count;
        set local role postgres;
        res := res || passo.nome || '=' || case when n = 0 then 'nada' else 'feito' end || ';';
      exception when insufficient_privilege then
        set local role postgres;
        res := res || passo.nome || '=barrado;';
      end;
    end loop;

    raise exception 'RESULTADO_TESTE|%|%', res,
      'em_nome_de_outro=barrado;admin_le=1;cuidadora_le=0;de_fora_le=0;'
      'cuidadora_grava=barrado;cuidadora_volta=nada;admin_reescreve=barrado;admin_volta=feito;';
  exception when others then
    if sqlerrm like 'RESULTADO_TESTE|%' then r := sqlerrm; else raise; end if;
  end;
  if split_part(r, '|', 2) is distinct from split_part(r, '|', 3) then
    raise exception E'Teste da conferencia FALHOU.\nObtido:   %\nEsperado: %', split_part(r, '|', 2), split_part(r, '|', 3);
  end if;
end $$;
