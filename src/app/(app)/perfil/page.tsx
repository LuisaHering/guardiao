"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button, Card, Field, Input } from "@/components/ui";
import { ConsentimentoCard } from "@/components/consentimento-card";
import { roleLabels, type Role } from "@/lib/roles";

/** Para quem entra sem estar ligado a ninguém: convites pendentes e acesso removido. */
type SituacaoDaConta = { convites: { token: string; nome: string; papel: string }[]; removido: boolean };

type Idoso = {
  id: string;
  nome: string;
  como_chamar: string | null;
  tratamento: string | null;
  data_nascimento: string | null;
  tipo_sanguineo: string | null;
  observacoes: string | null;
};
type Contato = {
  id: string;
  nome: string;
  telefone: string | null;
  relacao: string | null;
};
type Condicao = { id: string; nome: string; desde: string | null };
type Alergia = {
  id: string;
  substancia: string;
  reacao: string | null;
  gravidade: string | null;
};

const vazio = {
  nome: "",
  como_chamar: "",
  tratamento: "",
  data_nascimento: "",
  tipo_sanguineo: "",
  observacoes: "",
};

export default function PerfilPage() {
  const supabase = createClient();
  const membership = useRole();
  const router = useRouter();
  const [carregando, setCarregando] = useState(true);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // sem carregar, a tela não pode dizer "nenhuma alergia" nem oferecer criar outro perfil
  const [falhou, setFalhou] = useState(false);
  const [conta, setConta] = useState<SituacaoDaConta | null>(null);
  const [criarMesmoAssim, setCriarMesmoAssim] = useState(false);
  const titular = membership?.role === "idoso";

  const [idoso, setIdoso] = useState<Idoso | null>(null);
  const [form, setForm] = useState({ ...vazio });
  const [contatos, setContatos] = useState<Contato[]>([]);
  const [condicoes, setCondicoes] = useState<Condicao[]>([]);
  const [alergias, setAlergias] = useState<Alergia[]>([]);

  const [novoContato, setNovoContato] = useState({ nome: "", telefone: "", relacao: "" });
  const [novaCondicao, setNovaCondicao] = useState({ nome: "", desde: "" });
  const [novaAlergia, setNovaAlergia] = useState({ substancia: "", reacao: "", gravidade: "leve" });

  const carregar = useCallback(async () => {
    setCarregando(true);
    setFalhou(false);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const { data, error } = await supabase
      .from("vinculo")
      .select("idoso(*)")
      .eq("usuario_id", user?.id ?? "")
      .is("deleted_at", null)
      .order("created_at")
      .limit(1)
      .maybeSingle();
    if (error) {
      setFalhou(true);
      setCarregando(false);
      return;
    }
    const i = (data?.idoso ?? null) as Idoso | null;
    setIdoso(i);
    if (i) {
      setForm({
        nome: i.nome ?? "",
        como_chamar: i.como_chamar ?? "",
        tratamento: i.tratamento ?? "",
        data_nascimento: i.data_nascimento ?? "",
        tipo_sanguineo: i.tipo_sanguineo ?? "",
        observacoes: i.observacoes ?? "",
      });
      const [cts, cds, algs] = await Promise.all([
        supabase.from("contato_emergencia").select("*").eq("idoso_id", i.id).is("deleted_at", null),
        supabase.from("condicao").select("*").eq("idoso_id", i.id).is("deleted_at", null),
        supabase.from("alergia").select("*").eq("idoso_id", i.id).is("deleted_at", null),
      ]);
      if (cts.error || cds.error || algs.error) {
        setFalhou(true);
        setCarregando(false);
        return;
      }
      setContatos((cts.data ?? []) as Contato[]);
      setCondicoes((cds.data ?? []) as Condicao[]);
      setAlergias((algs.data ?? []) as Alergia[]);
    } else {
      const { data: sit } = await supabase.rpc("situacao_da_conta");
      setConta((sit as SituacaoDaConta | null) ?? { convites: [], removido: false });
    }
    setCarregando(false);
  }, [supabase]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  // Criar o primeiro perfil é livre; alterar um perfil existente é da administração (o banco
  // também recusa, mas sem erro: sem esta trava a pessoa acharia que salvou).
  const podeEditar = !idoso || !!membership?.admin;

  async function salvarIdoso(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    setSalvando(true);
    const payload = {
      nome: form.nome,
      como_chamar: form.como_chamar || null,
      tratamento: form.tratamento || null,
      data_nascimento: form.data_nascimento || null,
      tipo_sanguineo: form.tipo_sanguineo || null,
      observacoes: form.observacoes || null,
    };
    if (idoso) {
      const { error } = await supabase.from("idoso").update(payload).eq("id", idoso.id);
      if (error) setErro(error.message);
    } else {
      const { error } = await supabase.rpc("criar_idoso", {
        p_nome: form.nome,
        p_como_chamar: form.como_chamar || null,
        p_data_nascimento: form.data_nascimento || null,
        p_tipo_sanguineo: form.tipo_sanguineo || null,
        p_observacoes: form.observacoes || null,
      });
      if (error) setErro(error.message);
    }
    setSalvando(false);
    await carregar();
    router.refresh();
  }

  async function addContato(e: React.FormEvent) {
    e.preventDefault();
    if (!idoso || !novoContato.nome) return;
    await supabase.from("contato_emergencia").insert({
      idoso_id: idoso.id,
      nome: novoContato.nome,
      telefone: novoContato.telefone || null,
      relacao: novoContato.relacao || null,
    });
    setNovoContato({ nome: "", telefone: "", relacao: "" });
    await carregar();
  }

  async function addCondicao(e: React.FormEvent) {
    e.preventDefault();
    if (!idoso || !novaCondicao.nome) return;
    await supabase.from("condicao").insert({
      idoso_id: idoso.id,
      nome: novaCondicao.nome,
      desde: novaCondicao.desde || null,
    });
    setNovaCondicao({ nome: "", desde: "" });
    await carregar();
  }

  async function addAlergia(e: React.FormEvent) {
    e.preventDefault();
    if (!idoso || !novaAlergia.substancia) return;
    await supabase.from("alergia").insert({
      idoso_id: idoso.id,
      substancia: novaAlergia.substancia,
      reacao: novaAlergia.reacao || null,
      gravidade: novaAlergia.gravidade,
    });
    setNovaAlergia({ substancia: "", reacao: "", gravidade: "leve" });
    await carregar();
  }

  async function remover(tabela: "contato_emergencia" | "condicao" | "alergia", id: string, oQue: string) {
    if (!window.confirm(`Remover ${oQue}? Sai também da ficha e do QR de emergência.`)) return;
    const { error } = await supabase.from(tabela).update({ deleted_at: new Date().toISOString() }).eq("id", id);
    if (error) window.alert("Não consegui remover. Confira a internet e tente de novo.");
    await carregar();
  }

  if (carregando) {
    return <p className="text-sm text-subtle">Carregando...</p>;
  }

  if (falhou) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-3">
        <p className="text-base font-medium text-danger" role="alert">
          Não consegui carregar o perfil. Isso não quer dizer que não há alergias ou contatos. Confira a internet.
        </p>
        <Button variant="primary" onClick={carregar} className="w-fit">
          Tentar de novo
        </Button>
      </div>
    );
  }

  // Sem vínculo, mas com convite esperando ou com o acesso removido: criar outra pessoa
  // cuidada não é o caminho provável, e fica como segunda opção.
  if (!idoso && conta && (conta.convites.length > 0 || conta.removido) && !criarMesmoAssim) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-2xl font-semibold text-ink">{conta.convites.length ? "Você tem um convite" : "Seu acesso foi removido"}</h1>
        {conta.convites.map((c) => (
          <Card key={c.token} className="flex flex-col gap-3">
            <p className="text-base text-ink">
              {c.papel === "idoso" ? "Convite para o seu espaço no Guardião" : `Convite para cuidar de ${c.nome}`}, como{" "}
              <span className="font-medium">{roleLabels[c.papel as Role] ?? c.papel}</span>.
            </p>
            <Link
              href={`/convite/${c.token}`}
              className="inline-flex h-11 w-fit items-center rounded-lg bg-primary px-5 text-base font-medium text-white hover:opacity-90"
            >
              Abrir o convite
            </Link>
          </Card>
        ))}
        {conta.removido && (
          <p className="text-base text-subtle">
            {conta.convites.length ? "O seu acesso anterior foi removido por quem administra. " : "Quem administra removeu o seu acesso. "}
            Se foi engano, fale com essa pessoa: ela pode enviar um convite novo.
          </p>
        )}
        <button type="button" onClick={() => setCriarMesmoAssim(true)} className="min-h-11 w-fit text-sm text-subtle underline underline-offset-4">
          Cadastrar outra pessoa cuidada
        </button>
      </div>
    );
  }

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">
          {idoso ? (titular ? "Meu perfil" : "Perfil do idoso") : "Criar perfil do idoso"}
        </h1>
        <p className="text-sm text-subtle">
          {idoso
            ? titular
              ? "Os seus dados, as suas condições e quem chamar numa emergência."
              : "Dados básicos, condições e contatos de emergência."
            : "Cadastre a pessoa que será cuidada. Você fica na administração do perfil."}
        </p>
      </div>

      {idoso && (
        <ConsentimentoCard
          idosoId={idoso.id}
          idosoNome={idoso.nome}
          podeAlterar={podeEditar}
        />
      )}

      <Card>
        <form onSubmit={salvarIdoso} className="flex flex-col gap-4">
          {!podeEditar && (
            <p className="text-xs text-subtle">
              Só quem administra altera estes dados. Aqui você pode consultá-los.
            </p>
          )}
          <fieldset disabled={!podeEditar} className="contents">
          <Field label="Nome">
            <Input value={form.nome} onChange={(e) => setForm({ ...form, nome: e.target.value })} required />
          </Field>
          <div className="grid gap-4 sm:grid-cols-2">
            <Field label="Como prefere ser chamado">
              <Input value={form.como_chamar} onChange={(e) => setForm({ ...form, como_chamar: e.target.value })} placeholder="ex: Seu João" />
            </Field>
            <Field label="Como se referir (ele ou ela)">
              <select
                value={form.tratamento}
                onChange={(e) => setForm({ ...form, tratamento: e.target.value })}
                className="h-10 w-full rounded-lg border border-line bg-card px-2 text-sm text-ink"
              >
                <option value="">Não informar</option>
                <option value="ele">Ele</option>
                <option value="ela">Ela</option>
              </select>
            </Field>
            <Field label="Data de nascimento">
              <Input type="date" value={form.data_nascimento} onChange={(e) => setForm({ ...form, data_nascimento: e.target.value })} />
            </Field>
            <Field label="Tipo sanguíneo">
              <Input value={form.tipo_sanguineo} onChange={(e) => setForm({ ...form, tipo_sanguineo: e.target.value })} placeholder="ex: O+" />
            </Field>
          </div>
          <Field label="Observações">
            <textarea
              value={form.observacoes}
              onChange={(e) => setForm({ ...form, observacoes: e.target.value })}
              rows={3}
              className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </Field>
          </fieldset>
          {erro && <p className="text-sm text-danger">{erro}</p>}
          {podeEditar && (
            <div>
              <Button variant="primary" type="submit" disabled={salvando}>
                {salvando ? "Salvando..." : idoso ? "Salvar" : "Criar perfil"}
              </Button>
            </div>
          )}
        </form>
      </Card>

      {idoso && (
        <>
          {!membership?.admin && (
            <p className="text-sm text-subtle">
              Você pode adicionar contatos, condições e alergias. Para remover, peça ao administrador.
            </p>
          )}
          <Card className="flex flex-col gap-4">
            <h2 className="text-sm font-medium text-ink">Contatos de emergência</h2>
            {contatos.length === 0 && (
              <p className="text-sm text-subtle">Nenhum contato ainda.</p>
            )}
            {contatos.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b border-line pb-2 last:border-0 last:pb-0">
                <div>
                  <p className="text-sm text-ink">{c.nome}</p>
                  <p className="text-xs text-subtle">
                    {[c.relacao, c.telefone].filter(Boolean).join(" · ")}
                  </p>
                </div>
                {membership?.admin && (
                  <Button variant="ghost" onClick={() => remover("contato_emergencia", c.id, `o contato ${c.nome}`)} className="h-9 px-2 text-xs">
                    Remover
                  </Button>
                )}
              </div>
            ))}
            <form onSubmit={addContato} className="grid gap-2 sm:grid-cols-4">
              <Input placeholder="Nome" value={novoContato.nome} onChange={(e) => setNovoContato({ ...novoContato, nome: e.target.value })} />
              <Input placeholder="Telefone" value={novoContato.telefone} onChange={(e) => setNovoContato({ ...novoContato, telefone: e.target.value })} />
              <Input placeholder="Relação" value={novoContato.relacao} onChange={(e) => setNovoContato({ ...novoContato, relacao: e.target.value })} />
              <Button type="submit">Adicionar</Button>
            </form>
          </Card>

          <Card className="flex flex-col gap-4">
            <h2 className="text-sm font-medium text-ink">Condições</h2>
            {condicoes.length === 0 && (
              <p className="text-sm text-subtle">Nenhuma condição registrada.</p>
            )}
            {condicoes.map((c) => (
              <div key={c.id} className="flex items-center justify-between border-b border-line pb-2 last:border-0 last:pb-0">
                <div>
                  <p className="text-sm text-ink">{c.nome}</p>
                  {c.desde && <p className="text-xs text-subtle">desde {c.desde}</p>}
                </div>
                {membership?.admin && (
                  <Button variant="ghost" onClick={() => remover("condicao", c.id, `a condição ${c.nome}`)} className="h-9 px-2 text-xs">
                    Remover
                  </Button>
                )}
              </div>
            ))}
            <form onSubmit={addCondicao} className="grid gap-2 sm:grid-cols-3">
              <Input placeholder="Condição (ex: hipertensão)" value={novaCondicao.nome} onChange={(e) => setNovaCondicao({ ...novaCondicao, nome: e.target.value })} className="sm:col-span-2" />
              <Input type="date" value={novaCondicao.desde} onChange={(e) => setNovaCondicao({ ...novaCondicao, desde: e.target.value })} />
              <Button type="submit" className="sm:col-span-3">Adicionar condição</Button>
            </form>
          </Card>

          <Card className="flex flex-col gap-4">
            <h2 className="text-sm font-medium text-ink">Alergias</h2>
            {alergias.length === 0 && (
              <p className="text-sm text-subtle">Nenhuma alergia registrada.</p>
            )}
            {alergias.map((a) => (
              <div key={a.id} className="flex items-center justify-between border-b border-line pb-2 last:border-0 last:pb-0">
                <div>
                  <p className="text-sm text-ink">
                    {a.substancia}
                    {a.gravidade ? ` · ${a.gravidade}` : ""}
                  </p>
                  {a.reacao && <p className="text-xs text-subtle">{a.reacao}</p>}
                </div>
                {membership?.admin && (
                  <Button variant="ghost" onClick={() => remover("alergia", a.id, `a alergia a ${a.substancia}`)} className="h-9 px-2 text-xs">
                    Remover
                  </Button>
                )}
              </div>
            ))}
            <form onSubmit={addAlergia} className="grid gap-2 sm:grid-cols-4">
              <Input placeholder="Substância (ex: dipirona)" value={novaAlergia.substancia} onChange={(e) => setNovaAlergia({ ...novaAlergia, substancia: e.target.value })} className="sm:col-span-2" />
              <Input placeholder="Reação" value={novaAlergia.reacao} onChange={(e) => setNovaAlergia({ ...novaAlergia, reacao: e.target.value })} />
              <select
                value={novaAlergia.gravidade}
                onChange={(e) => setNovaAlergia({ ...novaAlergia, gravidade: e.target.value })}
                className="h-10 rounded-lg border border-line bg-card px-2 text-sm text-ink"
              >
                <option value="leve">leve</option>
                <option value="moderada">moderada</option>
                <option value="grave">grave</option>
              </select>
              <Button type="submit" className="sm:col-span-4">Adicionar alergia</Button>
            </form>
          </Card>
        </>
      )}
    </div>
  );
}
