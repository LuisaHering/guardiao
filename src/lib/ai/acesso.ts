// Guarda das rotas /api/ia/*: so entra quem esta logado E e membro do idoso.
// A checagem de vinculo usa o proprio RLS (idoso so e visivel para membros),
// entao nao existe uma segunda regra de permissao para manter em sincronia.

import { createClient } from "@/lib/supabase/server";
import { ErroIA } from "@/lib/ai/comum";

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

export async function exigirMembro(idosoId: string | null | undefined) {
  if (!idosoId) throw new ErroIA("Idoso não informado.", 400);
  if (typeof idosoId !== "string" || !UUID.test(idosoId)) {
    throw new ErroIA("Identificador de idoso inválido.", 400);
  }

  const supabase = await createClient();
  const {
    data: { user },
  } = await supabase.auth.getUser();
  if (!user) throw new ErroIA("Você precisa estar logada.", 401);

  const { data: idoso } = await supabase
    .from("idoso")
    .select("id, nome")
    .eq("id", idosoId)
    .is("deleted_at", null)
    .maybeSingle();
  if (!idoso) throw new ErroIA("Sem acesso a este idoso.", 403);

  return { supabase, user, idoso: idoso as { id: string; nome: string } };
}

/**
 * Para o que só a família e a própria pessoa cuidada leem (Visão 360, Observações). O banco
 * também recusa a gravação; aqui a recusa vem antes de os registros irem para a IA.
 */
export async function exigirLeituraClinica(idosoId: string | null | undefined) {
  const acesso = await exigirMembro(idosoId);
  const { data: vinculo } = await acesso.supabase
    .from("vinculo")
    .select("papel")
    .eq("idoso_id", acesso.idoso.id)
    .eq("usuario_id", acesso.user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (vinculo?.papel !== "familiar" && vinculo?.papel !== "idoso") {
    throw new ErroIA("Isto é só para a família e para a própria pessoa cuidada.", 403);
  }
  return acesso;
}

/** Para o que só a família faz (administrador ou familiar), como resumir um laudo. */
export async function exigirFamilia(idosoId: string | null | undefined) {
  const acesso = await exigirMembro(idosoId);
  const { data: vinculo } = await acesso.supabase
    .from("vinculo")
    .select("papel")
    .eq("idoso_id", acesso.idoso.id)
    .eq("usuario_id", acesso.user.id)
    .is("deleted_at", null)
    .maybeSingle();
  if (vinculo?.papel !== "familiar") {
    throw new ErroIA("Isto é só para a família.", 403);
  }
  return acesso;
}

export function respostaErro(e: unknown) {
  if (e instanceof ErroIA) {
    return Response.json({ erro: e.message }, { status: e.status });
  }
  // Erro que nao e da IA: sem isto a causa some e fica so o "500".
  console.error("[api] erro inesperado:", e);
  // Em producao nao devolvo o detalhe tecnico ao navegador; ele fica so no log do servidor.
  const detalhe =
    process.env.NODE_ENV !== "production" && e instanceof Error ? `: ${e.message}` : "";
  return Response.json({ erro: `Erro inesperado${detalhe}` }, { status: 500 });
}

/** Limite do corpo de uma funcao na Vercel e ~4,5 MB; fico abaixo disso. */
export const LIMITE_BYTES = 4_000_000;
