"use client";

// "Conferir os valores": a família confere, com o arquivo à mão, o que a IA leu de um
// resultado já enviado. O envio é pelo "+ Adicionar" em Exames.

import { useEffect, useState, useRef } from "react";
import Link from "next/link";
import { useRouter } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Badge, Button, Card, Field, Input } from "@/components/ui";
import { extensaoDoArquivo, reduzirParaIA } from "@/lib/imagem";
import { numeroDoTexto as num, resolver } from "@/lib/analitos";
import { AVISO_PLANO_GRATIS, NOME_PROVEDOR } from "@/lib/ai/nome-provedor";
import { IACarregando } from "@/components/ia-carregando";
import { DestinoDoItem } from "@/components/destino-do-item";
import { PapelAMao, VerPapel } from "@/components/ver-papel";
import type { ExameExtraido } from "@/lib/ai/schemas";
import { encerrarExame } from "@/lib/pedidos-exame";

type Analito = {
  id: string;
  nome_canonico: string;
  unidade_canonica: string | null;
};

type Linha = {
  nome: string;
  valor: string;
  unidade: string;
  refMin: string;
  refMax: string;
  analitoId: string | null;
  comoNovo?: boolean;
  /** o usuario mexeu em algo que veio da IA */
  editado: boolean;
};

function fmt(n: number | null | undefined) {
  if (n === null || n === undefined) return "-";
  return n.toLocaleString("pt-BR", { maximumFractionDigits: 2 });
}

