"use client";

// A conversa, como a própria pessoa cuidada a vê: uma pergunta por vez, letra grande,
// respostas de um toque, falar, e "Chega por hoje" sempre à mão. Quem decide a próxima
// pergunta e o limite do dia é o servidor (lib/roteiro-idoso).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button } from "@/components/ui";
import { BotaoFalar, BotaoOuvir } from "@/components/voz";
import { Recolhido } from "@/components/recolhido";
import { NOME_PROVEDOR } from "@/lib/ai/nome-provedor";
import { conversaDeHoje, falaNaTela, pegarResposta, type FalaDeHoje } from "@/lib/conversa-idoso";
import type { Fala } from "@/lib/roteiro-idoso";

const resposta =
  "flex min-h-[64px] items-center justify-center rounded-2xl border-2 border-subtle/50 bg-card px-4 py-2 text-center text-xl font-medium text-ink hover:bg-panel disabled:opacity-50";
const discreto = "min-h-12 self-center px-3 text-lg text-subtle underline underline-offset-4 disabled:opacity-50";

const ROTULO_LIGAR: Record<string, string> = { "192": "Ligar 192 (SAMU)", "188": "Ligar 188 (CVV)" };

/** Quem lê, dito para a pessoa: o nome de quem administra. */
function useAdministrador(idosoId: string | undefined) {
  const [nome, setNome] = useState("");
  useEffect(() => {
    if (!idosoId) return;
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const { data: vs } = await supabase.from("vinculo").select("usuario_id").eq("idoso_id", idosoId).eq("admin", true).is("deleted_at", null);
      const ids = (vs ?? []).map((v) => v.usuario_id as string);
      if (!ids.length) return;
      const { data: us } = await supabase.from("usuario").select("nome").in("id", ids);
      const nomes = (us ?? []).map((u) => ((u.nome as string) ?? "").trim().split(/\s+/)[0]).filter(Boolean);
      if (!cancelado) setNome(nomes.join(" e "));
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);
  return nome;
}

export function ConversaIdoso() {
  const membership = useRole();
  const idosoId = membership?.idosoId;
  const admin = useAdministrador(idosoId);

  const [fala, setFala] = useState<Fala | null>(null);
  const [antes, setAntes] = useState<FalaDeHoje[]>([]);
  const [texto, setTexto] = useState("");
  const [escrevendo, setEscrevendo] = useState(false);
  const [pensando, setPensando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const comecou = useRef(false);

  const enviar = useCallback(
    async (oQue: string, acao: "enviar" | "continuar" | "parar" = "enviar") => {
      if (!idosoId) return false;
      setPensando(true);
      setErro(null);
      try {
        const r = await fetch("/api/conversa/idoso", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idosoId, texto: oQue, acao }),
        });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.fala) {
          setErro(j?.erro ?? "Não consegui continuar a conversa. Tente de novo.");
          setPensando(false);
          return false;
        }
        setFala(j.fala as Fala);
        const lidas = await conversaDeHoje(createClient(), idosoId);
        if (!lidas.falhou) setAntes(lidas.falas);
        setPensando(false);
        return true;
      } catch {
        setErro("Sem internet. Tente de novo.");
        setPensando(false);
        return false;
      }
    },
    [idosoId],
  );

  useEffect(() => {
    if (!idosoId || comecou.current) return;
    comecou.current = true;
    (async () => {
      const veioDoInicio = pegarResposta();
      const lidas = await conversaDeHoje(createClient(), idosoId);
      setAntes(lidas.falas);
      const naTela = falaNaTela(lidas.falas);
      if (veioDoInicio) await enviar(veioDoInicio);
      else if (naTela) {
        setFala(naTela);
        setPensando(false);
      } else await enviar("");
    })();
  }, [idosoId, enviar]);

  async function mandarTexto(e: React.FormEvent) {
    e.preventDefault();
    if (!texto.trim()) return;
    if (await enviar(texto.trim())) {
      setTexto("");
      setEscrevendo(false);
    }
  }

  const fase = fala?.marca.fase;
  const acabou = fase === "fim" || fase === "solta" || fase === "urgente";

  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <Link href="/painel" className="inline-flex h-12 w-fit items-center gap-2 rounded-lg border border-line bg-card px-4 text-lg font-medium text-ink hover:bg-panel">
        <span aria-hidden>←</span> Voltar
      </Link>
      <h1 className="text-base font-medium text-primary">Guardião</h1>

      <div aria-live="polite" className="flex flex-col gap-2">
        {pensando ? (
          <p className="text-2xl text-subtle">Só um instante...</p>
        ) : (
          fala && (
            <>
              <p className={`text-2xl font-semibold leading-snug ${fase === "urgente" ? "text-danger" : "text-ink"}`}>{fala.texto}</p>
              <BotaoOuvir texto={fala.texto} />
            </>
          )
        )}
      </div>
      {erro && <p className="text-lg text-danger" role="alert">{erro}</p>}

      {!pensando && fase === "urgente" && (
        <div className="flex flex-col gap-3">
          {(fala?.marca.ligar ?? ["192"]).map((n) => (
            <a key={n} href={`tel:${n}`} className="flex min-h-[88px] items-center justify-center rounded-2xl bg-danger px-4 text-center text-2xl font-bold text-white">
              {ROTULO_LIGAR[n] ?? `Ligar ${n}`}
            </a>
          ))}
          <Link href="/hoje/emergencia" className={resposta}>Ligar para a família</Link>
        </div>
      )}

      {fase === "convite" ? (
        <div className="flex flex-col gap-3">
          <button type="button" disabled={pensando} onClick={() => enviar("", "continuar")} className={resposta}>Quero conversar</button>
          <button type="button" disabled={pensando} onClick={() => enviar("", "parar")} className={resposta}>Agora não</button>
        </div>
      ) : (
        fala && (
          <div className="flex flex-col gap-3">
            {!pensando &&
              fala.marca.opcoes?.map((o) => (
                <button key={o} type="button" onClick={() => enviar(o)} className={resposta}>{o}</button>
              ))}
            {acabou && !pensando && <Link href="/painel" className={resposta}>Voltar ao início</Link>}
            <BotaoFalar rotulo={acabou ? "Contar mais alguma coisa" : "Falar"} ocupado={pensando} aoEnviar={(t) => enviar(t)} />
            {escrevendo ? (
              <form onSubmit={mandarTexto} className="flex flex-col gap-2">
                <label className="flex flex-col gap-1 text-lg text-subtle">
                  Escreva aqui
                  <textarea
                    value={texto}
                    onChange={(e) => setTexto(e.target.value)}
                    rows={3}
                    maxLength={1000}
                    autoFocus
                    className="w-full rounded-2xl border-2 border-line bg-card p-3 text-xl text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
                  />
                </label>
                <Button type="submit" variant="primary" disabled={pensando || !texto.trim()} className="h-16 text-xl">Enviar</Button>
              </form>
            ) : (
              <button type="button" onClick={() => setEscrevendo(true)} className={discreto}>Escrever</button>
            )}
            {!acabou && (
              <button type="button" disabled={pensando} onClick={() => enviar("", "parar")} className={discreto}>Chega por hoje</button>
            )}
          </div>
        )
      )}

      {antes.length > 1 && (
        <Recolhido variante="texto" rotulo="Ver o que conversamos hoje">
          <ul className="flex flex-col gap-3 pt-2">
            {antes.map((f) => (
              <li key={f.id} className={f.deQuem === "eu" ? "self-end text-right" : "self-start"}>
                <span className="block text-sm text-subtle">{f.deQuem === "eu" ? "Você" : "Guardião"}</span>
                <span className="text-lg text-ink">{f.texto}</span>
              </li>
            ))}
          </ul>
        </Recolhido>
      )}

      <p className="pt-2 text-center text-sm text-subtle">
        Só {admin || "quem administra o aplicativo"} pode ler esta conversa. O que você diz vai à {NOME_PROVEDOR} para o Guardião responder.
      </p>
    </div>
  );
}
