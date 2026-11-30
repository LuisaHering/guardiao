"use client";

import { useCallback, useEffect, useState } from "react";
import { useParams, useRouter } from "next/navigation";
import Link from "next/link";
import { createClient } from "@/lib/supabase/client";
import { Button } from "@/components/ui";
import { roleLabels, type Role } from "@/lib/roles";

type Info = {
  idoso_nome: string;
  papel: string;
  aceito: boolean;
  expirado: boolean;
  para_esta_conta?: boolean;
};

type Estado = "carregando" | "deslogado" | "ok" | "invalido";

export default function AceitarConvitePage() {
  const params = useParams<{ token: string }>();
  const token = params.token;
  const supabase = createClient();
  const router = useRouter();

  const [estado, setEstado] = useState<Estado>("carregando");
  const [info, setInfo] = useState<Info | null>(null);
  const [ocupado, setOcupado] = useState(false);
  const [erro, setErro] = useState<string | null>(null);
  // a conta conectada neste navegador, que pode não ser a do convite
  const [contaAberta, setContaAberta] = useState("");

  const carregar = useCallback(async () => {
    const {
      data: { user },
    } = await supabase.auth.getUser();
    if (!user) {
      setEstado("deslogado");
      return;
    }
    const { data } = await supabase.rpc("convite_info", { p_token: token });
    if (!data) {
      setEstado("invalido");
      return;
    }
    setContaAberta(user.email ?? "");
    setInfo(data as Info);
    setEstado("ok");
  }, [supabase, token]);

  useEffect(() => {
    carregar();
  }, [carregar]);

  async function aceitar() {
    setOcupado(true);
    setErro(null);
    const { error } = await supabase.rpc("aceitar_convite", { p_token: token });
    if (error) {
      setErro(error.message);
      setOcupado(false);
      return;
    }
    router.push("/painel");
    router.refresh();
  }

  /** Sai só deste navegador (os outros aparelhos da conta continuam conectados). */
  async function trocarDeConta(destino: string) {
    setOcupado(true);
    await supabase.auth.signOut({ scope: "local" });
    // recarrega por inteiro: nada da conta anterior fica na tela
    window.location.assign(destino);
  }

  return (
    <div className="flex min-h-screen items-center justify-center px-6 py-16">
      <div className="w-full max-w-sm text-center">
        <div className="mb-6 flex items-center justify-center gap-2 text-primary">
          <svg width="24" height="24" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.75" strokeLinecap="round" strokeLinejoin="round" aria-hidden>
            <path d="M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10Z" />
            <path d="m9 12 2 2 4-4" />
          </svg>
          <span className="text-lg font-semibold text-ink">Guardião</span>
        </div>

        {estado === "carregando" && <p className="text-sm text-subtle">Carregando...</p>}

        {estado === "deslogado" && (
          <div className="flex flex-col gap-3">
            <p className="text-sm text-ink">
              Você recebeu um convite para ajudar a cuidar de alguém no Guardião.
            </p>
            <p className="text-sm text-subtle">
              Crie a sua conta com o e-mail que recebeu o convite. Depois você volta para cá e
              aceita.
            </p>
            <Link
              href={`/login?convite=${token}`}
              className="mx-auto inline-flex h-11 items-center justify-center rounded-lg bg-primary px-5 text-base font-medium text-white hover:opacity-90"
            >
              Criar minha conta
            </Link>
            <Link href={`/login?convite=${token}&modo=entrar`} className="text-sm text-subtle hover:text-ink hover:underline">
              Já tenho conta, quero entrar
            </Link>
          </div>
        )}

        {estado === "invalido" && (
          <p className="text-sm text-subtle">
            Este convite não é válido. Peça um novo para quem te convidou.
          </p>
        )}

        {estado === "ok" && info && (
          <div className="flex flex-col gap-4">
            {info.aceito ? (
              <p className="text-sm text-subtle">Este convite já foi aceito.</p>
            ) : info.expirado ? (
              <p className="text-sm text-subtle">Este convite expirou. Peça um novo.</p>
            ) : info.para_esta_conta === false ? (
              <>
                <p className="text-base text-ink">
                  Este navegador já está conectado nesta conta:
                  <span className="mt-1 block font-semibold [overflow-wrap:anywhere]">{contaAberta}</span>
                </p>
                <p className="text-sm text-subtle">
                  O convite é para outro e-mail. Se ele é para você, saia desta conta neste navegador e
                  crie a conta com o e-mail convidado. Se é para outra pessoa, mande o link para ela.
                </p>
                <Button variant="primary" onClick={() => trocarDeConta(`/login?convite=${token}`)} disabled={ocupado} className="mx-auto">
                  {ocupado ? "Saindo..." : "Sair e criar minha conta"}
                </Button>
                <button
                  type="button"
                  disabled={ocupado}
                  onClick={() => trocarDeConta(`/login?convite=${token}&modo=entrar`)}
                  className="min-h-11 text-sm text-primary underline underline-offset-4"
                >
                  Sair e entrar com uma conta que já tenho
                </button>
                <Link href="/painel" className="text-sm text-subtle hover:text-ink hover:underline">
                  Continuar na conta atual
                </Link>
              </>
            ) : (
              <>
                <p className="text-sm text-ink">
                  {info.papel === "idoso" ? "Você recebeu um convite para o seu espaço no Guardião, " : "Você recebeu um convite para cuidar de "}
                  <span className="font-medium">{info.idoso_nome}</span>, como{" "}
                  <span className="font-medium">
                    {roleLabels[info.papel as Role] ?? info.papel}
                  </span>
                  .
                </p>
                {erro && <p className="text-sm text-danger">{erro}</p>}
                <Button variant="primary" onClick={aceitar} disabled={ocupado} className="mx-auto">
                  {ocupado ? "Aceitando..." : "Aceitar convite"}
                </Button>
              </>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
