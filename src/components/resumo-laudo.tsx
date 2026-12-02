"use client";

// Resumo de um laudo escrito (ultrassom, raio-X). A IA só lê quando a família pede; a família
// confere com o laudo ao lado e guarda. O resumo guardado é um exame sem valores, então
// aparece onde os exames aparecem. Regras de quem pode o quê: função guardar_laudo, no banco.

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, Input } from "@/components/ui";
import { IACarregando } from "@/components/ia-carregando";
import { AVISO_PLANO_GRATIS, NOME_PROVEDOR } from "@/lib/ai/nome-provedor";
import { extensaoDoArquivo, reduzirParaIA } from "@/lib/imagem";
import { EVENTO_PEDIDOS, type PedidoExame } from "@/lib/pedidos-exame";
import { faltaNoResumo, limparAchados, MAX_ACHADOS, type ResumoDeLaudo } from "@/lib/laudo";
import { dataCurta } from "@/lib/tendencia";

/** O resumo guardado, como ele está no exame. */
export type LaudoGuardado = ResumoDeLaudo & { id: string; confirmado_por: string | null; confirmado_em: string | null };

export const COLUNAS_LAUDO = "id, tipo, data, laboratorio, achados, conclusao, confirmado_por, confirmado_em";

const caixa = "flex flex-col gap-3 rounded-2xl border-2 border-line bg-card p-4";

function useNome(id: string | null) {
  const [nome, setNome] = useState<string | null>(null);
  useEffect(() => {
    if (!id) return;
    let cancelado = false;
    (async () => {
      const { data } = await createClient().from("usuario").select("nome").eq("id", id).maybeSingle();
      if (!cancelado) setNome(((data?.nome as string) ?? "").trim().split(/\s+/)[0] || null);
    })();
    return () => {
      cancelado = true;
    };
  }, [id]);
  return nome;
}

/** Achados e conclusão, com quem conferiu. Igual para a família e para quem cuida. */
export function TextoDoLaudo({ laudo }: { laudo: LaudoGuardado }) {
  const quem = useNome(laudo.confirmado_por);
  const achados = limparAchados(laudo.achados);
  return (
    <div className="flex flex-col gap-2">
      {achados.length > 0 && (
        <ul className="flex list-disc flex-col gap-1 pl-5 text-base text-ink">
          {achados.map((a, i) => (
            <li key={i}>{a}</li>
          ))}
        </ul>
      )}
      {laudo.conclusao ? (
        <p className="text-base text-ink">
          <span className="font-semibold">Conclusão do laudo:</span> “{laudo.conclusao}”
        </p>
      ) : (
        <p className="text-sm text-subtle">O laudo não traz uma conclusão escrita.</p>
      )}
      <p className="text-sm text-subtle">
        Resumo feito pela IA e conferido por {quem ?? "alguém da família"}
        {laudo.confirmado_em ? ` em ${dataCurta(laudo.confirmado_em)}` : ""}. Não é diagnóstico: leve as dúvidas ao médico.
      </p>
    </div>
  );
}

type Rascunho = { tipo: string; data: string; laboratorio: string; achados: string[]; conclusao: string };

const doGuardado = (l: LaudoGuardado): Rascunho => ({
  tipo: l.tipo ?? "",
  data: l.data ? l.data.slice(0, 10) : "",
  laboratorio: l.laboratorio ?? "",
  achados: limparAchados(l.achados),
  conclusao: l.conclusao ?? "",
});

/**
 * Conferir e guardar. `arquivo`: o laudo original, para a cópia em Exames (só na primeira vez);
 * sem ele, é a correção de um resumo já guardado.
 */
