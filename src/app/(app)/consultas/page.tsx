"use client";

import { useCallback, useEffect, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { ConsultaCuidadora } from "@/components/consulta-cuidadora";
import { useGravacao } from "@/components/gravacao";
import { RegistrarConsulta } from "@/components/registrar-consulta";
import { ConsultaProxima } from "@/components/consulta-proxima";
import { ConsultaAnterior, quemAtendeu, type Consulta } from "@/components/consulta-anterior";

/** Quantas consultas anteriores aparecem antes de "Ver mais". */
const PRIMEIRAS = 3;

/** Quem cuida tem uma tela própria, com dois botões; a família vê o que vem e o que já foi. */
export default function ConsultasPage() {
  const membership = useRole();
  return membership?.role === "cuidador" ? <ConsultaCuidadora /> : <ConsultasFamilia />;
}

function ConsultasFamilia() {
  const supabase = createClient();
  const membership = useRole();
  const idosoId = membership?.idosoId;

  const [carregando, setCarregando] = useState(true);
  const [consultas, setConsultas] = useState<Consulta[]>([]);
  const [audios, setAudios] = useState<Record<string, string>>({});

  const [todas, setTodas] = useState(false);
  // o formulário de uma consulta que já aconteceu só abre quando pedido (ou quando há uma
  // gravação dele em andamento ao voltar para esta tela)
  const gravacao = useGravacao();
  const [registrando, setRegistrando] = useState(() => gravacao.paraFormulario && gravacao.estado !== "parado");

  const carregar = useCallback(async () => {
    if (!idosoId) {
      setCarregando(false);
      return;
    }
    const { data: lista } = await supabase
      .from("consulta")
      .select(
        "id, data, medico, especialidade, audio_url, status_processamento, transcricao, resumo_json, retorno_em",
      )
      .eq("idoso_id", idosoId)
      .is("deleted_at", null)
      .order("data", { ascending: false })
      .limit(40);
    const cs = (lista ?? []) as Consulta[];
    setConsultas(cs);

    const mapa: Record<string, string> = {};
    await Promise.all(
      cs
        .filter((c) => c.audio_url)
        .map(async (c) => {
          const { data: assinada } = await supabase.storage
            .from("consultas")
            .createSignedUrl(c.audio_url as string, 3600);
          if (assinada?.signedUrl) mapa[c.id] = assinada.signedUrl;
        }),
    );
    setAudios(mapa);
    setCarregando(false);
  }, [supabase, idosoId]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function remover(id: string) {
    if (!window.confirm("Remover esta consulta? Ela sai da lista, com o áudio e o resumo.")) return;
    await supabase
      .from("consulta")
      .update({ deleted_at: new Date().toISOString() })
      .eq("id", id);
    await carregar();
  }

  if (!membership) {
    return (
      <p className="text-sm text-subtle">
        Crie o perfil do idoso primeiro para registrar consultas.
      </p>
    );
  }

  if (idosoId && (registrando || gravacao.formularioPedido)) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-2xl font-semibold text-ink">Consultas</h1>
        <RegistrarConsulta
          idosoId={idosoId}
          onSalva={carregar}
          onFechar={() => {
            setRegistrando(false);
            gravacao.pedirFormulario(false);
          }}
        />
      </div>
    );
  }

  const voltas = consultas.flatMap((c) => (c.retorno_em ? [{ consultaId: c.id, quem: quemAtendeu(c), dia: c.retorno_em }] : []));
  const visiveis = todas ? consultas : consultas.slice(0, PRIMEIRAS);
  const botao =
    "flex min-h-12 items-center justify-center rounded-lg border border-line bg-card px-4 text-center text-sm font-medium text-ink hover:bg-panel";

  return (
    <div className="mx-auto flex max-w-2xl flex-col gap-6">
      <h1 className="text-2xl font-semibold text-ink">Consultas</h1>

      {idosoId && <ConsultaProxima idosoId={idosoId} voltas={voltas} />}

      <div className="flex flex-col gap-3">
        <h2 className="text-lg font-semibold text-ink">Anteriores</h2>
        {carregando && <p className="text-sm text-subtle">Carregando...</p>}
        {!carregando && consultas.length === 0 && (
          <p className="text-sm text-subtle">Nenhuma consulta ainda.</p>
        )}
        {visiveis.map((c) => (
          <ConsultaAnterior
            key={c.id}
            c={c}
            audioUrl={audios[c.id]}
            onRemover={() => remover(c.id)}
            onAtualizar={carregar}
          />
        ))}
        {consultas.length > PRIMEIRAS && (
          <button type="button" onClick={() => setTodas((t) => !t)} className={botao}>
            {todas ? "Mostrar menos" : `Ver mais ${consultas.length - PRIMEIRAS}`}
          </button>
        )}
      </div>

      <div className="flex flex-col gap-2">
        <Link href="/consultas/marcar?novo=1" className={botao}>Anotar médico para marcar</Link>
        <button type="button" onClick={() => setRegistrando(true)} className={botao}>
          Registrar consulta que já foi
        </button>
      </div>
    </div>
  );
}
