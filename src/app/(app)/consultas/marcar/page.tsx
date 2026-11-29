"use client";

import { useRole } from "@/lib/role-context";
import { TelaConsultaMarcar } from "@/components/consultas-marcar";

export default function ConsultaMarcarPage() {
  const membership = useRole();
  if (!membership?.idosoId) return <p className="text-sm text-subtle">Crie o perfil do idoso primeiro.</p>;
  return (
    <div className="mx-auto flex max-w-md flex-col gap-4">
      <TelaConsultaMarcar idosoId={membership.idosoId} />
    </div>
  );
}
