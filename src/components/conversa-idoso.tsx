"use client";

// A conversa, como a própria pessoa cuidada a vê: um chat de letra grande, com respostas de
// um toque, microfone e "Chega por hoje" à mão. Quem decide a próxima pergunta e o limite
// do dia é o servidor (lib/roteiro-idoso).

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button } from "@/components/ui";
import { Balao } from "@/components/balao";
import { IACarregando } from "@/components/ia-carregando";
import { BotaoMicrofone, BotaoOuvir } from "@/components/voz";
import { NOME_PROVEDOR } from "@/lib/ai/nome-provedor";
import { conversaDeHoje, falaNaTela, pegarResposta, type FalaDeHoje } from "@/lib/conversa-idoso";
import type { Fala } from "@/lib/roteiro-idoso";

type Acao = "enviar" | "continuar" | "parar";

const resposta =
  "min-h-12 rounded-full border-2 border-primary bg-card px-5 py-2 text-lg font-medium text-ink hover:bg-panel disabled:opacity-50";
const DITO: Record<Acao, string> = { enviar: "", continuar: "Quero conversar", parar: "Chega por hoje" };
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

const doGuardiao = (id: string, fala: Fala): FalaDeHoje => ({ id, deQuem: "guardiao", texto: fala.texto, marca: fala.marca });

