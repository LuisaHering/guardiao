"use client";

// "Registrar consulta que já foi", da família: dia, médico e, se quiser, o áudio. A gravação
// é a mesma de quem cuida (components/gravacao): aqui o áudio espera o formulário ser salvo,
// mesmo que a pessoa troque de tela.

import { useEffect, useState } from "react";
import { createClient } from "@/lib/supabase/client";
import { Button, Card, Field, Input } from "@/components/ui";
import { useGravacao } from "@/components/gravacao";
import { extensaoDoAudio } from "@/lib/consulta";

// Limite de arquivo do plano gratuito do Storage.
const LIMITE_AUDIO = 50 * 1024 * 1024;

function agoraLocal() {
  const d = new Date();
  d.setMinutes(d.getMinutes() - d.getTimezoneOffset());
  return d.toISOString().slice(0, 16);
}

const relogio = (s: number) => `${String(Math.floor(s / 60)).padStart(2, "0")}:${String(s % 60).padStart(2, "0")}`;

export function RegistrarConsulta({ idosoId, onFechar, onSalva }: { idosoId: string; onFechar: () => void; onSalva: () => Promise<void> }) {
  const gravacao = useGravacao();
  const { lerRascunho, guardarRascunho, formularioNaTela } = gravacao;
  // com uma gravação em curso ou esperando, o dia preenchido antes continua; senão, é agora
  const [data, setData] = useState(() => (gravacao.estado !== "parado" && lerRascunho()?.data) || agoraLocal());
  const [medico, setMedico] = useState(() => lerRascunho()?.medico ?? "");
  const [especialidade, setEspecialidade] = useState(() => lerRascunho()?.especialidade ?? "");
  const [arquivo, setArquivo] = useState<File | null>(null);
  const [salvando, setSalvando] = useState(false);
  const [erro, setErro] = useState<string | null>(null);

  const gravando = gravacao.estado === "gravando";
  const gravado = gravacao.audioDoFormulario;
  const audio: Blob | null = arquivo ?? gravado;

  useEffect(() => {
    guardarRascunho({ data, medico, especialidade });
  }, [data, medico, especialidade, guardarRascunho]);

  useEffect(() => {
    formularioNaTela(true);
    return () => formularioNaTela(false);
  }, [formularioNaTela]);

  async function gravar() {
    setErro(null);
    const falha = await gravacao.iniciarParaFormulario();
    if (falha) setErro(falha);
    else setArquivo(null);
  }

  function escolherArquivo(e: React.ChangeEvent<HTMLInputElement>) {
    const f = e.target.files?.[0];
    if (!f) return;
    // vale um áudio só: o arquivo escolhido fica no lugar da gravação
    gravacao.soltarAudioDoFormulario();
    setArquivo(f);
  }

  async function salvar(e: React.FormEvent) {
    e.preventDefault();
    setErro(null);
    if (audio && audio.size > LIMITE_AUDIO) {
      setErro("O áudio passa de 50 MB. Grave em partes ou comprima o arquivo.");
      return;
    }
    setSalvando(true);
    const supabase = createClient();
    const { data: auth } = await supabase.auth.getUser();

    let caminho: string | null = null;
    if (audio) {
      caminho = `${idosoId}/${crypto.randomUUID()}.${extensaoDoAudio(audio.type, arquivo?.name)}`;
      const { error } = await supabase.storage
        .from("consultas")
        .upload(caminho, audio, { upsert: false, contentType: audio.type || undefined });
      if (error) {
        // o áudio continua guardado aqui para tentar de novo
        setErro(`Não consegui subir o áudio: ${error.message}`);
        setSalvando(false);
        return;
      }
    }

    const { error } = await supabase.from("consulta").insert({
      idoso_id: idosoId,
      autor_id: auth.user?.id ?? null,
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
    gravacao.soltarAudioDoFormulario();
    await onSalva();
    onFechar();
    guardarRascunho(null);
  }

  return (
    <Card className="flex flex-col gap-4">
      <button
        type="button"
        disabled={salvando}
        onClick={onFechar}
        className="-ml-2 inline-flex h-11 w-fit items-center gap-2 rounded-lg px-2 text-base font-medium text-ink hover:bg-panel disabled:opacity-50"
      >
        <span aria-hidden>←</span> Voltar
      </button>
      <h2 className="text-lg font-semibold text-ink">Registrar consulta que já foi</h2>
      <form onSubmit={salvar} className="flex flex-col gap-3">
        <div className="grid gap-3 sm:grid-cols-3">
          <Field label="Data e hora">
            <Input type="datetime-local" value={data} onChange={(e) => setData(e.target.value)} required />
          </Field>
          <Field label="Médico">
            <Input value={medico} onChange={(e) => setMedico(e.target.value)} placeholder="Nome" />
          </Field>
          <Field label="Especialidade">
            <Input value={especialidade} onChange={(e) => setEspecialidade(e.target.value)} placeholder="Ex: cardiologia" />
          </Field>
        </div>

        <div className="flex flex-col gap-2">
          <p className="text-sm text-subtle">Áudio (opcional)</p>
          {gravando ? (
            // o botão de parar fica na faixa do alto, que acompanha a pessoa pelas telas
            <p className="text-sm font-medium text-danger">Gravando {relogio(gravacao.segundos)}. Para parar, use o botão no alto.</p>
          ) : (
            <div className="flex flex-wrap items-center gap-2">
              <Button type="button" onClick={gravar}>
                Gravar agora
              </Button>
              <span className="text-xs text-subtle">ou</span>
              <input
                type="file"
                accept="audio/*"
                onChange={escolherArquivo}
                className="text-sm text-subtle file:mr-3 file:rounded-lg file:border file:border-line file:bg-panel file:px-3 file:py-2 file:text-sm file:text-ink"
              />
            </div>
          )}
          {audio && !gravando && (
            <p className="text-xs text-subtle">
              Áudio pronto: {arquivo?.name ?? "gravação"} ({(audio.size / 1024 / 1024).toFixed(1)} MB).
            </p>
          )}
        </div>

        {erro && <p className="text-sm text-danger" role="alert">{erro}</p>}
        <Button variant="primary" type="submit" disabled={salvando || gravando}>
          {salvando ? "Salvando..." : "Salvar consulta"}
        </Button>
      </form>
    </Card>
  );
}
