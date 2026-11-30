// Conversas da pessoa cuidada que acabaram sem despedida (ela só fechou o aplicativo):
// quando o administrador abre o painel, as que estão paradas são lidas.

import type { NextRequest } from "next/server";
import { exigirMembro, respostaErro } from "@/lib/ai/acesso";
import { ErroIA } from "@/lib/ai/comum";
import { guardarPropostas } from "@/lib/ai/propostas-automaticas";

export const maxDuration = 60;

/** Sem fala nova há este tempo, a conversa é dada como terminada. */
const PARADA_MIN = 30;
const DIAS = 3;
const POR_VEZ = 2;

export async function POST(req: NextRequest) {
  try {
    const corpo = await req.json().catch(() => null);
    const { supabase, user, idoso } = await exigirMembro(corpo?.idosoId);

    const { data: vinculos } = await supabase
      .from("vinculo")
      .select("usuario_id, papel, admin")
      .eq("idoso_id", idoso.id)
      .is("deleted_at", null);
    if (!(vinculos ?? []).some((v) => v.usuario_id === user.id && v.admin)) {
      throw new ErroIA("Só quem administra revisa as conversas.", 403);
    }
    const dela = (vinculos ?? []).filter((v) => v.papel === "idoso").map((v) => v.usuario_id as string);
    if (!dela.length) return Response.json({ lidas: 0 });

    const { data: conversas } = await supabase
      .from("conversa")
      .select("id")
      .eq("idoso_id", idoso.id)
      .in("iniciada_por", dela)
      .gte("created_at", new Date(Date.now() - DIAS * 86_400_000).toISOString())
      .order("created_at", { ascending: false })
      .limit(8);

    let lidas = 0;
    for (const c of conversas ?? []) {
      if (lidas >= POR_VEZ) break;
      const [{ data: fala }, { data: marca }] = await Promise.all([
        supabase.from("mensagem").select("created_at").eq("conversa_id", c.id).eq("papel_emissor", "user").order("created_at", { ascending: false }).limit(1),
        supabase.from("proposta_conversa").select("ate_mensagem").eq("conversa_id", c.id).order("ate_mensagem", { ascending: false }).limit(1),
      ]);
      const ultima = fala?.[0] ? new Date(fala[0].created_at as string).getTime() : 0;
      const ja = marca?.[0] ? new Date(marca[0].ate_mensagem as string).getTime() : 0;
      if (!ultima || ultima <= ja || Date.now() - ultima < PARADA_MIN * 60_000) continue;
      try {
        await guardarPropostas(supabase, idoso.id, c.id as string);
        lidas += 1;
      } catch (e) {
        // sem a IA agora: tenta de novo na próxima vez que o painel abrir
        console.error("[conversas paradas] não consegui ler:", e instanceof Error ? e.message : e);
        break;
      }
    }
    return Response.json({ lidas });
  } catch (e) {
    return respostaErro(e);
  }
}
