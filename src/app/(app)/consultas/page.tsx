"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { useRole } from "@/lib/role-context";
import { Button, Card, Field, Input } from "@/components/ui";
import { ConsultaCuidadora } from "@/components/consulta-cuidadora";
import { ConsultaProxima } from "@/components/consulta-proxima";
import { ConsultaAnterior, quemAtendeu, type Consulta } from "@/components/consulta-anterior";

/** Quantas consultas anteriores aparecem antes de "Ver mais". */
const PRIMEIRAS = 3;

// Limite de arquivo do plano gratuito do Storage.
const LIMITE_AUDIO = 50 * 1024 * 1024;

function agoraLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

function extensaoDe(tipo: string, nome?: string) {
  if (nome && nome.includes(".")) return nome.split(".").pop()!.toLowerCase();
  if (tipo.includes("mp4")) return "m4a";
  if (tipo.includes("ogg")) return "ogg";
  if (tipo.includes("mpeg")) return "mp3";
  return "webm";
}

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

  const [data, setData] = useState(agoraLocal());
  const [medico, setMedico] = useState("");
  const [especialidade, setEspecialidade] = useState("");
  const [audio, setAudio] = useState<Blob | null>(null);
  const [audioNome, setAudioNome] = useState<string | undefined>();
  const [gravando, setGravando] = useState(false);
  const [segundos, setSegundos] = useState(0);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // o formulário de uma consulta que já aconteceu só abre quando pedido
  const [registrando, setRegistrando] = useState(false);
  const [todas, setTodas] = useState(false);

  const gravador = useRef<MediaRecorder | null>(null);
  const pedacos = useRef<Blob[]>([]);
  const relogio = useRef<ReturnType<typeof setInterval> | null>(null);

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

  useEffect(
    () => () => {
      if (relogio.current) clearInterval(relogio.current);
      gravador.current?.stream.getTracks().forEach((t) => t.stop());
    },
    [],
  );

  async function iniciarGravacao() {
    setErro(null);
    if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === "undefined") {
      setErro("Este navegador não grava áudio. Envie um arquivo de áudio no lugar.");
      return;
    }
    try {
      const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
      const rec = new MediaRecorder(stream);
      pedacos.current = [];
      rec.ondataavailable = (e) => {
        if (e.data.size > 0) pedacos.current.push(e.data);
      };
      rec.onstop = () => {
        const blob = new Blob(pedacos.current, { type: rec.mimeType || "audio/webm" });
        setAudio(blob);
        setAudioNome(undefined);
        stream.getTracks().forEach((t) => t.stop());
      };
      rec.start();
      gravador.current = rec;
      setSegundos(0);
      setGravando(true);
      relogio.current = setInterval(() => setSegundos((s) => s + 1), 1000);
    } catch {
      setErro("Não consegui acessar o microfone. Libere a permissão no navegador.");
    }
  }

  function pararGravacao() {
    gravador.current?.stop();
    if (relogio.current) clearInterval(relogio.current);
    setGravando(false);
  }

  function escolherArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    setAudio(f);
    setAudioNome(f.name);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    if (!idosoId) return;
    setErro(null);
    if (audio && audio.size > LIMITE_AUDIO) {
      setErro("O áudio passa de 50 MB. Grave em partes ou comprima o arquivo.");
      return;
    }
    setSalvando(true);
    const {
      data: { user },
    } = await supabase.auth.getUser();

    let caminho: string | null = null;
    if (audio) {
      caminho = `${idosoId}/${crypto.randomUUID()}.${extensaoDe(audio.type, audioNome)}`;
      const { error: upErro } = await supabase.storage
        .from("consultas")
        .upload(caminho, audio, { upsert: false, contentType: audio.type || undefined });
      if (upErro) {
        setErro(`Não consegui subir o áudio: ${upErro.message}`);
        setSalvando(false);
        return;
      }
    }

    const { error } = await supabase.from("consulta").insert({
      idoso_id: idosoId,
      autor_id: user!.id,
      data: new Date(data).toISOString(),
      medico: medico.trim() || null,
      especialidade: especialidade.trim() || null,
      audio_url: caminho,
      status_processamento: "pendente",
    });
    if (error) {
      setErro(error.message);
      setSalvando(false);
      return;
    }
    setMedico("");
    setEspecialidade("");
    setData(agoraLocal());
    setAudio(null);
    setAudioNome(undefined);
    setSalvando(false);
    setRegistrando(false);
    await carregar();
  }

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

  const mmss = `${String(Math.floor(segundos / 60)).padStart(2, "0")}:${String(segundos % 60).padStart(2, "0")}`;

  if (registrando) {
    return (
      <div className="mx-auto flex max-w-2xl flex-col gap-4">
        <h1 className="text-2xl font-semibold text-ink">Consultas</h1>
        <Card className="flex flex-col gap-4">
          <button
            type="button"
            // sair no meio de uma gravação perderia o áudio
            disabled={gravando || salvando}
            onClick={() => setRegistrando(false)}
            className="-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-lg px-2 text-base font-medium text-ink hover:bg-panel disabled:opacity-50"
          >
            <span aria-hidden>←</span> Voltar
          </button>
          <h2 className="text-lg font-semibold text-ink">Registrar consulta que já foi</h2>
          <form onSubmit={salvar} className="flex flex-col gap-3">
            <div className="grid gap-3 sm:grid-cols-3">
              <Field label="Data e hora">
                <Input
                  type="datetime-local"
                  value={data}
                  onChange={(e) => setData(e.target.value)}
                  required
                />
              </Field>
              <Field label="Médico">
                <Input
                  value={medico}
                  onChange={(e) => setMedico(e.target.value)}
                  placeholder="Nome"
                />
              </Field>
              <Field label="Especialidade">
                <Input
                  value={especialidade}
                  onChange={(e) => setEspecialidade(e.target.value)}
                  placeholder="Ex: cardiologia"
                />
              </Field>
            </div>

            <div className="flex flex-col gap-2">
              <p className="text-sm text-subtle">Áudio (opcional)</p>
              <div className="flex flex-wrap items-center gap-2">
                {!gravando ? (
                  <Button type="button" onClick={iniciarGravacao}>
                    Gravar agora
                  </Button>
                ) : (
                  <Button type="button" variant="primary" onClick={pararGravacao}>
                    Parar ({mmss})
                  </Button>
                )}
                <span className="text-xs text-subtle">ou</span>
                <input
                  type="file"
                  accept="audio/*"
                  onChange={escolherArquivo}
                  className="text-sm text-subtle file:mr-3 file:rounded-lg file:border file:border-line file:bg-panel file:px-3 file:py-2 file:text-sm file:text-ink"
                />
              </div>
              {audio && !gravando && (
                <p className="text-xs text-subtle">
                  Áudio pronto: {audioNome ?? "gravação"} (
                  {(audio.size / 1024 / 1024).toFixed(1)} MB).
                </p>
              )}
            </div>

            {erro && <p className="text-sm text-danger">{erro}</p>}
            <Button variant="primary" type="submit" disabled={salvando || gravando}>
              {salvando ? "Salvando..." : "Salvar consulta"}
            </Button>
          </form>
        </Card>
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
        <button
          type="button"
          onClick={() => {
            setErro(null);
            setData(agoraLocal());
            setRegistrando(true);
          }}
          className={botao}
        >
          Registrar consulta que já foi
        </button>
      </div>
    </div>
  );
}
