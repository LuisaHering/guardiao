"use client";

// Uma consulta que já aconteceu. Fechada, mostra três linhas curtas (remédios, exames e
// volta). "Ver tudo" troca as linhas pelos detalhes, para nada aparecer duas vezes.

import { useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Acao, BarraDeAcoes, Icone, type NomeDoIcone } from "@/components/barra-de-acoes";
import { Button, Card } from "@/components/ui";
import { IACarregando } from "@/components/ia-carregando";
import type { ResumoConsulta } from "@/lib/ai/schemas";
import { AVISO_PLANO_GRATIS, NOME_PROVEDOR } from "@/lib/ai/nome-provedor";
import { diaBR } from "@/lib/data-br";
import { hojeBR } from "@/lib/medicacao";
import { linhaDosExames, linhaDosRemedios } from "@/lib/proxima-consulta";

export type Consulta = {
  id: string;
  data: string | null;
  medico: string | null;
  especialidade: string | null;
  audio_url: string | null;
  status_processamento: string | null;
  transcricao: string | null;
  resumo_json: ResumoConsulta | null;
  retorno_em: string | null;
};

const MUDANCA: Record<string, string> = {
  iniciar: "iniciar",
  suspender: "suspender",
  ajustar: "ajustar",
  manter: "manter",
  mencionado: "citado",
};

export const quemAtendeu = (c: Consulta) => c.medico || c.especialidade || "Consulta";

/** "11/10", com o ano quando não é o atual. */
function quando(iso: string | null) {
  if (!iso) return "Sem data";
  const [ano, mes, dia] = diaBR(iso).split("-");
  return ano === hojeBR().slice(0, 4) ? `${dia}/${mes}` : `${dia}/${mes}/${ano}`;
}

const diaMes = (iso: string) => iso.split("-").reverse().slice(0, 2).join("/");

function Linha({ icone, texto }: { icone: NomeDoIcone; texto: string }) {
  return (
    <li className="flex items-start gap-2 text-sm text-ink">
      <span className="mt-0.5 text-subtle"><Icone nome={icone} tamanho={18} /></span>
      {texto}
    </li>
  );
}

function Bloco({ titulo, children }: { titulo: string; children: React.ReactNode }) {
  return (
    <div>
      <p className="text-xs font-semibold uppercase tracking-wide text-subtle">{titulo}</p>
      <div className="mt-1 text-sm text-ink">{children}</div>
    </div>
  );
}

const lista = (itens: string[]) => (
  <ul className="list-disc pl-5">
    {itens.map((x, i) => (
      <li key={i}>{x}</li>
    ))}
  </ul>
);