export default function ExamesPage() {
  const supabase = createClient();
  const membership = useRole();
  const idosoId = membership?.idosoId;

  const router = useRouter();
  const [analitos, setAnalitos] = useState<Analito[]>([]);

  const [arquivo, setArquivo] = useState<File | null>(null);
  const [lendo, setLendo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [salvando, setSalvando] = useState(false);

  const [revisao, setRevisao] = useState<{
    tipo: string;
    laboratorio: string;
    data: string;
    legivel: boolean;
    linhas: Linha[];
  } | null>(null);

  // Vindo de um pedido: carrega o resultado enviado. A leitura só começa no botão desta tela.
  const cuidador = membership?.role === "cuidador";
  const pedidoDeOrigem = useRef<string | null>(null);
  const [voltaAoPedido, setVoltaAoPedido] = useState<string | null>(null);
  useEffect(() => {
    const parametros = new URLSearchParams(window.location.search);
    const id = parametros.get("documento");
    pedidoDeOrigem.current = parametros.get("pedido");
    // Sem um resultado para conferir, esta tela não tem o que fazer.
    if (!id || cuidador) {
      router.replace("/pedidos");
      return;
    }
    let cancelado = false;
    (async () => {
      const cliente = createClient();
      const { data: d } = await cliente.from("documento").select("nome, arquivo_url, tipo").eq("id", id).maybeSingle();
      if (!d) {
        setErro("Não encontrei este resultado. Volte para Exames.");
        return;
      }
      const { data: conteudo, error } = await cliente.storage.from("documentos").download(d.arquivo_url as string);
      if (cancelado) return;
      setVoltaAoPedido(parametros.get("pedido"));
      if (error || !conteudo) {
        setErro("Não consegui abrir o resultado enviado.");
        return;
      }
      const extensao = (d.arquivo_url as string).split(".").pop() ?? "jpg";
      setArquivo(new File([conteudo], `${d.nome}.${extensao}`, { type: (d.tipo as string) || conteudo.type }));
    })();
    return () => {
      cancelado = true;
    };
  }, [cuidador, router]);

  async function ler() {
    if (!arquivo || !idosoId) return;
    setErro(null);
    setLendo(true);
    setRevisao(null);
    try {
      const enviado = await reduzirParaIA(arquivo);
      const form = new FormData();
      form.append("idosoId", idosoId);
      form.append("arquivo", enviado, arquivo.type === "application/pdf" ? "exame.pdf" : "exame.jpg");
      const resp = await fetch("/api/ia/exame", { method: "POST", body: form });
      const json = await resp.json();
      if (!resp.ok) {
        setErro(json.erro ?? "Não consegui ler o exame.");
        setLendo(false);
        return;
      }
      const e = json.exame as ExameExtraido;
      setAnalitos(json.analitos as Analito[]);
      setRevisao({
        tipo: e.tipo ?? "",
        laboratorio: e.laboratorio ?? "",
        data: e.data ?? "",
        legivel: e.legivel,
        linhas: e.resultados.map((r) => ({
          nome: r.nome,
          valor: String(r.valor),
          unidade: r.unidade ?? "",
          refMin: r.ref_min === null ? "" : String(r.ref_min),
          refMax: r.ref_max === null ? "" : String(r.ref_max),
          analitoId: r.analito_id,
          editado: false,
        })),
      });
    } catch {
      setErro("Sem conexão com o servidor. Tente de novo.");
    }
    setLendo(false);
  }

  function mudar(i: number, parcial: Partial<Linha>) {
    setRevisao((r) =>
      r
        ? {
            ...r,
            linhas: r.linhas.map((l, j) => {
              if (j !== i) return l;
              const nova = { ...l, ...parcial, editado: true };
              // Mudou o nome: o casamento sugerido pela IA deixa de valer.
              if (parcial.nome !== undefined) {
                nova.analitoId = null;
                nova.comoNovo = false;
              }
              return nova;
            }),
          }
        : r,
    );
  }

  function remover(i: number) {
    setRevisao((r) => (r ? { ...r, linhas: r.linhas.filter((_, j) => j !== i) } : r));
  }

  async function confirmar() {
    if (!revisao || !arquivo || !idosoId) return;
    const calc = revisao.linhas.map((l) => ({ l, r: resolver(l, analitos) }));
    if (calc.length === 0) {
      setErro("Não há resultados para confirmar.");
      return;
    }
    if (calc.some((c) => c.r.erro)) {
      setErro("Ainda há linhas com problema. Corrija ou remova antes de confirmar.");
      return;
    }
    if (!revisao.data) {
      setErro("Informe a data da coleta.");
      return;
    }
    setErro(null);
    setSalvando(true);

    const caminho = `${idosoId}/${crypto.randomUUID()}.${extensaoDoArquivo(arquivo)}`;
    const { error: upErro } = await supabase.storage
      .from("exames")
      .upload(caminho, arquivo, { upsert: false, contentType: arquivo.type || undefined });
    if (upErro) {
      setErro(`Não consegui guardar o documento: ${upErro.message}`);
      setSalvando(false);
      return;
    }

    const payload = calc.map(({ l, r }) => ({
      analito_id: r.alvo?.id ?? null,
      nome: l.nome.trim(),
      valor: r.valorFinal,
      unidade: r.unidadeFinal || null,
      valor_original: r.convertido ? num(l.valor) : null,
      unidade_original: r.convertido ? l.unidade.trim() : null,
      convertido: r.convertido,
      ref_min: r.refMinFinal,
      ref_max: r.refMaxFinal,
      corrigido_manualmente: l.editado,
    }));

    const { error } = await supabase.rpc("confirmar_exame", {
      p_idoso: idosoId,
      p_tipo: revisao.tipo.trim() || null,
      p_laboratorio: revisao.laboratorio.trim() || null,
      p_data: new Date(`${revisao.data}T12:00:00`).toISOString(),
      p_arquivo_url: caminho,
      p_resultados: payload,
    });
    if (error) {
      setErro(error.message);
      setSalvando(false);
      return;
    }

    if (pedidoDeOrigem.current) {
      const falha = await encerrarExame(supabase, pedidoDeOrigem.current, false, caminho);
      if (falha) {
        setRevisao(null);
        setSalvando(false);
        setErro("Os valores foram salvos, mas o exame continua em andamento. Conclua em Exames.");
        return;
      }
    }

    router.push("/pedidos");
  }

  if (!membership) {
    return (
      <p className="text-sm text-subtle">
        Crie o perfil do idoso primeiro para ver os exames.
      </p>
    );
  }

  if (cuidador) return null;

  const calculadas = revisao?.linhas.map((l) => resolver(l, analitos)) ?? [];
  const temErro = calculadas.some((c) => c.erro);

  return (
    <div className="mx-auto flex max-w-3xl flex-col gap-6">
      <div>
        <Link href="/pedidos" className="mb-2 inline-flex h-10 items-center gap-2 rounded-lg border border-line bg-card px-3 text-sm font-medium text-ink hover:bg-panel">
          <span aria-hidden>←</span> Exames
        </Link>
        <h1 className="text-2xl font-semibold text-ink">Conferir os valores</h1>
        <p className="text-sm text-subtle">A IA lê o arquivo, e você confere com o papel ao lado.</p>
      </div>

      <Card className="flex flex-col gap-3">
        <PapelAMao arquivo={arquivo}>
          <VerPapel rotulo="Abrir o resultado" />
        </PapelAMao>
        {!arquivo && !erro && <p className="text-sm text-subtle">Abrindo o arquivo...</p>}
        {erro && !revisao && <p className="text-sm text-danger" role="alert">{erro}</p>}
        <Button variant="primary" onClick={ler} disabled={!arquivo || lendo} className="self-start">
          {lendo ? "Lendo o exame..." : revisao ? "Ler de novo" : "Ler os valores"}
        </Button>
        {lendo && <IACarregando rotulo="Lendo o exame..." />}
        {voltaAoPedido && (
          <Link href={`/pedidos?abrir=${voltaAoPedido}`} className="self-start text-sm text-primary underline underline-offset-4">
            É um laudo, sem números? Marque isso na tela do exame
          </Link>
        )}
        <p className="text-xs text-subtle">
          O arquivo é enviado à {NOME_PROVEDOR} para a leitura. Os valores só entram depois que você confirmar.
          {AVISO_PLANO_GRATIS}
        </p>
      </Card>

      {revisao && (
        <Card className="flex flex-col gap-4 border-primary/40">
          <h2 className="text-sm font-medium text-ink">
            Confira contra o documento ({revisao.linhas.length}{" "}
            {revisao.linhas.length === 1 ? "resultado" : "resultados"})
          </h2>
          {!revisao.legivel && (
            <p className="rounded-lg bg-warn/10 p-3 text-sm text-warn">
              A leitura não teve certeza de tudo. Confira com atenção cada linha.
            </p>
          )}

          <div className="grid gap-3 sm:grid-cols-3">
            <Field label="Tipo de exame">
              <Input value={revisao.tipo} onChange={(e) => setRevisao({ ...revisao, tipo: e.target.value })} />
            </Field>
            <Field label="Laboratório">
              <Input
                value={revisao.laboratorio}
                onChange={(e) => setRevisao({ ...revisao, laboratorio: e.target.value })}
              />
            </Field>
            <Field label="Data da coleta">
              <Input
                type="date"
                value={revisao.data}
                onChange={(e) => setRevisao({ ...revisao, data: e.target.value })}
              />
            </Field>
          </div>

          <div className="flex flex-col">
            {revisao.linhas.map((l, i) => {
              const c = calculadas[i];
              return (
                <div key={i} className="flex flex-col gap-2 border-t border-line py-3">
                  <div className="grid gap-2 sm:grid-cols-[2fr_1fr_1fr_1fr_1fr]">
                    <Input value={l.nome} onChange={(e) => mudar(i, { nome: e.target.value })} placeholder="Exame" />
                    <Input value={l.valor} onChange={(e) => mudar(i, { valor: e.target.value })} placeholder="Valor" inputMode="decimal" />
                    <Input value={l.unidade} onChange={(e) => mudar(i, { unidade: e.target.value })} placeholder="Unidade" />
                    <Input value={l.refMin} onChange={(e) => mudar(i, { refMin: e.target.value })} placeholder="Ref. min" inputMode="decimal" />
                    <Input value={l.refMax} onChange={(e) => mudar(i, { refMax: e.target.value })} placeholder="Ref. max" inputMode="decimal" />
                  </div>
                  <div className="flex flex-wrap items-center justify-between gap-2">
                    <div className="flex flex-wrap items-center gap-2">
                      {c.erro && <span className="text-xs text-danger">{c.erro}</span>}
                      {c.convertido && !c.erro && (
                        <Badge tone="warn">
                          convertido: {fmt(num(l.valor))} {l.unidade} → {fmt(c.valorFinal)} {c.unidadeFinal}
                        </Badge>
                      )}
                    </div>
                    <Button variant="ghost" onClick={() => remover(i)} className="h-7 px-2 text-xs">
                      Remover linha
                    </Button>
                  </div>
                  <DestinoDoItem
                    linha={l}
                    destino={c.alvo}
                    comErro={!!c.erro}
                    analitos={analitos}
                    onEscolher={(analitoId, comoNovo) =>
                      // Escolher o gráfico não é corrigir o valor: não marca a linha como editada.
                      setRevisao((r) =>
                        r ? { ...r, linhas: r.linhas.map((x, j) => (j === i ? { ...x, analitoId, comoNovo } : x)) } : r,
                      )
                    }
                  />
                </div>
              );
            })}
          </div>

          {erro && <p className="text-sm text-danger">{erro}</p>}
          <div className="flex gap-2">
            <Button variant="primary" onClick={confirmar} disabled={salvando || temErro || revisao.linhas.length === 0}>
              {salvando ? "Guardando..." : "Está tudo certo, guardar"}
            </Button>
            <Button variant="ghost" onClick={() => setRevisao(null)} disabled={salvando}>
              Descartar
            </Button>
          </div>
        </Card>
      )}
    </div>
  );
}
