"use client";

import { useRole } from "@/lib/role-context";
import { PedidosExame } from "@/components/pedidos-exame";
import { ResultadosExame } from "@/components/resultados-exame";

/** A única entrada de exames do menu: o que está em andamento e, abaixo, os resultados conferidos. */
export default function PedidosPage() {
  const membership = useRole();
  if (!membership?.idosoId) return <p className="text-sm text-subtle">Crie o perfil do idoso primeiro.</p>;

  return (
    <div className="mx-auto flex max-w-md flex-col gap-5">
      <PedidosExame
        idosoId={membership.idosoId}
        titulo="Exames"
        depois={<ResultadosExame idosoId={membership.idosoId} />}
      />
    </div>
  );
}
