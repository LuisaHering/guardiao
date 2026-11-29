"use client";

import { useCallback, useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button, Card } from "@/components/ui";
import { humorDaEntrada, queixaDaEntrada, type LigadosAEntrada } from "@/lib/diario";
import { ContarODia } from "@/components/contar-o-dia";
import { FotoDoDia } from "@/components/foto-do-dia";
import { Recolhido } from "@/components/recolhido";
import { hojeBR } from "@/lib/medicacao";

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

  // As perguntas são as mesmas para todos. Para quem cuida, o que já foi registrado fica fechado.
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
        <h1 className="text-2xl font-semibold text-ink">{cuidador ? "Contar como foi o dia" : "Diário"}</h1>
        {!cuidador && (
          <p className="text-sm text-subtle">
            Como foi o dia de {membership.idosoNome}. Cada registro guarda quem escreveu e quando.
          </p>
        )}
      </div>

      {idosoId && !carregando && (
        <ContarODia
          idosoId={idosoId}
          nome={membership.idosoNome ?? "a pessoa"}
          temFotoHoje={fotosDeHoje.length > 0}
          fotosDeHoje={fotosDeHoje.flatMap((e) => (fotos[e.id] ? [{ id: e.id, url: fotos[e.id] }] : []))}
          onSalvo={carregar}
        />
      )}

      {/* Com foto no dia, a pergunta da foto não aparece: aqui dá para guardar outra. */}
      {idosoId && !carregando && fotosDeHoje.length > 0 && (
        <FotoDoDia idosoId={idosoId} nome={membership.idosoNome ?? "a pessoa"} recarga={entradas.length} noDiario aoGuardar={carregar} />
      )}

      {cuidador ? <Recolhido rotulo="Ver o que já foi registrado">{registros}</Recolhido> : registros}
    </div>
  );
}
