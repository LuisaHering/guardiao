"use client";

// "O mesmo item aparece duas vezes?": junta dois nomes da mesma unidade em um gráfico só.
// Fica em Tendências, que é onde a repetição aparece. Cada junção pode ser desfeita.

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, Card } from "@/components/ui";
import { normalizarUnidade, type AnalitoConhecido } from "@/lib/analitos";

type Props = {
  idosoId: string;
  analitos: AnalitoConhecido[];
  /** depois de juntar ou desfazer: `mostrar` é o item cujo gráfico deve aparecer */
  onMudou: (mostrar: string) => void | Promise<void>;
};

type Fusao = {
  id: string;
  feito_em: string;
  origem_id: string;
  origem: { nome_canonico: string } | null;
  destino: { nome_canonico: string } | null;
};

const comUnidade = (a: AnalitoConhecido) => `${a.nome_canonico}${a.unidade_canonica ? ` (${a.unidade_canonica})` : ""}`;
const lista = "h-11 w-full rounded-lg border border-line bg-card px-2 text-base text-ink";

export function JuntarNomes({ idosoId, analitos, onMudou }: Props) {
  const [fusoes, setFusoes] = useState<Fusao[]>([]);
  const [versao, setVersao] = useState(0);
  const [juntou, setJuntou] = useState(false);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data } = await createClient()
        .from("analito_fusao")
        .select("id, feito_em, origem_id, origem:origem_id(nome_canonico), destino:destino_id(nome_canonico)")
        .eq("idoso_id", idosoId)
        .is("desfeito_em", null)
        .order("feito_em", { ascending: false });
      if (!cancelado) setFusoes((data ?? []) as unknown as Fusao[]);
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, versao]);

  const [aberto, setAberto] = useState(false);
  const [fica, setFica] = useState("");
  const [some, setSome] = useState("");
  const [quantos, setQuantos] = useState<{ de: string; n: number } | null>(null);
  const [juntando, setJuntando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const escolhido = analitos.find((a) => a.id === fica);
  const sumindo = analitos.find((a) => a.id === some);
  const outros = escolhido
    ? analitos.filter((a) => a.id !== fica && normalizarUnidade(a.unidade_canonica) === normalizarUnidade(escolhido.unidade_canonica))
    : [];

  // Quantos resultados mudam de gráfico, para a pessoa saber antes.
  useEffect(() => {
    if (!some) return;
    let cancelado = false;
    createClient()
      .from("exame_resultado")
      .select("id, exame:exame_id(deleted_at)")
      .eq("analito_id", some)
      .then(({ data }) => {
        if (cancelado) return;
        const vivos = ((data ?? []) as unknown as { exame: { deleted_at: string | null } | null }[]).filter(
          (r) => r.exame && !r.exame.deleted_at,
        );
        setQuantos({ de: some, n: vivos.length });
      });
    return () => {
      cancelado = true;
    };
  }, [some]);

  async function juntar() {
    setJuntando(true);
    setErro(null);
    const { error } = await createClient().rpc("fundir_analitos", { p_origem: some, p_destino: fica });
    setJuntando(false);
    if (error) {
      setErro("Não consegui juntar. Confira a internet e tente de novo.");
      return;
    }
    const ficou = fica;
    setAberto(false);
    setFica("");
    setSome("");
    setJuntou(true);
    setVersao((v) => v + 1);
    await onMudou(ficou);
  }

  const lista_de_juncoes = (
    <Juncoes
      fusoes={fusoes}
      onDesfeita={async (volta) => {
        setJuntou(false);
        setVersao((v) => v + 1);
        await onMudou(volta);
      }}
    />
  );

  if (!aberto) {
    if (analitos.length < 2 && fusoes.length === 0) return null;
    return (
      <div className="flex flex-col gap-3 border-t border-line pt-4">
        {juntou && (
          <p className="text-base font-medium text-success" role="status">✓ Juntei. Se não era isso, dá para desfazer abaixo.</p>
        )}
        {analitos.length >= 2 && (
          <div className="flex flex-wrap items-center justify-between gap-3">
            <p className="text-base text-ink">O mesmo item aparece duas vezes?</p>
            <Button className="h-11 text-base" onClick={() => { setJuntou(false); setAberto(true); }}>Juntar</Button>
          </div>
        )}
        {lista_de_juncoes}
      </div>
    );
  }

  const n = quantos && quantos.de === some ? quantos.n : null;

  return (
    <Card className="flex flex-col gap-3">
      <h2 className="text-lg font-semibold text-ink">Juntar nomes repetidos</h2>
      <p className="text-sm text-subtle">
        Acontece quando os laboratórios escrevem o mesmo item de jeitos diferentes. Nomes parecidos podem ser exames
        diferentes: na dúvida, não junte.
      </p>
      <label className="flex flex-col gap-1 text-sm text-subtle">
        Nome que fica
        <select
          value={fica}
          onChange={(e) => {
            setFica(e.target.value);
            setSome("");
            setErro(null);
          }}
          className={lista}
        >
          <option value="">Escolha...</option>
          {analitos.map((a) => (
            <option key={a.id} value={a.id}>{comUnidade(a)}</option>
          ))}
        </select>
      </label>
      {escolhido && outros.length === 0 && (
        <p className="rounded-lg bg-panel p-3 text-sm text-subtle">Não há outro nome com essa unidade para juntar.</p>
      )}
      {outros.length > 0 && (
        <label className="flex flex-col gap-1 text-sm text-subtle">
          Nome que é a mesma coisa
          <select value={some} onChange={(e) => setSome(e.target.value)} className={lista}>
            <option value="">Escolha...</option>
            {outros.map((a) => (
              <option key={a.id} value={a.id}>{comUnidade(a)}</option>
            ))}
          </select>
        </label>
      )}
      {sumindo && escolhido && (
        <p className="text-sm font-medium text-warn">
          {n === null
            ? "Contando os resultados..."
            : `${n} ${n === 1 ? "resultado" : "resultados"} de "${sumindo.nome_canonico}" ${n === 1 ? "passa" : "passam"} a aparecer como "${escolhido.nome_canonico}". `}
          Os dois viram um gráfico só. Dá para desfazer depois, aqui mesmo.
        </p>
      )}
      {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
      <div className="flex gap-2">
        <Button variant="primary" disabled={!sumindo || n === null || juntando} onClick={juntar} className="h-11 text-base">
          {juntando ? "Juntando..." : "Juntar"}
        </Button>
        <Button
          variant="ghost"
          disabled={juntando}
          onClick={() => {
            setAberto(false);
            setFica("");
            setSome("");
          }}
          className="h-11 text-base"
        >
          Cancelar
        </Button>
      </div>
    </Card>
  );
}

/** As junções que ainda valem, cada uma com o seu "Desfazer". */
function Juncoes({ fusoes, onDesfeita }: { fusoes: Fusao[]; onDesfeita: (voltouId: string) => void }) {
  const [perguntando, setPerguntando] = useState<string | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<{ id: string; texto: string } | null>(null);

  if (!fusoes.length) return null;

  async function desfazer(f: Fusao) {
    setOcupado(true);
    setErro(null);
    const { error } = await createClient().rpc("desfazer_fusao", { p_fusao: f.id });
    setOcupado(false);
    if (error) {
      // O banco responde com frases prontas (P0001); o resto é falha técnica.
      setErro({ id: f.id, texto: error.code === "P0001" ? error.message : "Não consegui desfazer. Confira a internet." });
      return;
    }
    setPerguntando(null);
    onDesfeita(f.origem_id);
  }

  return (
    <div className="flex flex-col gap-2">
      <h3 className="text-sm font-semibold text-subtle">Nomes juntados</h3>
      {fusoes.map((f) => {
        const antigo = f.origem?.nome_canonico ?? "um item";
        const ficou = f.destino?.nome_canonico ?? "outro";
        return (
          <div key={f.id} className="flex flex-col gap-2 rounded-xl bg-panel p-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <p className="min-w-0 text-base text-ink">
                &quot;{antigo}&quot; entrou em &quot;{ficou}&quot;
                <span className="block text-sm text-subtle">
                  {new Date(f.feito_em).toLocaleString("pt-BR", { day: "2-digit", month: "2-digit", hour: "2-digit", minute: "2-digit" })}
                </span>
              </p>
              {perguntando !== f.id && (
                <Button className="h-11 text-base" onClick={() => { setErro(null); setPerguntando(f.id); }}>Desfazer</Button>
              )}
            </div>
            {perguntando === f.id && (
              <>
                <p className="text-sm text-ink">
                  Os resultados voltam para o gráfico &quot;{antigo}&quot;. O que foi guardado depois da junção continua em
                  &quot;{ficou}&quot;.
                </p>
                {erro?.id === f.id && <p className="text-sm text-danger" role="alert">{erro.texto}</p>}
                <div className="flex gap-2">
                  <Button variant="primary" disabled={ocupado} onClick={() => desfazer(f)} className="h-11 text-base">
                    {ocupado ? "Desfazendo..." : "Sim, desfazer"}
                  </Button>
                  <Button variant="ghost" disabled={ocupado} onClick={() => setPerguntando(null)} className="h-11 text-base">
                    Voltar
                  </Button>
                </div>
              </>
            )}
          </div>
        );
      })}
    </div>
  );
}
