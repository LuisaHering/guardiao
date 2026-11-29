"use client";

// Consultas para marcar: o mesmo caminho do exame, uma pergunta por vez.

import { useEffect, useState } from "react";
import Link from "next/link";
import { useSearchParams } from "next/navigation";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button, Input } from "@/components/ui";
import { Marcar } from "@/components/pedidos-exame";
import { Acao, BarraDeAcoes } from "@/components/barra-de-acoes";
import {
  anotarConsulta,
  apagarConsulta,
  COLUNAS_CONSULTA_MARCAR,
  consultaFeita,
  EVENTO_CONSULTAS_MARCAR,
  marcarConsulta,
  ordenarConsultas,
  situacaoDaConsulta,
  type ConsultaMarcar,
} from "@/lib/consultas-marcar";
import type { Tom } from "@/lib/pedidos-exame";
import { cn } from "@/lib/cn";

const COR: Record<Tom, string> = { perigo: "text-danger", alerta: "text-warn", normal: "text-subtle", feito: "text-success" };
const cartao = "flex flex-col gap-3 rounded-2xl border-2 border-line bg-card p-4";
const voltar = "-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-lg px-2 text-base font-medium text-ink hover:bg-panel";

export function useConsultasParaMarcar(idosoId: string) {
  const [consultas, setConsultas] = useState<ConsultaMarcar[] | null>(null);
  const [eu, setEu] = useState("");
  const [falhou, setFalhou] = useState(false);
  const [versao, setVersao] = useState(0);

  useEffect(() => {
    const atualizar = () => setVersao((v) => v + 1);
    window.addEventListener(EVENTO_CONSULTAS_MARCAR, atualizar);
    window.addEventListener("focus", atualizar);
    return () => {
      window.removeEventListener(EVENTO_CONSULTAS_MARCAR, atualizar);
      window.removeEventListener("focus", atualizar);
    };
  }, []);

  useEffect(() => {
    let cancelado = false;
    (async () => {
      const supabase = createClient();
      const [{ data, error }, { data: auth }] = await Promise.all([
        supabase.from("consulta_agendar").select(COLUNAS_CONSULTA_MARCAR).eq("idoso_id", idosoId).neq("status", "cancelada").limit(60),
        supabase.auth.getUser(),
      ]);
      if (cancelado) return;
      setFalhou(!!error);
      setEu(auth.user?.id ?? "");
      setConsultas(ordenarConsultas((data ?? []) as ConsultaMarcar[]));
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId, versao]);

  return { consultas, eu, falhou };
}

function Linha({ consulta, href }: { consulta: ConsultaMarcar; href: string }) {
  const s = situacaoDaConsulta(consulta);
  return (
    <Link
      href={href}
      className={cn(
        "flex min-h-[76px] w-full items-center gap-3 rounded-2xl border-2 px-4 py-3 text-left",
        s.tom === "perigo" ? "border-danger bg-danger/10" : consulta.status === "falta_marcar" ? "border-warn bg-card" : "border-line bg-card",
      )}
    >
      <span className="min-w-0 flex-1">
        <span className="block text-lg font-semibold leading-tight text-ink">{consulta.quem}</span>
        <span className={cn("block text-base font-medium", COR[s.tom])}>{s.texto}</span>
      </span>
      <span className="text-2xl text-subtle" aria-hidden>›</span>
    </Link>
  );
}

/** Em "Vamos ao médico" e em /consultas/marcar: o que está em aberto e o botão de anotar. */
export function ConsultasParaMarcar({ idosoId }: { idosoId: string }) {
  const { consultas, falhou } = useConsultasParaMarcar(idosoId);
  const abertas = (consultas ?? []).filter((c) => c.status !== "feita");
  return (
    <section className="flex flex-col gap-2" aria-label="Consultas para marcar">
      <h2 className="text-lg font-semibold text-ink">Consultas para marcar</h2>
      {falhou && <p className="text-base text-danger" role="alert">Não consegui carregar. Confira a internet.</p>}
      {consultas && !falhou && abertas.length === 0 && <p className="text-base text-subtle">Nenhuma esperando.</p>}
      {abertas.map((c) => (
        <Linha key={c.id} consulta={c} href={`/consultas/marcar?abrir=${c.id}`} />
      ))}
      <Link
        href="/consultas/marcar?novo=1"
        className="flex min-h-14 items-center justify-center rounded-2xl border-2 border-primary bg-card px-4 text-center text-lg font-semibold text-ink hover:bg-panel"
      >
        Anotar um médico para marcar
      </Link>
    </section>
  );
}

/** A página /consultas/marcar: anotar uma nova ou abrir uma que existe. */
export function TelaConsultaMarcar({ idosoId }: { idosoId: string }) {
  const busca = useSearchParams();
  const abrir = busca.get("abrir");
  const { consultas, eu } = useConsultasParaMarcar(idosoId);

  if (busca.get("novo")) return <Anotar idosoId={idosoId} />;
  if (!consultas) return <p className="text-base text-subtle">Carregando...</p>;
  const escolhida = consultas.find((c) => c.id === abrir);
  if (!escolhida) {
    return (
      <div className="flex flex-col gap-3">
        <Link href="/consultas" className={voltar}><span aria-hidden>←</span> Voltar</Link>
        <ConsultasParaMarcar idosoId={idosoId} />
      </div>
    );
  }
  return <Detalhe key={escolhida.id} consulta={escolhida} eu={eu} jaMarcando={!!busca.get("marcar")} />;
}

function Anotar({ idosoId }: { idosoId: string }) {
  const [quem, setQuem] = useState("");
  const [sugestoes, setSugestoes] = useState<string[]>([]);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const [anotado, setAnotado] = useState<string | null>(null);

  // Médicos de consultas anteriores viram botões.
  useEffect(() => {
    let cancelado = false;
    (async () => {
      const { data } = await createClient()
        .from("consulta")
        .select("medico, especialidade")
        .eq("idoso_id", idosoId)
        .is("deleted_at", null)
        .order("data", { ascending: false })
        .limit(30);
      if (cancelado) return;
      const nomes = (data ?? []).map((c) => [c.medico, c.especialidade].filter(Boolean).join(", ")).filter(Boolean);
      setSugestoes([...new Set(nomes)].slice(0, 4));
    })();
    return () => {
      cancelado = true;
    };
  }, [idosoId]);

  async function guardar(nome: string) {
    setOcupado(true);
    setErro(null);
    const falha = await anotarConsulta(createClient(), idosoId, nome);
    setOcupado(false);
    if (falha) setErro(falha);
    else setAnotado(nome);
  }

  if (anotado) {
    return (
      <div className={cartao} role="status">
        <p className="text-2xl font-semibold text-success">✓ Anotado</p>
        <p className="text-lg text-ink">Falta marcar: {anotado}</p>
        <Link href="/consultas" className="flex min-h-14 items-center justify-center rounded-lg bg-primary text-lg font-medium text-white">
          Pronto
        </Link>
      </div>
    );
  }

  return (
    <div className={cartao}>
      <Link href="/consultas" className={voltar}><span aria-hidden>←</span> Voltar</Link>
      <p className="text-2xl font-bold leading-tight text-ink">Qual médico falta marcar?</p>
      {sugestoes.map((s) => (
        <button
          key={s}
          type="button"
          disabled={ocupado}
          onClick={() => guardar(s)}
          className="min-h-14 rounded-xl border-2 border-line bg-card px-3 text-left text-lg font-semibold text-ink hover:bg-panel disabled:opacity-50"
        >
          {s}
        </button>
      ))}
      <label className="flex flex-col gap-1 text-base text-subtle">
        {sugestoes.length ? "Ou escreva outro" : "O nome ou a especialidade"}
        <Input value={quem} maxLength={160} onChange={(e) => setQuem(e.target.value)} placeholder="Ex: cardiologista" className="h-14 text-lg" />
      </label>
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}
      <Button variant="primary" disabled={ocupado || !quem.trim()} onClick={() => guardar(quem.trim())} className="h-16 text-xl">
        {ocupado ? "Anotando..." : "Anotar"}
      </Button>
    </div>
  );
}

function Detalhe({ consulta: c, eu, jaMarcando }: { consulta: ConsultaMarcar; eu: string; jaMarcando: boolean }) {
  const admin = !!useRole()?.admin;
  // quem chegou por um botão como "Já marquei" cai direto na pergunta do dia
  const [marcando, setMarcando] = useState(jaMarcando && c.status !== "feita");
  const [apagando, setApagando] = useState(false);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  const s = situacaoDaConsulta(c);

  async function fazer(acao: () => Promise<string | null>) {
    setOcupado(true);
    setErro(null);
    const falha = await acao();
    setOcupado(false);
    setErro(falha);
    return !falha;
  }

  return (
    <div className={cartao}>
      <Link href="/consultas" className={voltar}><span aria-hidden>←</span> Voltar</Link>
      <h1 className="text-2xl font-bold leading-tight text-ink">{c.quem}</h1>
      <p className={cn("text-lg font-semibold", COR[s.tom])}>{s.texto}</p>
      {c.local && <p className="text-base text-subtle">{c.local}</p>}
      {erro && <p className="text-base text-danger" role="alert">{erro}</p>}

      {marcando ? (
        <Marcar
          pedido={{ dia: c.dia, hora: c.hora, laboratorio: c.local }}
          pergunta="Quando é a consulta?"
          rotuloLocal="Onde é (se souber)"
          ocupado={ocupado}
          onCancelar={() => setMarcando(false)}
          podeSemDia={c.status === "falta_marcar"}
          onGuardar={async (dia, hora, local) => {
            if (await fazer(() => marcarConsulta(createClient(), c.id, dia, hora, local))) setMarcando(false);
          }}
        />
      ) : c.status === "falta_marcar" ? (
        <>
          <p className="text-xl font-bold text-ink">Já marcou esta consulta?</p>
          <Button variant="primary" disabled={ocupado} onClick={() => setMarcando(true)} className="h-16 text-xl">Sim, já marquei</Button>
        </>
      ) : c.status === "marcada" ? (
        <>
          <p className="text-xl font-bold text-ink">Já foi à consulta?</p>
          <Button variant="primary" disabled={ocupado} onClick={() => fazer(() => consultaFeita(createClient(), c.id))} className="h-16 text-xl">
            Sim, já foi
          </Button>
        </>
      ) : null}

      {!marcando && !apagando && (
        <BarraDeAcoes>
          {c.status === "marcada" && (
            <Acao icone="calendario" rotulo={c.dia ? "Mudar o dia" : "Dizer o dia"} disabled={ocupado} onClick={() => setMarcando(true)} />
          )}
          {(c.criado_por === eu || admin) && (
            <Acao icone="lixo" rotulo="Apagar" perigo disabled={ocupado} onClick={() => setApagando(true)} />
          )}
        </BarraDeAcoes>
      )}
      {apagando && (
        <div className="flex flex-col gap-2 rounded-xl border-2 border-danger/60 p-3">
          <p className="text-lg font-semibold text-ink">Apagar esta consulta? Ela some para todos.</p>
          <Button variant="primary" disabled={ocupado} onClick={() => setApagando(false)} className="h-14 text-lg">
            Não, deixar como está
          </Button>
          <Button disabled={ocupado} onClick={() => fazer(() => apagarConsulta(createClient(), c.id))} className="h-12 border-danger! text-base text-danger!">
            Sim, apagar
          </Button>
        </div>
      )}
    </div>
  );
}