export function ConversaIdoso() {
  const membership = useRole();
  const idosoId = membership?.idosoId;
  const admin = useAdministrador(idosoId);

  const [falas, setFalas] = useState<FalaDeHoje[]>([]);
  const [texto, setTexto] = useState("");
  const [pensando, setPensando] = useState(true);
  const [erro, setErro] = useState<string | null>(null);
  const comecou = useRef(false);
  const contador = useRef(0);
  const lista = useRef<HTMLDivElement>(null);

  const enviar = useCallback(
    async (oQue: string, acao: Acao = "enviar") => {
      if (!idosoId) return false;
      const n = ++contador.current;
      const meu = DITO[acao] || oQue;
      setPensando(true);
      setErro(null);
      // o que a pessoa disse aparece na hora
      if (meu) setFalas((f) => [...f, { id: `eu-${n}`, deQuem: "eu", texto: meu, marca: null }]);
      const falhar = (mensagem: string) => {
        if (meu) setFalas((f) => f.filter((x) => x.id !== `eu-${n}`));
        setErro(mensagem);
        setPensando(false);
        return false;
      };
      try {
        const r = await fetch("/api/conversa/idoso", {
          method: "POST",
          headers: { "Content-Type": "application/json" },
          body: JSON.stringify({ idosoId, texto: oQue, acao }),
        });
        const j = await r.json().catch(() => null);
        if (!r.ok || !j?.fala) return falhar(j?.erro ?? "Não consegui continuar a conversa. Tente de novo.");
        const nova = doGuardiao(`g-${n}`, j.fala as Fala);
        // sem nada enviado, a resposta é a primeira pergunta: só entra se ainda não estiver na tela
        setFalas((f) => (!meu && f.some((x) => x.deQuem === "guardiao") ? f : [...f, nova]));
        setPensando(false);
        return true;
      } catch {
        return falhar("Sem internet. Tente de novo.");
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
      setFalas(lidas.falas);
      if (veioDoInicio) await enviar(veioDoInicio);
      else if (falaNaTela(lidas.falas)) setPensando(false);
      else await enviar("");
    })();
  }, [idosoId, enviar]);

  // a conversa acompanha a última fala, sem rolar a página inteira
  useEffect(() => {
    if (lista.current) lista.current.scrollTop = lista.current.scrollHeight;
  }, [falas, pensando]);

  async function mandar(e?: React.FormEvent) {
    e?.preventDefault();
    const fala = texto.trim();
    if (!fala || pensando) return;
    setTexto("");
    if (!(await enviar(fala))) setTexto(fala);
  }

  const ultima = falaNaTela(falas);
  const fase = ultima?.marca.fase;
  const acabou = fase === "fim" || fase === "solta" || fase === "urgente";
  const idDaUltima = [...falas].reverse().find((f) => f.deQuem === "guardiao")?.id;

  return (
    <div className="mx-auto flex h-[calc(100dvh-5.5rem)] max-w-2xl flex-col gap-3 sm:h-[calc(100dvh-6.5rem)]">
      <div className="flex items-center gap-3">
        <Link href="/painel" className="inline-flex h-12 items-center gap-2 rounded-lg border border-line bg-card px-4 text-lg font-medium text-ink hover:bg-panel">
          <span aria-hidden>←</span> Voltar
        </Link>
        <h1 className="text-xl font-semibold text-ink">Guardião</h1>
      </div>

      <div ref={lista} aria-live="polite" className="flex min-h-0 flex-1 flex-col gap-4 overflow-y-auto rounded-2xl border border-line bg-card p-3">
        {falas.map((f) => (
          <div key={f.id} className="flex flex-col gap-1">
            <Balao
              grande
              souEu={f.deQuem === "eu"}
              urgente={f.marca?.fase === "urgente"}
              autor={f.deQuem === "eu" ? "Você" : "Guardião"}
              texto={f.texto}
            />
            {f.id === idDaUltima && !pensando && <BotaoOuvir texto={f.texto} />}
          </div>
        ))}
        {pensando && <IACarregando rotulo="Pensando..." />}
        {!pensando && fase === "urgente" && (
          <div className="flex flex-col gap-2">
            {(ultima?.marca.ligar ?? ["192"]).map((n) => (
              <a key={n} href={`tel:${n}`} className="flex min-h-[72px] items-center justify-center rounded-2xl bg-danger px-4 text-center text-2xl font-bold text-white">
                {ROTULO_LIGAR[n] ?? `Ligar ${n}`}
              </a>
            ))}
            <Link href="/hoje/emergencia" className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-danger px-4 text-xl font-semibold text-danger">
              Ligar para a família
            </Link>
          </div>
        )}
      </div>

      {erro && <p className="text-lg text-danger" role="alert">{erro}</p>}

      {!pensando && fase === "convite" ? (
        <div className="flex flex-wrap gap-2">
          <button type="button" onClick={() => enviar("", "continuar")} className={resposta}>Quero conversar</button>
          <button type="button" onClick={() => enviar("", "parar")} className={resposta}>Agora não</button>
        </div>
      ) : (
        !pensando &&
        !!ultima?.marca.opcoes?.length && (
          <div className="flex flex-wrap gap-2" aria-label="Respostas de um toque">
            {ultima.marca.opcoes.map((o) => (
              <button key={o} type="button" onClick={() => enviar(o)} className={resposta}>{o}</button>
            ))}
          </div>
        )
      )}

      <form onSubmit={mandar} className="flex flex-wrap items-center gap-2">
        <BotaoMicrofone ocupado={pensando} aoEntender={setTexto} />
        <textarea
          value={texto}
          onChange={(e) => setTexto(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === "Enter" && !e.shiftKey) {
              e.preventDefault();
              mandar();
            }
          }}
          rows={1}
          maxLength={1000}
          aria-label="Sua mensagem"
          placeholder="Escreva aqui"
          className="h-14 min-w-0 flex-1 resize-none rounded-2xl border-2 border-line bg-card px-4 py-3 text-lg text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        />
        <Button type="submit" variant="primary" disabled={pensando || !texto.trim()} className="h-14 px-4 text-lg">
          Enviar
        </Button>
      </form>

      <div className="flex flex-col items-center gap-1">
        {!acabou && fase !== "convite" && (
          <button type="button" disabled={pensando} onClick={() => enviar("", "parar")} className="min-h-10 px-3 text-lg text-subtle underline underline-offset-4 disabled:opacity-50">
            Chega por hoje
          </button>
        )}
        <p className="text-center text-xs text-subtle">
          Só {admin || "quem administra o aplicativo"} pode ler esta conversa. O que você diz vai à {NOME_PROVEDOR} para o Guardião responder.
        </p>
      </div>
    </div>
  );
}