export function EditorDoLaudo({
  idosoId,
  pedidoId,
  inicial,
  arquivo,
  verLaudo,
  onFim,
  onCancelar,
}: {
  idosoId: string;
  pedidoId: string;
  inicial: Rascunho;
  arquivo: File | null;
  verLaudo?: React.ReactNode;
  onFim: () => void;
  onCancelar: () => void;
}) {
  const [r, setR] = useState<Rascunho>({ ...inicial, achados: [...inicial.achados, "", "", ""].slice(0, MAX_ACHADOS) });
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const mudarAchado = (i: number, valor: string) =>
    setR((atual) => ({ ...atual, achados: atual.achados.map((a, j) => (j === i ? valor : a)) }));

  async function guardar() {
    const resumo = { ...r, achados: limparAchados(r.achados), conclusao: r.conclusao.trim() || null };
    const falta = faltaNoResumo(resumo);
    if (falta) {
      setErro(falta);
      return;
    }
    setOcupado(true);
    setErro(null);
    const supabase = createClient();
    let caminho: string | null = null;
    if (arquivo) {
      caminho = `${idosoId}/${crypto.randomUUID()}.${extensaoDoArquivo(arquivo)}`;
      const { error } = await supabase.storage.from("exames").upload(caminho, arquivo, { upsert: false, contentType: arquivo.type || undefined });
      if (error) {
        setOcupado(false);
        setErro("Não consegui guardar o laudo. Confira a internet e tente de novo.");
        return;
      }
    }
    const { error } = await supabase.rpc("guardar_laudo", {
      p_pedido: pedidoId,
      p_tipo: resumo.tipo.trim(),
      p_laboratorio: resumo.laboratorio.trim() || null,
      p_data: new Date(`${resumo.data}T12:00:00`).toISOString(),
      p_arquivo_url: caminho,
      p_achados: resumo.achados,
      p_conclusao: resumo.conclusao,
    });
    setOcupado(false);
    if (error) {
      setErro(error.message || "Não consegui guardar o resumo. Tente de novo.");
      return;
    }
    window.dispatchEvent(new Event(EVENTO_PEDIDOS));
    onFim();
  }

  return (
    <div className={caixa}>
      <p className="text-xl font-bold text-ink">Confira com o laudo</p>
      <p className="text-base text-subtle">
        A conclusão deve estar igual à do papel. Corrija o que estiver diferente antes de guardar.
      </p>
      {verLaudo}
      <label className="flex flex-col gap-1 text-base text-ink">
        Exame
        <Input value={r.tipo} onChange={(e) => setR({ ...r, tipo: e.target.value })} className="h-12 text-base" />
      </label>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="flex flex-col gap-1 text-base text-ink">
          Data do exame
          <Input type="date" value={r.data} onChange={(e) => setR({ ...r, data: e.target.value })} className="h-12 text-base" />
        </label>
        <label className="flex flex-col gap-1 text-base text-ink">
          Clínica ou laboratório
          <Input value={r.laboratorio} onChange={(e) => setR({ ...r, laboratorio: e.target.value })} className="h-12 text-base" />
        </label>
      </div>
      <fieldset className="flex flex-col gap-2">
        <legend className="pb-1 text-base text-ink">Achados principais (até {MAX_ACHADOS})</legend>
        {r.achados.map((a, i) => (
          <Input key={i} aria-label={`Achado ${i + 1}`} value={a} onChange={(e) => mudarAchado(i, e.target.value)} className="h-12 text-base" />
        ))}
      </fieldset>
      <label className="flex flex-col gap-1 text-base text-ink">
        Conclusão do laudo
        <textarea
          value={r.conclusao}
          onChange={(e) => setR({ ...r, conclusao: e.target.value })}
          rows={3}
          maxLength={2000}
          className="w-full rounded-lg border border-line bg-card px-3 py-2 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
        />
      </label>
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      <Button variant="primary" disabled={ocupado} onClick={guardar} className="h-14 text-lg">
        Está fiel ao laudo, guardar
      </Button>
      <Button disabled={ocupado} onClick={onCancelar} className="h-12 text-base">
        {arquivo ? "Descartar" : "Voltar sem mudar"}
      </Button>
    </div>
  );
}

/** Baixa o laudo enviado (o original, para a cópia; o reduzido vai à IA). */
async function baixarLaudo(documentoId: string): Promise<File | null> {
  const supabase = createClient();
  const { data: d } = await supabase.from("documento").select("nome, arquivo_url, tipo").eq("id", documentoId).maybeSingle();
  if (!d) return null;
  const { data: conteudo, error } = await supabase.storage.from("documentos").download(d.arquivo_url as string);
  if (error || !conteudo) return null;
  const extensao = (d.arquivo_url as string).split(".").pop() ?? "pdf";
  return new File([conteudo], `${d.nome}.${extensao}`, { type: (d.tipo as string) || conteudo.type });
}

