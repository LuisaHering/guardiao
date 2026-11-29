import Link from "next/link";
import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMembership } from "@/lib/data/membership";
import { Dashboard } from "@/components/dashboard";
import { PrimeirosPassos } from "@/components/primeiros-passos";
import { HojeCuidadora } from "@/components/hoje-cuidadora";
import { PainelFamilia } from "@/components/painel-familia";
import { BotaoCuidar } from "@/components/modo-cuidar";

export default async function PainelPage() {
  const membership = await getMembership();

  // Guarda de rota: sem vínculo, o caminho é criar o perfil do idoso.
  if (!membership) {
    redirect("/perfil");
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  const { data: eu } = user
    ? await supabase.from("usuario").select("nome").eq("id", user.id).maybeSingle()
    : { data: null };
  const primeiro = ((eu?.nome as string | null) ?? "").trim().split(/\s+/)[0];

  // Quem cuida tem uma tela própria: o checklist do dia e botões grandes.
  if (membership.role === "cuidador") {
    return <HojeCuidadora primeiroNome={primeiro} />;
  }

  const familiar = membership.role === "familiar";

  return (
    <div className={`mx-auto flex flex-col gap-6 ${familiar ? "max-w-5xl" : "max-w-4xl"}`}>
      <div>
        <h1 className="text-2xl font-semibold text-ink">
          {primeiro ? `Olá, ${primeiro}!` : "Olá!"}
        </h1>
        {membership.role === "idoso" && <p className="text-sm text-subtle">Este é o seu espaço no Guardião.</p>}
      </div>

      {membership.role === "idoso" && (
        <Link href="/familia" className="flex min-h-[80px] items-center justify-center rounded-2xl border-2 border-primary bg-card px-4 text-center text-xl font-semibold text-ink hover:bg-panel">
          Pedidos para os familiares
        </Link>
      )}

      {familiar && !membership.modoCuidar && <BotaoCuidar />}

      <PrimeirosPassos />

      {familiar ? <PainelFamilia /> : <Dashboard />}
    </div>
  );
}
