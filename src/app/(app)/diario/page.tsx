"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button, Card, Field } from "@/components/ui";
import {
  humorDaEntrada,
  prepararFotoDoDia,
  queixaDaEntrada,
  subirFotoDoDia,
  type LigadosAEntrada,
} from "@/lib/diario";
import { ContarODia } from "@/components/contar-o-dia";
import { Recolhido } from "@/components/recolhido";
import { hojeBR, horaBR } from "@/lib/medicacao";

type Entrada = {
  id: string;
  data: string;
  alimentacao: string | null;
  ocorrencias: string | null;
  sono: string | null;
  foto_url: string | null;
  legenda: string | null;
  autor_id: string | null;
} & LigadosAEntrada;

function dataHora(iso: string) {
  const d = new Date(iso);
  return d.toLocaleString("pt-BR", {
    day: "2-digit",
    month: "long",
    hour: "2-digit",
    minute: "2-digit",
  });
}

export default function DiarioPage() {
  const supabase = createClient();
  const membership = useRole();
  const idosoId = membership?.idosoId;

  const [carregando, setCarregando] = useState(true);
  const [entradas, setEntradas] = useState<Entrada[]>([]);
  const [eu, setEu] = useState("");
  const [fotos, setFotos] = useState<Record<string, string>>({});

  const [alimentacao, setAlimentacao] = useState("");
  const [ocorrencias, setOcorrencias] = useState("");
  const [sono, setSono] = useState("");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [enviadas, setEnviadas] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const carregar = useCallback(async () => {
    if (!idosoId) {
      setCarregando(false);
      return;
    }
    const { data } = await supabase
      .from("entrada_diario")
      .select("id, data, alimentacao, ocorrencias, sono, foto_url, legenda, autor_id, humor(humor, deleted_at), sintoma(descricao, deleted_at)")
      .eq("idoso_id", idosoId)
      .is("deleted_at", null)
      .order("data", { ascending: false })
      .limit(60);
    const lista = (data ?? []) as Entrada[];
    const { data: auth } = await supabase.auth.getUser();
    setEu(auth.user?.id ?? "");
    setEntradas(lista);

    // URLs assinadas para as fotos (bucket privado).
    const comFoto = lista.filter((e) => e.foto_url);
    if (comFoto.length > 0) {
      const mapa: Record<string, string> = {};
      await Promise.all(
        comFoto.map(async (e) => {
          const { data: assinada } = await supabase.storage
            .from("diario")
            .createSignedUrl(e.foto_url as string, 3600);
          if (assinada?.signedUrl) mapa[e.id] = assinada.signedUrl;
        }),
      );
      setFotos(mapa);
    } else {
      setFotos({});
    }
    setCarregando(false);
  }, [supabase, idosoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!idosoId) return;
    if (!alimentacao.trim() && !ocorrencias.trim() && !sono.trim() && !arquivo) {
      setErro("Escreva algo ou anexe uma foto antes de salvar.");
      return;
    }
    setErro(null);
    setSalvando(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    let caminho: string | null = null;
    if (arquivo) {
      const foto = await prepararFotoDoDia(arquivo);
      caminho = foto ? await subirFotoDoDia(supabase, idosoId, foto) : null;
      if (!caminho) {
        setErro(foto ? "Não consegui subir a foto. Tente de novo." : "Não consegui abrir essa foto. Escolha outra.");
        setSalvando(false);
        return;
      }
    }

    const { error } = await supabase.from("entrada_diario").insert({
      idoso_id: idosoId,
      autor_id: user!.id,
      alimentacao: alimentacao.trim() || null,
      ocorrencias: ocorrencias.trim() || null,
      sono: sono.trim() || null,
      foto_url: caminho,
    });
    if (error) {
      setErro(error.message);
      setSalvando(false);
      return;
    }
    setAlimentacao("");
    setOcorrencias("");
    setSono("");
    setArquivo(null);
    setEnviadas((n) => n + 1);
    setSalvando(false);
    await carregar();
  }

  async function remover(entrada: Entrada) {
    const junto = entrada.foto_url ? " A foto sai junto." : "";
    if (!window.confirm(`Remover o registro de ${dataHora(entrada.data)}? Ele some para todos.${junto}`)) return;
    const { error } = await supabase
      .from("entrada_diario")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", entrada.id);
    if (error) window.alert("Não consegui remover. Confira a internet e tente de novo.");
    await carregar();
  }

  if (!membership) {
    return (
      <p className="text-sm text-subtle">
        Crie o perfil do idoso primeiro para usar o diário.
      </p>
    );
  }

  const fotosDeHoje = entradas.filter((e) => e.foto_url && hojeBR(new Date(e.data)) === hojeBR());

  // Quem cuida responde uma pergunta por vez; a família escreve no formulário.
  const cuidador = membership.role === "cuidador";

  const registros = (
      <div className="flex flex-col gap-3">
        {!cuidador && <h2 className="text-sm font-medium text-ink">Registros recentes</h2>}
        {carregando && <p className="text-sm text-subtle">Carregando...</p>}
        {!carregando && entradas.length === 0 && (
          <p className="text-sm text-subtle">Nenhuma entrada ainda.</p>
        )}
        {entradas.map((e) => (
          <Card key={e.id} className="flex flex-col gap-2">
            <div className="flex items-center justify-between">
              <span className="text-xs text-subtle">{dataHora(e.data)}</span>
              {(membership.admin || e.autor_id === eu) && (
                <Button variant="ghost" onClick={() => remover(e)} className="h-9 px-2 text-xs">
                  Remover
                </Button>
              )}
            </div>
            {humorDaEntrada(e) && (
              <p className="text-sm text-ink">
                <span className="text-subtle">Como estava: </span>
                {humorDaEntrada(e)}
              </p>
            )}
            {queixaDaEntrada(e) && (
              <p className="text-sm font-medium text-warn">
                <span className="text-subtle">Queixa: </span>
                {queixaDaEntrada(e)}
              </p>
            )}
            {e.alimentacao && (
              <p className="text-sm text-ink">
                <span className="text-subtle">Alimentação: </span>
                {e.alimentacao}
              </p>
            )}
            {e.sono && (
              <p className="text-sm text-ink">
                <span className="text-subtle">Sono: </span>
                {e.sono}
              </p>
            )}
            {e.ocorrencias && (
              <p className="text-sm text-ink">
                <span className="text-subtle">Ocorrências: </span>
                {e.ocorrencias}
              </p>
            )}
            {e.foto_url && fotos[e.id] && (
              // eslint-disable-next-line @next/next/no-img-element
              <img
                src={fotos[e.id]}
                alt={e.legenda || "Foto do dia"}
                className="mt-1 max-h-64 w-fit rounded-lg border border-line object-cover"
              />
            )}
            {e.legenda && <p className="text-sm text-ink">{e.legenda}</p>}
          </Card>
        ))}
      </div>
  );

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <div>
        <h1 className="text-2xl font-semibold text-ink">
          {cuidador ? "Contar como foi o dia" : "Diário do cuidador"}
        </h1>
        {!cuidador && (
          <p className="text-sm text-subtle">
            Como foi o dia de {membership.idosoNome}: alimentação, ocorrências e uma
            foto, se quiser. Cada registro guarda quem escreveu e quando.
          </p>
        )}
      </div>

      {cuidador && idosoId ? (
        carregando ? null : (
        <ContarODia
          idosoId={idosoId}
          nome={membership.idosoNome ?? "a pessoa"}
          temFotoHoje={fotosDeHoje.length > 0}
          fotosDeHoje={fotosDeHoje.flatMap((e) => (fotos[e.id] ? [{ id: e.id, url: fotos[e.id] }] : []))}
          onSalvo={carregar}
        />
        )
      ) : (
      <Card className="flex flex-col gap-4">
        <h2 className="text-sm font-medium text-ink">Nova entrada</h2>
        <form onSubmit={salvar} className="flex flex-col gap-3">
          <Field label="Alimentação">
            <textarea
              value={alimentacao}
              onChange={(e) => setAlimentacao(e.target.value)}
              placeholder="O que comeu, como foi o apetite..."
              rows={2}
              className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </Field>
          <Field label="Sono">
            <textarea
              value={sono}
              onChange={(e) => setSono(e.target.value)}
              placeholder="Como dormiu, se acordou à noite..."
              rows={2}
              className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </Field>
          <Field label="Ocorrências">
            <textarea
              value={ocorrencias}
              onChange={(e) => setOcorrencias(e.target.value)}
              placeholder="Quedas, visitas, qualquer coisa que valha registrar..."
              rows={3}
              className="w-full rounded-lg border border-line bg-card px-3 py-2 text-sm text-ink placeholder:text-subtle focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-primary/40"
            />
          </Field>
          {fotosDeHoje.length > 0 && (
            <div className="flex flex-col gap-2 rounded-lg bg-success/10 p-3">
              <p className="text-sm font-medium text-success">
                ✓ {fotosDeHoje.length === 1 ? "A foto de hoje já foi guardada" : `${fotosDeHoje.length} fotos de hoje já foram guardadas`}
              </p>
              <ul className="flex flex-wrap gap-2">
                {fotosDeHoje.map((e) => (
                  <li key={e.id} className="flex w-24 flex-col gap-1">
                    {fotos[e.id] && (
                      // eslint-disable-next-line @next/next/no-img-element
                      <img src={fotos[e.id]} alt={e.legenda || "Foto de hoje"} className="h-24 w-24 rounded-lg border border-line object-cover" />
                    )}
                    <span className="text-xs text-subtle">às {horaBR(new Date(e.data))}</span>
                  </li>
                ))}
              </ul>
            </div>
          )}
          <Field label={fotosDeHoje.length > 0 ? "Outra foto (opcional)" : "Foto (opcional)"}>
            <input
              key={enviadas}
              type="file"
              accept="image/*"
              onChange={(e) => setArquivo(e.target.files?.[0] ?? null)}
              className="text-sm text-subtle file:mr-3 file:rounded-lg file:border file:border-line file:bg-panel file:px-3 file:py-2 file:text-sm file:text-ink"
            />
          </Field>
          {erro && <p className="text-sm text-danger">{erro}</p>}
          <Button variant="primary" type="submit" disabled={salvando}>
            {salvando ? "Salvando..." : "Salvar entrada"}
          </Button>
        </form>
      </Card>
      )}

      {cuidador ? <Recolhido rotulo="Ver o que já foi registrado">{registros}</Recolhido> : registros}
    </div>
  );
}
