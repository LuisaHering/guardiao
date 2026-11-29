"use client";

// "Sintoma novo", igual para quem cuida e para a família: uma pergunta por tela, como em
// "Contar como foi o dia".

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";
import { useRole } from "@/lib/role-context";
import { Urgencia } from "@/components/contar-o-dia";
import { DURACOES, FORCAS, rotuloDuracao, rotuloForca } from "@/lib/sintomas";

type Passo = "oque" | "forca" | "desde" | "conferir" | "pronto";

const NUMERO: Partial<Record<Passo, number>> = { oque: 1, forca: 2, desde: 3 };
const ANTERIOR: Partial<Record<Passo, Passo>> = { forca: "oque", desde: "forca", conferir: "desde" };

const cartao = "flex scroll-mt-16 flex-col gap-3 rounded-2xl border-2 border-line bg-card p-4";
const pular = "min-h-11 self-center px-3 text-base text-subtle underline underline-offset-4 hover:text-ink";
const voltarEstilo =
  "-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-lg px-2 text-base font-medium text-ink hover:bg-panel";
const escolha = "min-h-14 rounded-xl border-2 border-line bg-card px-3 text-lg font-semibold text-ink hover:bg-panel";

export function SintomaNovo({ idosoId, nome, onSalvo }: { idosoId: string; nome: string; onSalvo: () => void }) {
  const [passo, setPasso] = useState<Passo>("oque");
  const [oque, setOque] = useState("");
  const [forca, setForca] = useState<number | null>(null);
  const [duracao, setDuracao] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [mudou, setMudou] = useState(false);
  const topo = useRef<HTMLDivElement>(null);
  const membership = useRole();
  const quemCuida = membership?.role === "cuidador";
  // alguém da família cuidando hoje continua sendo da família: o aviso vai aos outros
  const daFamilia = !quemCuida || !!membership?.modoCuidar;

  // A cada pergunta a tela vai até ela. Ao abrir, não mexe.
  useEffect(() => {
    if (mudou) topo.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [passo, mudou]);

  function ir(p: Passo) {
    setMudou(true);
    setErro(null);
    setPasso(p);
  }

  const forte = forca !== null && forca >= 4;

  async function salvar() {
    setSalvando(true);
    setErro(null);
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();
    const { error } = await supabase.from("sintoma").insert({
      idoso_id: idosoId,
      autor_id: auth.user?.id,
      descricao: oque.trim(),
      gravidade: forca,
      duracao_declarada: duracao,
    });
    setSalvando(false);
    if (error) {
      setErro("Não consegui guardar. Confira a internet e tente de novo.");
      return;
    }
    window.dispatchEvent(new Event("guardiao:alertas"));
    onSalvo();
    ir("pronto");
  }

  function recomecar() {
    setOque("");
    setForca(null);
    setDuracao(null);
    ir("oque");
  }

  if (passo === "pronto") {
    return (
      <div ref={topo} className={cartao} role="status">
        <p className="text-2xl font-semibold text-success">✓ Pronto, guardado</p>
        <p className="text-lg text-ink">
          {daFamilia ? "Se houver outros familiares, eles são avisados." : "A família foi avisada."} O aviso aparece quando abrirem o aplicativo.
        </p>
        {forte && <Urgencia />}
        <Link href="/painel" className="flex min-h-16 items-center justify-center rounded-lg bg-primary text-xl font-medium text-white">
          {quemCuida ? "Voltar para Hoje" : "Voltar ao painel"}
        </Link>
        <Button onClick={recomecar} className="h-14 text-lg">Anotar outro sintoma</Button>
      </div>
    );
  }

  const anterior = ANTERIOR[passo];
  const linha = (rotulo: string, valor: string | null) => (
    <div className="rounded-xl bg-panel px-3 py-2">
      <p className="text-sm text-subtle">{rotulo}</p>
      <p className="whitespace-pre-wrap text-lg text-ink">{valor || "Não respondido"}</p>
    </div>
  );

  return (
    <div ref={topo} className={cartao}>
      <div className="flex items-center justify-between gap-2">
        {anterior ? (
          <button type="button" disabled={salvando} onClick={() => ir(anterior)} className={voltarEstilo}>
            <span aria-hidden>←</span> Voltar
          </button>
        ) : (
          <Link href="/painel" className={voltarEstilo}>
            <span aria-hidden>←</span> Voltar
          </Link>
        )}
        {NUMERO[passo] && <p className="text-base text-subtle">Pergunta {NUMERO[passo]} de 3</p>}
      </div>

      {passo === "oque" && (
        <>
          <label className="flex flex-col gap-3 text-2xl font-bold leading-tight text-ink">
            O que {nome} está sentindo?
            <textarea
              value={oque}
              maxLength={500}
              rows={3}
              onChange={(e) => setOque(e.target.value)}
              className="w-full rounded-lg border border-line bg-card p-3 text-lg font-normal text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </label>
          <p className="text-base text-subtle">Dá para falar pelo microfone do teclado.</p>
          <Button variant="primary" disabled={!oque.trim()} onClick={() => ir("forca")} className="h-16 text-xl">
            Continuar
          </Button>
        </>
      )}

      {passo === "forca" && (
        <>
          <p className="text-2xl font-bold leading-tight text-ink">Está forte?</p>
          {FORCAS.map((f) => (
            <button
              key={f.valor}
              type="button"
              onClick={() => {
                setForca(f.valor);
                ir("desde");
              }}
              className={escolha}
            >
              {f.rotulo}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setForca(null);
              ir("desde");
            }}
            className={pular}
          >
            Não sei
          </button>
        </>
      )}

      {passo === "desde" && (
        <>
          {forte && <Urgencia />}
          <p className="text-2xl font-bold leading-tight text-ink">Há quanto tempo?</p>
          {DURACOES.map((d) => (
            <button
              key={d.valor}
              type="button"
              onClick={() => {
                setDuracao(d.valor);
                ir("conferir");
              }}
              className={escolha}
            >
              {d.rotulo}
            </button>
          ))}
          <button
            type="button"
            onClick={() => {
              setDuracao(null);
              ir("conferir");
            }}
            className={pular}
          >
            Não sei
          </button>
        </>
      )}

      {passo === "conferir" && (
        <>
          <p className="text-2xl font-bold text-ink">Confira e salve</p>
          {linha("O que está sentindo", oque.trim())}
          {linha("Força", rotuloForca(forca))}
          {linha("Há quanto tempo", rotuloDuracao(duracao))}
          <p className="text-base text-subtle">
            Quando você salvar, {daFamilia ? "os outros familiares são avisados" : "a família é avisada"}.
          </p>
          {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
          <Button variant="primary" disabled={salvando} onClick={salvar} className="h-16 text-xl">
            {salvando ? "Salvando..." : "Salvar"}
          </Button>
        </>
      )}
    </div>
  );
}
