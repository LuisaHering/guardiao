"use client";

// "Para conferir", na Visão 360: o que duas pessoas registraram e não coincide, com "Já
// conferi" e os registros originais. Se um deles for removido, a divergência sai sozinha.

import { useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";
import { jaConferida, lerRegistro, paraConferir, registrosDa, type Divergencia, type TipoDeRegistro } from "@/lib/divergencias";
import { quandoFoi } from "@/lib/novidades";
import { hojeBR } from "@/lib/medicacao";
import { dataBR } from "@/lib/data-br";

export type Conferencia = {
  id: string;
  registros: string[];
  tema: string;
  nota: string | null;
  conferido_em: string;
  quem: string;
};

type Original = { texto: string; quando: string | null };

const ORIGEM: Record<TipoDeRegistro, { nome: string; tabela: string; colunas: string; tela: string; link: string }> = {
  sintoma: { nome: "Sintoma", tabela: "sintoma", colunas: "id, data, deleted_at, descricao", tela: "/sintomas", link: "Abrir Sintomas" },
  diario: { nome: "Diário", tabela: "entrada_diario", colunas: "id, data, deleted_at, alimentacao, sono, ocorrencias", tela: "/diario", link: "Abrir o Diário" },
  humor: { nome: "Como estava", tabela: "humor", colunas: "id, data, deleted_at, humor", tela: "/diario", link: "Abrir o Diário" },
  consulta: { nome: "Consulta", tabela: "consulta", colunas: "id, data, deleted_at, medico, especialidade, resumo", tela: "/consultas", link: "Abrir Consultas" },
};

type Linha = Record<string, string | null>;

function textoDe(tipo: TipoDeRegistro, l: Linha): string {
  if (tipo === "sintoma") return l.descricao ?? "";
  if (tipo === "humor") return l.humor ?? "";
  if (tipo === "consulta") return [[l.medico, l.especialidade].filter(Boolean).join(", "), l.resumo].filter(Boolean).join(": ");
  return [l.alimentacao && `Alimentação: ${l.alimentacao}`, l.sono && `Sono: ${l.sono}`, l.ocorrencias && `Ocorrências: ${l.ocorrencias}`]
    .filter(Boolean)
    .join(" · ");
}

export function useDivergencias(idosoId: string | undefined, divergencias: Divergencia[]) {
  const [dados, setDados] = useState<{ conferencias: Conferencia[]; originais: Record<string, Original>; removidos: Set<string> } | null>(null);
  const [falhou, setFalhou] = useState(false);
  const [versao, setVersao] = useState(0);
  const citados = [...new Set(divergencias.flatMap((d) => d.relatos.map((r) => r.registro ?? "")).filter(Boolean))].sort().join(",");

  useEffect(() => {
    if (!idosoId) return;
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const { data: linhas, error } = await supabase
        .from("divergencia_conferida")
        .select("id, registros, tema, nota, conferido_em, conferido_por")
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("conferido_em", { ascending: false })
        .limit(100);
      const autores = [...new Set((linhas ?? []).map((l) => l.conferido_por as string))];
      const { data: us } = autores.length ? await supabase.from("usuario").select("id, nome").in("id", autores) : { data: [] };
      const nomes = new Map((us ?? []).map((u) => [u.id as string, (u.nome as string) || "Alguém"]));

      const originais: Record<string, Original> = {};
      const removidos = new Set<string>();
      const registros = citados ? citados.split(",") : [];
      await Promise.all(
        (Object.keys(ORIGEM) as TipoDeRegistro[]).map(async (tipo) => {
          const ids = registros.flatMap((r) => {
            const lido = lerRegistro(r);
            return lido?.tipo === tipo ? [lido.id] : [];
          });
          if (!ids.length) return;
          const { data, error: falha } = await supabase.from(ORIGEM[tipo].tabela).select(ORIGEM[tipo].colunas).in("id", ids);
          // sem conseguir ler, não se conclui que foi removido
          if (falha) return;
          const achados = new Map(((data ?? []) as unknown as Linha[]).map((l) => [l.id as string, l]));
          for (const id of ids) {
            const linha = achados.get(id);
            if (!linha || linha.deleted_at) removidos.add(`${tipo}:${id}`);
            else originais[`${tipo}:${id}`] = { texto: textoDe(tipo, linha), quando: linha.data };
          }
        }),
      );

      if (cancelado) return;
      setFalhou(!!error);
      setDados({
        conferencias: (linhas ?? []).map((l) => ({
          id: l.id as string,
          registros: l.registros as string[],
          tema: l.tema as string,
          nota: (l.nota as string | null) ?? null,
          conferido_em: l.conferido_em as string,
          quem: nomes.get(l.conferido_por as string) ?? "Alguém",
        })),
        originais,
        removidos,
      });
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, citados, versao]);

  return {
    /** null enquanto carrega: nada aparece para sumir em seguida */
    pendentes: dados ? paraConferir(divergencias, dados.conferencias, dados.removidos) : null,
    conferencias: dados?.conferencias ?? [],
    originais: dados?.originais ?? {},
    falhou,
    async conferir(d: Divergencia, nota: string): Promise<string | null> {
      const { error } = await createClient()
        .from("divergencia_conferida")
        .insert({ idoso_id: idosoId, registros: registrosDa(d), tema: d.tema.slice(0, 300), nota: nota.trim() || null });
      if (error) return "Não consegui guardar. Confira a internet e tente de novo.";
      setVersao((v) => v + 1);
      return null;
    },
    async voltar(id: string): Promise<string | null> {
      const { error } = await createClient().from("divergencia_conferida").update({ deleted_at: new Date().toISOString() }).eq("id", id);
      if (error) return "Não consegui desfazer. Tente de novo.";
      setVersao((v) => v + 1);
      return null;
    },
    /** já conferidas que ainda aparecem no texto da visão atual */
    foiConferida: (d: Divergencia) => !!dados && !!jaConferida(d, dados.conferencias),
  };
}

type Estado = ReturnType<typeof useDivergencias>;

function UmaDivergencia({ d, estado }: { d: Divergencia; estado: Estado }) {
  const [conferindo, setConferindo] = useState(false);
  const [vendo, setVendo] = useState(false);
  const [nota, setNota] = useState("");
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  async function salvar() {
    setSalvando(true);
    setErro(await estado.conferir(d, nota));
    setSalvando(false);
  }

  return (
    <div className="flex flex-col gap-2 border-t border-line pt-3 first:border-0 first:pt-0">
      <p className="text-sm text-subtle">{d.tema}</p>
      {d.relatos.map((r, i) => (
        <p key={i} className="text-base text-ink">
          <span className="font-semibold">{r.quem}:</span> {r.relato}
          {r.data && <span className="text-sm text-subtle"> ({dataBR(r.data)})</span>}
        </p>
      ))}

      {conferindo ? (
        <div className="flex flex-col gap-2">
          <label className="flex flex-col gap-1 text-sm text-subtle">
            O que aconteceu? (se quiser)
            <textarea
              value={nota}
              onChange={(e) => setNota(e.target.value)}
              maxLength={500}
              rows={3}
              className="w-full rounded-lg border border-line bg-card p-3 text-base text-ink focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </label>
          {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
          <Button variant="primary" disabled={salvando} onClick={salvar} className="h-12 text-base">
            {salvando ? "Salvando..." : "Salvar como conferido"}
          </Button>
          <button type="button" disabled={salvando} onClick={() => setConferindo(false)} className="min-h-11 self-center px-3 text-sm text-subtle underline underline-offset-4">
            Cancelar
          </button>
        </div>
      ) : (
        <>
          <button type="button" onClick={() => setConferindo(true)} className="min-h-12 rounded-lg bg-primary-soft text-base font-semibold text-primary">
            Já conferi
          </button>
          <button type="button" aria-expanded={vendo} onClick={() => setVendo((v) => !v)} className="min-h-11 self-center px-3 text-sm font-medium text-primary underline underline-offset-4">
            {vendo ? "Esconder os registros" : "Ver os registros"}
          </button>
        </>
      )}

      {vendo && !conferindo && (
        <div className="flex flex-col gap-2">
          {d.relatos.map((r, i) => {
            const lido = r.registro ? lerRegistro(r.registro) : null;
            const original = r.registro ? estado.originais[r.registro] : undefined;
            if (!lido || !original) return null;
            return (
              <div key={i} className="rounded-lg bg-panel p-3">
                <p className="text-xs text-subtle">
                  {ORIGEM[lido.tipo].nome} de {r.quem}
                  {original.quando ? ` · ${quandoFoi(original.quando, hojeBR())}` : ""}
                </p>
                <p className="text-sm text-ink">{original.texto}</p>
                <Link href={ORIGEM[lido.tipo].tela} className="inline-flex min-h-9 items-center text-sm font-medium text-primary underline underline-offset-4">
                  {ORIGEM[lido.tipo].link}
                </Link>
              </div>
            );
          })}
          {d.relatos.every((r) => !r.registro) && (
            <p className="text-sm text-subtle">
              Esta visão é antiga e não guarda quais foram os registros. Procure no{" "}
              <Link href="/diario" className="text-primary underline">Diário</Link> e em{" "}
              <Link href="/sintomas" className="text-primary underline">Sintomas</Link>.
            </p>
          )}
          <p className="text-xs text-subtle">Se um registro estiver errado, quem escreveu ou o administrador pode removê-lo, e este aviso sai sozinho.</p>
        </div>
      )}
    </div>
  );
}

export function ParaConferir({ estado }: { estado: Estado }) {
  const pendentes = estado.pendentes ?? [];
  return (
    <>
      {estado.falhou && <p className="text-sm text-danger" role="alert">Não consegui ver o que já foi conferido. Confira a internet.</p>}
      {pendentes.length > 0 && (
        <section className="flex flex-col gap-3 rounded-2xl border-2 border-warn/60 bg-card p-4" aria-label="Para conferir">
          <div>
            <h2 className="text-lg font-semibold text-warn">Para conferir</h2>
            <p className="text-sm text-subtle">Os relatos não coincidem. O sistema não decide quem tem razão.</p>
          </div>
          {pendentes.map((d) => (
            <UmaDivergencia key={registrosDa(d).join("|")} d={d} estado={estado} />
          ))}
        </section>
      )}
    </>
  );
}

export function JaConferidas({ estado }: { estado: Estado }) {
  const [erro, setErro] = useState<string | null>(null);
  return (
    <>
      {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
      {estado.conferencias.map((c) => (
        <div key={c.id} className="flex flex-col gap-0.5 border-t border-line pt-3 first:border-0 first:pt-0">
          <p className="text-sm font-medium text-ink">{c.tema}</p>
          <p className="text-xs text-subtle">Conferida por {c.quem}, {quandoFoi(c.conferido_em, hojeBR())}</p>
          {c.nota && <p className="text-sm text-ink">{c.nota}</p>}
          <button type="button" onClick={async () => setErro(await estado.voltar(c.id))} className="min-h-11 w-fit text-sm text-primary underline underline-offset-4">
            Voltar para conferir
          </button>
        </div>
      ))}
    </>
  );
}
