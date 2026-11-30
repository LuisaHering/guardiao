import type { NextRequest } from "next/server";
import { exigirMembro, respostaErro } from "@/lib/ai/acesso";
import { ErroIA } from "@/lib/ai/comum";
import { proporRegistros } from "@/lib/ai/extrair-conversa";

export const maxDuration = 60;

export async function POST(req: NextRequest) {
  try {
    const corpo = await req.json().catch(() => null);
    const { supabase, idoso } = await exigirMembro(corpo?.idosoId);
    const conversaId = corpo?.conversaId;
    if (typeof conversaId !== "string") throw new ErroIA("Conversa não informada.", 400);

    const { data: conversa } = await supabase
      .from("conversa")
      .select("id")
      .eq("id", conversaId)
      .eq("idoso_id", idoso.id)
      .maybeSingle();
    if (!conversa) throw new ErroIA("Conversa não encontrada.", 404);

    return Response.json(await proporRegistros(supabase, idoso.id, conversaId));
  } catch (e) {
    return respostaErro(e);
  }
}