/** Na tela de um resultado marcado como laudo: o resumo guardado, ou o "Resumir" da família. */
export function ResumoDoLaudo({
  idosoId,
  pedido,
  admin,
  daFamilia,
  verLaudo,
}: {
  idosoId: string;
  pedido: PedidoExame;
  admin: boolean;
  daFamilia: boolean;
  verLaudo?: React.ReactNode;
}) {
  const [guardado, setGuardado] = useState<LaudoGuardado | null | undefined>(pedido.exame_arquivo ? undefined : null);
  const [versao, setVersao] = useState(0);
  const [lendo, setLendo] = useState(false);
  const [lido, setLido] = useState<{ rascunho: Rascunho; arquivo: File } | null>(null);
  const [corrigindo, setCorrigindo] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  useEffect(() => {
    if (!pedido.exame_arquivo) return;
    let cancelado = false;
    (async () => {
      const { data } = await createClient()
        .from("exame")
        .select(COLUNAS_LAUDO)
        .eq("arquivo_url", pedido.exame_arquivo as string)
        .eq("laudo", true)
        .is("deleted_at", null)
        .maybeSingle();
      if (!cancelado) setGuardado((data as LaudoGuardado | null) ?? null);
    })();
    return () => {
      cancelado = true;
    };
  }, [pedido.exame_arquivo, versao]);

  async function resumir() {
    if (!pedido.resultado_documento_id) return;
    setErro(null);
    setLendo(true);
    try {
      const original = await baixarLaudo(pedido.resultado_documento_id);
      if (!original) {
        setErro("Não consegui abrir o laudo enviado.");
        setLendo(false);
        return;
      }
      const form = new FormData();
      form.append("idosoId", idosoId);
      form.append("arquivo", await reduzirParaIA(original), original.type === "application/pdf" ? "laudo.pdf" : "laudo.jpg");
      const resp = await fetch("/api/ia/laudo", { method: "POST", body: form });
      const json = await resp.json().catch(() => null);
      if (!resp.ok || !json?.laudo) {
        setErro(json?.erro ?? "Não consegui ler o laudo. Tente de novo.");
        setLendo(false);
        return;
      }
      const l = json.laudo as ResumoDeLaudo & { legivel: boolean };
      setLido({
        arquivo: original,
        rascunho: {
          tipo: l.tipo ?? "",
          data: l.data ?? "",
          laboratorio: l.laboratorio ?? "",
          achados: limparAchados(l.achados),
          conclusao: l.conclusao ?? "",
        },
      });
      if (!l.legivel) setErro("A IA disse que parte do laudo está difícil de ler. Confira com atenção.");
    } catch {
      setErro("Sem conexão com o servidor. Tente de novo.");
    }
    setLendo(false);
  }

  // Guardado: "carregando" até o pedido voltar com o arquivo do resumo (senão a oferta piscava).
  const fim = () => {
    setLido(null);
    setCorrigindo(false);
    setGuardado(undefined);
    setVersao((v) => v + 1);
  };

  if (guardado === undefined) return <p className="text-base text-subtle">Carregando o resumo do laudo...</p>;

  if (lido) {
    return (
      <>
        {erro && <p className="text-base text-warn" role="status">{erro}</p>}
        <EditorDoLaudo idosoId={idosoId} pedidoId={pedido.id} inicial={lido.rascunho} arquivo={lido.arquivo} verLaudo={verLaudo} onFim={fim} onCancelar={() => setLido(null)} />
      </>
    );
  }

  if (guardado && corrigindo) {
    return <EditorDoLaudo idosoId={idosoId} pedidoId={pedido.id} inicial={doGuardado(guardado)} arquivo={null} verLaudo={verLaudo} onFim={fim} onCancelar={() => setCorrigindo(false)} />;
  }

  if (guardado) {
    return (
      <div className={caixa}>
        <p className="text-xl font-bold text-ink">Resumo do laudo</p>
        <TextoDoLaudo laudo={guardado} />
        {admin && (
          <Button onClick={() => setCorrigindo(true)} className="h-12 w-fit text-base">
            Corrigir o resumo
          </Button>
        )}
      </div>
    );
  }

  if (!daFamilia) return null;

  return (
    <div className={caixa}>
      <p className="text-xl font-bold text-ink">Quer que a IA resuma o laudo?</p>
      <p className="text-base text-subtle">
        Ela copia a conclusão e escreve os achados principais em até três frases. Você confere com o laudo antes de guardar, e o
        resumo passa a aparecer em Exames, na linha do tempo e na Visão 360.
      </p>
      {lendo ? (
        <IACarregando rotulo="Lendo o laudo..." />
      ) : (
        <Button variant="primary" onClick={resumir} className="h-14 text-lg">
          Resumir o laudo
        </Button>
      )}
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      <p className="text-sm text-subtle">
        O laudo vai à {NOME_PROVEDOR} para a leitura. Nada é guardado sem a sua conferência.{AVISO_PLANO_GRATIS}
      </p>
    </div>
  );
}