export function ConsultaAnterior({
  c,
  audioUrl,
  onRemover,
  onAtualizar,
}: {
  c: Consulta;
  audioUrl?: string;
  onRemover: () => void;
  onAtualizar: () => Promise<void>;
}) {
  const [tudo, setTudo] = useState(false);
  const [corrido, setCorrido] = useState(false);
  const [editando, setEditando] = useState(false);
  const [texto, setTexto] = useState(c.transcricao ?? "");
  const [gerando, setGerando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const r = c.resumo_json;

  async function gerar() {
    setErro(null);
    setGerando(true);
    const { error } = await createClient().from("consulta").update({ transcricao: texto.trim() }).eq("id", c.id);
    if (error) {
      setErro(error.message);
      setGerando(false);
      return;
    }
    try {
      const resp = await fetch("/api/ia/consulta", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ consultaId: c.id }),
      });
      const json = await resp.json();
      if (!resp.ok) setErro(json.erro ?? "Não consegui gerar o resumo.");
    } catch {
      setErro("Sem conexão com o servidor. Tente de novo.");
    }
    setGerando(false);
    await onAtualizar();
  }

  const remedios = r ? linhaDosRemedios(r.remedios) : null;
  const exames = r ? linhaDosExames(r.exames) : null;
  const volta = c.retorno_em ? `Volta em ${diaMes(c.retorno_em)}` : r?.retorno ? `Volta: ${r.retorno}` : null;
  const abaixo = [c.medico ? c.especialidade : null, quando(c.data)].filter(Boolean).join(" · ");

  return (
    <Card className="flex flex-col gap-3">
      <div>
        <p className="text-base font-semibold text-ink">{quemAtendeu(c)}</p>
        <p className="text-sm text-subtle">{abaixo}</p>
      </div>

      {!tudo && (
        <ul className="flex flex-col gap-1">
          {remedios && <Linha icone="remedio" texto={remedios} />}
          {exames && <Linha icone="exame" texto={exames} />}
          {volta && <Linha icone="calendario" texto={volta} />}
          {!r && (
            <li className="text-sm text-subtle">
              {c.status_processamento === "falhou" ? "O resumo não saiu." : "Sem resumo ainda."}
            </li>
          )}
        </ul>
      )}

      {tudo && (
        <div className="flex flex-col gap-3">
          {audioUrl && <audio controls src={audioUrl} className="w-full" />}
          {r && r.remedios.length > 0 && (
            <Bloco titulo="Remédios">
              <ul className="flex flex-col gap-1">
                {r.remedios.map((m, i) => (
                  <li key={i}>
                    <span className="font-medium">{m.nome}</span>
                    <span className="text-subtle"> · {MUDANCA[m.mudanca] ?? m.mudanca}</span>
                    {(m.detalhe || m.dosagem) && <span className="block text-subtle">{m.detalhe || m.dosagem}</span>}
                  </li>
                ))}
              </ul>
            </Bloco>
          )}
          {r && r.exames.length > 0 && (
            <Bloco titulo="Exames pedidos">{lista(r.exames.map((x) => (x.motivo ? `${x.nome} · ${x.motivo}` : x.nome)))}</Bloco>
          )}
          {volta && (
            <Bloco titulo="Volta">{c.retorno_em ? c.retorno_em.split("-").reverse().join("/") : r?.retorno}</Bloco>
          )}
          {r && r.acoes.length > 0 && <Bloco titulo="O que fazer">{lista(r.acoes)}</Bloco>}
          {r && r.duvidas.length > 0 && <Bloco titulo="Ficou em aberto">{lista(r.duvidas)}</Bloco>}
          {r && (
            <div className="flex flex-col gap-1">
              <button type="button" aria-expanded={corrido} onClick={() => setCorrido((x) => !x)} className="min-h-11 w-fit text-sm font-medium text-primary underline underline-offset-4">
                {corrido ? "Esconder o resumo em texto" : "Ler o resumo em texto"}
              </button>
              {corrido && <p className="rounded-lg bg-panel p-3 text-sm text-ink">{r.resumo}</p>}
              <p className="text-xs text-subtle">Resumo feito por IA. Confira com o que foi dito na consulta antes de agir.</p>
            </div>
          )}

          <BarraDeAcoes>
            <Acao
              icone="lapis"
              rotulo={editando ? "Esconder o texto" : r ? "Ver ou editar o texto" : "Colar o texto e resumir"}
              aberta={editando}
              onClick={() => setEditando((x) => !x)}
            />
            <Acao icone="lixo" rotulo="Remover" perigo onClick={onRemover} />
          </BarraDeAcoes>
          {editando && (
            <div className="flex flex-col gap-2">
              <textarea
                value={texto}
                onChange={(e) => setTexto(e.target.value)}
                rows={8}
                aria-label="O que foi dito na consulta"
                placeholder="Cole aqui o que foi dito na consulta (transcrição ou anotações)."
                className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
              />
              {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
              <Button variant="primary" onClick={gerar} disabled={gerando || texto.trim().length < 40} className="self-start">
                {gerando ? "Gerando resumo..." : r ? "Gerar resumo de novo" : "Gerar resumo"}
              </Button>
              {gerando && <IACarregando rotulo="Gerando o resumo..." />}
              <p className="text-xs text-subtle">
                O texto é enviado à {NOME_PROVEDOR} para gerar o resumo.
                {AVISO_PLANO_GRATIS}
              </p>
            </div>
          )}
        </div>
      )}

      <button
        type="button"
        aria-expanded={tudo}
        onClick={() => setTudo((x) => !x)}
        className="min-h-11 w-fit text-sm font-medium text-primary hover:underline"
      >
        {tudo ? "Fechar" : "Ver tudo"}
      </button>
    </Card>
  );
}
