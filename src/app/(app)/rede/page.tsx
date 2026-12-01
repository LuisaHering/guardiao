"use client";

import { useCallback, useEffect, useState } from "react";
import { useRole } from "@/lib/role-context";
import { createClient } from "@/lib/supabase/client";
import { Badge, Button, Card, Field, Input } from "@/components/ui";
import { roleLabels, type Role } from "@/lib/roles";

type Convite = {
  id: string;
  email: string;
  papel: string;
  token: string;
  aceito_em: string | null;
  expira_em: string | null;
};

type Membro = {
  id: string;
  usuario_id: string;
  papel: string;
  admin: boolean;
  usuario: { nome: string | null; email: string | null } | null;
};

export default function RedePage() {
  const membership = useRole();
  const idosoId = membership?.idosoId;
  const supabase = createClient();

  const [convites, setConvites] = useState<Convite[]>([]);
  const [membros, setMembros] = useState<Membro[]>([]);
  const [meuId, setMeuId] = useState<string | null>(null);
  const [email, setEmail] = useState("");
  const [papel, setPapel] = useState<Role>("cuidador");
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!idosoId) return;
    const { data } = await supabase
      .from("convite")
      .select("id, email, papel, token, aceito_em, expira_em")
      .eq("idoso_id", idosoId)
      .order("created_at", { ascending: false });
    setConvites((data ?? []) as Convite[]);
    const { data: vs } = await supabase
      .from("vinculo")
      .select("id, usuario_id, papel, admin, usuario:usuario_id(nome, email)")
      .eq("idoso_id", idosoId)
      .is("deleted_at", null)
      .order("created_at");
    setMembros((vs ?? []) as unknown as Membro[]);
    const { data: eu } = await supabase.auth.getUser();
    setMeuId(eu.user?.id ?? null);
  }, [supabase, idosoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function removerAcesso(m: Membro) {
    const nome = m.usuario?.nome || m.usuario?.email || "esta pessoa";
    if (!window.confirm(`Remover o acesso de ${nome}? Os registros que ela fez continuam no histórico.`)) return;
    setErro(null);
    const { error } = await supabase
      .from("vinculo")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", m.id);
    if (error) setErro("Não foi possível remover este acesso.");
    await carregar();
  }

  async function convidar(e: React.FormEvent) {
    e.preventDefault();
    if (!idosoId) return;
    setErro(null);
    setOcupado(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();
    const token = crypto.randomUUID();
    const expira = new Date();
    expira.setDate(expira.getDate() + 7);
    const { error } = await supabase.from("convite").insert({
      idoso_id: idosoId,
      // o aceite compara sem maiúsculas nem espaços: o convite fica igual
      email: email.trim().toLowerCase(),
      papel,
      admin: false,
      token,
      criado_por: user!.id,
      expira_em: expira.toISOString(),
    });
    // com erro, o e-mail digitado fica para tentar de novo
    if (error) setErro("Não consegui criar o convite. Confira o e-mail e a internet e tente de novo.");
    else setEmail("");
    setOcupado(false);
    await carregar();
  }

  /** O link deixa de valer na hora: quem abrir verá que o convite expirou. */
  async function cancelarConvite(c: Convite) {
    setErro(null);
    const { error } = await supabase.from("convite").update({ expira_em: new Date().toISOString() }).eq("id", c.id);
    if (error) setErro("Não consegui cancelar o convite. Tente de novo.");
    await carregar();
  }

  function linkDe(token: string) {
    if (typeof window === "undefined") return "";
    return `${window.location.origin}/convite/${token}`;
  }

  if (!membership) return null;
  if (!membership.admin) {
    return (
      <p className="text-sm text-subtle">
        Só administradores acessam Rede e acessos.
      </p>
    );
  }

  const agora = new Date().toISOString();
  // vencido ou cancelado não está mais pendente
  const pendentes = convites.filter((c) => !c.aceito_em && (!c.expira_em || c.expira_em > agora));
  const aceitos = convites.filter((c) => c.aceito_em);

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">Rede e acessos</h1>
        <p className="text-sm text-subtle">
          Convide quem ajuda a cuidar de {membership.idosoNome}.
        </p>
      </div>

      <Card className="flex flex-col gap-3">
        <h2 className="text-sm font-medium text-ink">Quem tem acesso agora</h2>
        {membros.length === 0 && <p className="text-sm text-subtle">Carregando...</p>}
        {membros.map((m) => (
          <div key={m.id} className="flex items-center justify-between gap-3 border-b border-line pb-3 last:border-0 last:pb-0">
            <div className="min-w-0">
              <p className="truncate text-sm text-ink">
                {m.usuario?.nome || m.usuario?.email || "Pessoa sem nome"}
                {m.usuario_id === meuId ? " (você)" : ""}
              </p>
              <p className="truncate text-xs text-subtle">{m.usuario?.email}</p>
            </div>
            <div className="flex shrink-0 items-center gap-2">
              <Badge tone="neutral">{roleLabels[m.papel as Role] ?? m.papel}</Badge>
              {m.admin && <Badge tone="primary">administrador</Badge>}
              {m.usuario_id !== meuId && m.papel !== "idoso" && (
                <Button variant="ghost" onClick={() => removerAcesso(m)} className="h-8 px-2 text-xs">
                  Remover
                </Button>
              )}
            </div>
          </div>
        ))}
      </Card>

      <Card className="flex flex-col gap-4">
        <h2 className="text-sm font-medium text-ink">Novo convite</h2>
        <form onSubmit={convidar} className="grid gap-3 sm:grid-cols-3">
          <Field label="Email">
            <Input
              type="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              placeholder="pessoa@email.com"
              required
            />
          </Field>
          <Field label="Papel">
            <select
              value={papel}
              onChange={(e) => setPapel(e.target.value as Role)}
              className="h-10 rounded-lg border border-line bg-card px-2 text-sm text-ink"
            >
              <option value="cuidador">Cuidador</option>
              <option value="familiar">Familiar</option>
              <option value="idoso">A própria pessoa cuidada (titular)</option>
            </select>
          </Field>
          <div className="flex items-end">
            <Button variant="primary" type="submit" disabled={ocupado}>
              {ocupado ? "Criando..." : "Criar convite"}
            </Button>
          </div>
        </form>
        {erro && <p className="text-sm text-danger">{erro}</p>}
        <p className="text-xs text-subtle">
          O convite gera um link. Copie e envie para a pessoa (por enquanto o
          envio é manual, não por email automático).
        </p>
      </Card>

      {pendentes.length > 0 && (
        <Card className="flex flex-col gap-3">
          <h2 className="text-sm font-medium text-ink">Convites pendentes</h2>
          {pendentes.map((c) => (
            <div key={c.id} className="flex flex-col gap-1 border-b border-line pb-3 last:border-0 last:pb-0">
              <div className="flex items-center justify-between">
                <span className="text-sm text-ink">{c.email}</span>
                <span className="text-xs text-subtle">{roleLabels[c.papel as Role] ?? c.papel}</span>
              </div>
              <div className="flex items-center gap-2">
                <Input readOnly value={linkDe(c.token)} className="text-xs" />
                <Button
                  onClick={() => navigator.clipboard?.writeText(linkDe(c.token))}
                  className="h-10 whitespace-nowrap px-3 text-xs"
                >
                  Copiar
                </Button>
              </div>
              <button
                type="button"
                onClick={() => cancelarConvite(c)}
                className="min-h-9 w-fit text-xs font-medium text-danger underline underline-offset-4"
              >
                Cancelar convite
              </button>
            </div>
          ))}
        </Card>
      )}

      {aceitos.length > 0 && (
        <Card className="flex flex-col gap-2">
          <h2 className="text-sm font-medium text-ink">Convites aceitos</h2>
          {aceitos.map((c) => (
            <div key={c.id} className="flex items-center justify-between text-sm">
              <span className="text-ink">{c.email}</span>
              <span className="text-xs text-subtle">
                {roleLabels[c.papel as Role] ?? c.papel} · aceito
              </span>
            </div>
          ))}
        </Card>
      )}
    </div>
  );
}
