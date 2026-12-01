// Os fatos de segurança da folha de cuidado (alergias, condições, remédios em uso e quem
// chamar) são sempre os de agora, lidos do cadastro na hora de mostrar e de imprimir.
// Guardados junto com a folha, ficariam velhos: um remédio suspenso continuaria impresso.

import type { SupabaseClient } from "@supabase/supabase-js";
import { carregarFicha } from "@/lib/ficha-saude";
import { descreverAgenda } from "@/lib/medicacao";
import type { ConteudoFolha } from "@/lib/folha-cuidado/pdf";

export type FatosDaFolha = ConteudoFolha["fatos"];

/** null quando algo não carregou: lista vazia por falha não pode virar "nenhuma alergia". */
export async function carregarFatos(supabase: SupabaseClient, idosoId: string): Promise<FatosDaFolha | null> {
  const [saude, contatos] = await Promise.all([
    carregarFicha(supabase, idosoId),
    supabase.from("contato_emergencia").select("nome, telefone, relacao").eq("idoso_id", idosoId).is("deleted_at", null),
  ]);
  if (saude.falhou || contatos.error) return null;
  return {
    alergias: saude.alergias,
    condicoes: saude.condicoes.map((c) => c.nome),
    medicacoes: saude.remedios.map((m) => ({
      nome: m.nome,
      dosagem: m.dosagem,
      instrucoes: [descreverAgenda(m), m.instrucoes].filter(Boolean).join(" · "),
    })),
    contatos: (contatos.data ?? []) as FatosDaFolha["contatos"],
  };
}
