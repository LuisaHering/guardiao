import { redirect } from "next/navigation";
import { createClient } from "@/lib/supabase/server";
import { getMembership } from "@/lib/data/membership";
import { InicioIdoso } from "@/components/inicio-idoso";
import { PrimeirosPassos } from "@/components/primeiros-passos";
import { HojeCuidadora } from "@/components/hoje-cuidadora";
import { PainelFamilia } from "@/components/painel-familia";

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

  // A pessoa cuidada também: a conversa na frente e poucos botões.
  if (membership.role === "idoso") {
    return <InicioIdoso />;
  }

  return (
    <div className="mx-auto flex max-w-5xl flex-col gap-6">
      <h1 className="text-2xl font-semibold text-ink">{primeiro ? `Olá, ${primeiro}!` : "Olá!"}</h1>

      <PrimeirosPassos />

      <PainelFamilia />
    </div>
  );
}
