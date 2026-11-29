"use client";

// "Contar como foi o dia", igual para quem cuida e para a família: uma pergunta por tela,
// todas podem ser puladas. Quem está doente ou com dor ganha mais uma pergunta. A última é a
// foto, só quando ainda não há foto no dia.

import { useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";
import { useRole } from "@/lib/role-context";
import { estaMal, HUMORES, prepararFotoDoDia, subirFotoDoDia, textoDoHumor } from "@/lib/diario";
import { cn } from "@/lib/cn";

type Passo = "alimentacao" | "sono" | "humor" | "queixa" | "mais" | "foto" | "conferir" | "pronto";

const ordem = (humores: string[], pedirFoto: boolean): Passo[] => [
  "alimentacao",
  "sono",
  "humor",
  ...(estaMal(humores) ? (["queixa"] as const) : []),
  "mais",
  ...(pedirFoto ? (["foto"] as const) : []),
  "conferir",
];

/** O número que aparece na tela: a pergunta sobre a queixa faz parte da terceira. */
const NUMERO: Partial<Record<Passo, number>> = { alimentacao: 1, sono: 2, humor: 3, queixa: 3, mais: 4, foto: 5 };

const cartao = "flex scroll-mt-16 flex-col gap-3 rounded-2xl border-2 border-line bg-card p-4";
const pular = "min-h-11 self-center px-3 text-base text-subtle underline underline-offset-4 hover:text-ink";
const voltarEstilo =
  "-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-lg px-2 text-base font-medium text-ink hover:bg-panel";

export function Urgencia() {
  return (
    <p className="rounded-xl bg-danger/10 p-3 text-lg font-semibold text-danger">
      Se for grave,{" "}
      <a href="tel:192" className="underline underline-offset-4">
        ligue 192
      </a>
      .
    </p>
  );
}

type Props = {
  idosoId: string;
  nome: string;
  /** já há foto no dia (mesmo que a imagem ainda não tenha carregado) */
  temFotoHoje: boolean;
  /** o que já foi guardado hoje */
  fotosDeHoje: { id: string; url: string }[];
  onSalvo: () => void;
};

export function ContarODia({ idosoId, nome, temFotoHoje, fotosDeHoje, onSalvo }: Props) {
  const [passo, setPasso] = useState<Passo>("alimentacao");
  const [textos, setTextos] = useState({ alimentacao: "", sono: "", queixa: "", mais: "" });
  const [humores, setHumores] = useState<string[]>([]);
  const [foto, setFoto] = useState<{ conteudo: Blob; previa: string } | null>(null);
  const [abrindo, setAbrindo] = useState(false);
  const [lembretes, setLembretes] = useState<string[]>([]);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const topo = useRef<HTMLDivElement>(null);
  const [mudou, setMudou] = useState(false);
  const membership = useRole();
  const quemCuida = membership?.role === "cuidador";
  // O banco avisa só o administrador, e ninguém quando é ele quem registra. Vale o papel de
  // verdade: alguém da família cuidando hoje continua sendo da família.
  const adminDeVerdade = membership?.modoCuidar ? membership.modoCuidar.real.admin : !!membership?.admin;
  const avisado = adminDeVerdade ? null : quemCuida && !membership?.modoCuidar ? "família" : "administrador";

  // A cada pergunta a tela vai até ela. Ao abrir, não mexe.
  useEffect(() => {
    if (mudou) topo.current?.scrollIntoView({ behavior: "smooth", block: "start" });
  }, [passo, mudou]);

  // A prévia é um endereço temporário na memória do celular.
  useEffect(() => {
    if (!foto) return;
    return () => URL.revokeObjectURL(foto.previa);
  }, [foto]);

  // O que a pessoa cuidada não gosta que envolva foto aparece antes de fotografar.
  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data } = await createClient()
        .from("preferencia")
        .select("chave, valor")
        .eq("idoso_id", idosoId)
        .eq("categoria", "incomoda")
        .is("deleted_at", null)
        .or("chave.ilike.*foto*,valor.ilike.*foto*");
      if (!cancelado) setLembretes((data ?? []).map((p) => [p.chave, p.valor].filter(Boolean).join(": ")));
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  async function escolheuFoto(e: React.ChangeEvent<HTMLInputElement>) {
    const arquivo = e.target.files?.[0];
    e.target.value = ""; // permite escolher de novo
    if (!arquivo) return;
    setErro(null);
    setAbrindo(true);
    const pronta = await prepararFotoDoDia(arquivo);
    setAbrindo(false);
    if (!pronta) {
      setErro("Não consegui abrir essa foto. Tire outra.");
      return;
    }
    setFoto({ conteudo: pronta, previa: URL.createObjectURL(pronta) });
  }

  const pedirFoto = !temFotoHoje;
  const total = pedirFoto ? 5 : 4;

  function ir(p: Passo) {
    setMudou(true);
    setErro(null);
    setPasso(p);
  }
  const seguir = (lista = humores) => ir(ordem(lista, pedirFoto)[ordem(lista, pedirFoto).indexOf(passo) + 1]);
  const anterior = ordem(humores, pedirFoto)[ordem(humores, pedirFoto).indexOf(passo) - 1];

  const mal = estaMal(humores);
  const respondeu = !!(textos.alimentacao.trim() || textos.sono.trim() || textos.mais.trim() || humores.length);

  async function salvar() {
    if (!respondeu) {
      setErro(foto ? "Além da foto, responda pelo menos uma pergunta." : "Responda pelo menos uma pergunta antes de salvar.");
      return;
    }
    setSalvando(true);
    setErro(null);
    const supabase = createClient();
    let caminho: string | null = null;
    if (foto) {
      caminho = await subirFotoDoDia(supabase, idosoId, foto.conteudo);
      if (!caminho) {
        setErro("Não consegui subir a foto. Tente de novo.");
        setSalvando(false);
        return;
      }
    }
    const { error } = await supabase.rpc("registrar_dia", {
      p_idoso: idosoId,
      p_alimentacao: textos.alimentacao,
      p_sono: textos.sono,
      p_ocorrencias: textos.mais,
      p_humores: humores,
      p_queixa: mal ? textos.queixa : null,
      p_foto: caminho,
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
    setTextos({ alimentacao: "", sono: "", queixa: "", mais: "" });
    setHumores([]);
    setFoto(null);
    ir("alimentacao");
  }

  const campo = (chave: keyof typeof textos, pergunta: string, ajuda: string, maximo = 2000) => (
    <>
      <label className="flex flex-col gap-3 text-2xl font-bold leading-tight text-ink">
        {pergunta}
        <textarea
          value={textos[chave]}
          maxLength={maximo}
          rows={3}
          onChange={(e) => setTextos((t) => ({ ...t, [chave]: e.target.value }))}
          className="w-full rounded-lg border border-line bg-card p-3 text-lg font-normal text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        />
      </label>
      <p className="text-base text-subtle">{ajuda}</p>
    </>
  );

  const botoes = (aoPular: () => void) => (
    <>
      <Button variant="primary" onClick={() => seguir()} className="h-16 text-xl">Continuar</Button>
      <button type="button" onClick={aoPular} className={pular}>Pular</button>
    </>
  );
  const limparESeguir = (chave: keyof typeof textos) => () => {
    setTextos((t) => ({ ...t, [chave]: "" }));
    seguir();
  };
  const microfone = "Dá para falar pelo microfone do teclado.";

  if (passo === "pronto") {
    return (
      <div ref={topo} className={cartao} role="status">
        <p className="text-2xl font-semibold text-success">✓ Pronto, guardado</p>
        {mal && (
          <>
            {avisado && <p className="text-lg text-ink">{avisado === "família" ? "A família foi avisada." : "O administrador foi avisado."}</p>}
            <Urgencia />
          </>
        )}
        <Link href="/painel" className="flex min-h-16 items-center justify-center rounded-lg bg-primary text-xl font-medium text-white">
          {quemCuida ? "Voltar para Hoje" : "Voltar ao painel"}
        </Link>
        <Button onClick={recomecar} className="h-14 text-lg">Contar mais alguma coisa</Button>
      </div>
    );
  }

  const linha = (rotulo: string, valor: string) => (
    <div className="rounded-xl bg-panel px-3 py-2">
      <p className="text-sm text-subtle">{rotulo}</p>
      <p className="whitespace-pre-wrap text-lg text-ink">{valor.trim() || "Não respondido"}</p>
    </div>
  );

  return (
    <div className="flex flex-col gap-3">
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
          {NUMERO[passo] && <p className="text-base text-subtle">Pergunta {NUMERO[passo]} de {total}</p>}
        </div>

        {passo === "alimentacao" && (
          <>
            {campo("alimentacao", "Como foi a alimentação?", microfone)}
            {botoes(limparESeguir("alimentacao"))}
          </>
        )}

        {passo === "sono" && (
          <>
            {campo("sono", "Como dormiu?", microfone)}
            {botoes(limparESeguir("sono"))}
          </>
        )}

        {passo === "humor" && (
          <>
            <p className="text-2xl font-bold leading-tight text-ink">Como {nome} estava?</p>
            <p className="text-base text-subtle">Pode marcar mais de um.</p>
            <div className="grid grid-cols-2 gap-2">
              {HUMORES.map((h) => {
                const marcado = humores.includes(h.nome);
                return (
                  <button
                    key={h.nome}
                    type="button"
                    aria-pressed={marcado}
                    onClick={() => setHumores((l) => (marcado ? l.filter((x) => x !== h.nome) : [...l, h.nome]))}
                    className={cn(
                      "flex min-h-[84px] flex-col items-center justify-center rounded-xl border-2 px-1 text-lg font-semibold leading-tight",
                      marcado ? "border-primary bg-primary-soft text-primary" : "border-line bg-card text-ink",
                    )}
                  >
                    <span className="text-3xl" aria-hidden>{h.emoji}</span>
                    {h.nome}
                  </button>
                );
              })}
            </div>
            {botoes(() => {
              setHumores([]);
              seguir([]);
            })}
          </>
        )}

        {passo === "queixa" && (
          <>
            {campo("queixa", "O que está sentindo ou onde dói?", microfone, 500)}
            <Urgencia />
            {avisado && (
              <p className="text-base text-subtle">
                Quando você salvar, {avisado === "família" ? "a família é avisada" : "o administrador é avisado"}.
              </p>
            )}
            {botoes(limparESeguir("queixa"))}
          </>
        )}

        {passo === "mais" && (
          <>
            {campo("mais", "Aconteceu mais alguma coisa?", "Por exemplo: uma queda, uma visita.")}
            {botoes(limparESeguir("mais"))}
          </>
        )}

        {passo === "foto" && (
          <>
            <p className="text-2xl font-bold leading-tight text-ink">Tire uma foto de {nome}</p>
            {lembretes.length > 0 && (
              <p className="rounded-xl bg-warn/10 px-4 py-3 text-base text-ink">
                <span className="font-semibold text-warn">Lembre: </span>
                {lembretes.join(" · ")}
              </p>
            )}
            {foto && (
              // eslint-disable-next-line @next/next/no-img-element
              <img src={foto.previa} alt="Foto que você tirou" className="max-h-64 w-full rounded-xl object-contain" />
            )}
            {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
            {foto && <Button variant="primary" onClick={() => seguir()} className="h-16 text-xl">Continuar</Button>}
            <label
              className={cn(
                "flex cursor-pointer items-center justify-center rounded-lg px-3 text-center font-semibold",
                foto ? "min-h-14 border-2 border-line bg-card text-lg text-ink" : "min-h-16 bg-primary text-xl text-white",
                abrindo && "pointer-events-none opacity-60",
              )}
            >
              {/* quem cuida vai direto para a câmera; a família também pode usar uma foto já tirada */}
              {abrindo ? "Abrindo a foto..." : foto ? (quemCuida ? "Tirar outra" : "Trocar a foto") : quemCuida ? "Tirar foto" : "Tirar ou escolher foto"}
              <input type="file" accept="image/*" capture={quemCuida ? "environment" : undefined} className="sr-only" onChange={escolheuFoto} />
            </label>
            <button
              type="button"
              onClick={() => {
                setFoto(null);
                seguir();
              }}
              className={pular}
            >
              Pular
            </button>
          </>
        )}

        {passo === "conferir" && (
          <>
            <p className="text-2xl font-bold text-ink">Confira e salve</p>
            {linha("Alimentação", textos.alimentacao)}
            {linha("Sono", textos.sono)}
            {linha("Como estava", textoDoHumor(humores.join(", ")))}
            {mal && linha("O que está sentindo", textos.queixa)}
            {linha("Mais alguma coisa", textos.mais)}
            {foto ? (
              <div className="flex flex-col gap-2 rounded-xl bg-panel px-3 py-2">
                <p className="text-sm text-subtle">Foto</p>
                {/* eslint-disable-next-line @next/next/no-img-element */}
                <img src={foto.previa} alt="Foto que você tirou" className="h-28 w-28 rounded-lg border border-line object-cover" />
              </div>
            ) : temFotoHoje ? (
              <div className="flex flex-col gap-2 rounded-xl bg-success/10 p-3">
                <p className="text-base font-medium text-success">
                  ✓ {fotosDeHoje.length > 1 ? `${fotosDeHoje.length} fotos de hoje já foram guardadas` : "A foto de hoje já foi guardada"}
                </p>
                <div className="flex flex-wrap gap-2">
                  {fotosDeHoje.map((f) => (
                    // eslint-disable-next-line @next/next/no-img-element
                    <img key={f.id} src={f.url} alt="Foto de hoje" className="h-20 w-20 rounded-lg border border-line object-cover" />
                  ))}
                </div>
              </div>
            ) : (
              linha("Foto", "")
            )}
            {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
            <Button variant="primary" disabled={salvando} onClick={salvar} className="h-16 text-xl">
              {salvando ? "Salvando..." : "Salvar"}
            </Button>
          </>
        )}
      </div>
    </div>
  );
}
