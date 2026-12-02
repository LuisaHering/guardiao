import type { NextRequest } from "next/server";
import { exigirFamilia, LIMITE_BYTES, respostaErro } from "@/lib/ai/acesso";
import { ErroIA, REGRAS_BASE, type Entrada } from "@/lib/ai/comum";
import { extrair } from "@/lib/ai/ia";
import { LaudoSchema } from "@/lib/ai/schemas";
import { limparAchados } from "@/lib/laudo";

const IMAGENS = ["image/jpeg", "image/png", "image/webp", "image/gif"] as const;

// A IA pode levar quase um minuto; sem isso a Vercel corta a funcao em 10 s.
export const maxDuration = 60;

/** Le um laudo escrito e devolve o resumo para a familia conferir. Nada e gravado aqui. */
export async function POST(req: NextRequest) {
  try {
    const form = await req.formData().catch(() => null);
    if (!form) throw new ErroIA("Envio inválido.", 400);

    const idosoId = form.get("idosoId");
    const arquivo = form.get("arquivo");
    await exigirFamilia(typeof idosoId === "string" ? idosoId : null);

    if (!(arquivo instanceof File)) throw new ErroIA("Envie a foto ou o PDF do laudo.", 400);
    if (arquivo.size > LIMITE_BYTES) {
      throw new ErroIA("O arquivo passa de 4 MB. Envie fotos das páginas ou um PDF menor.", 413);
    }

    const base64 = Buffer.from(await arquivo.arrayBuffer()).toString("base64");
    let entrada: Entrada;
    if (arquivo.type === "application/pdf") {
      entrada = { tipo: "pdf", base64 };
    } else if ((IMAGENS as readonly string[]).includes(arquivo.type)) {
      entrada = { tipo: "imagem", base64, mediaType: arquivo.type as (typeof IMAGENS)[number] };
    } else {
      throw new ErroIA("Formato não suportado. Use foto (JPG, PNG, WEBP) ou PDF.", 415);
    }

    const laudo = await extrair({
      system: `${REGRAS_BASE}
Voce le laudos escritos de exames (ultrassom, raio-X, tomografia, ressonancia, eletrocardiograma, endoscopia e parecidos) para a familia guardar um resumo fiel.
- conclusao: copie a conclusao do laudo (ou "impressao diagnostica", "opiniao", "conclusao") EXATAMENTE como esta escrita, palavra por palavra. Nao resuma, nao troque palavras. Se o laudo nao tem conclusao escrita, null.
- achados: no maximo 3 frases curtas com os achados principais, usando as palavras do proprio laudo. Nao explique o que significam, nao diga se e grave ou leve, nao sugira tratamento nem exame. Se o laudo so descreve achados normais, uma frase dizendo isso com as palavras dele.
- tipo: o nome do exame como impresso. data: o dia em que o exame foi feito (AAAA-MM-DD), nao o dia da impressao.
- Se o documento estiver ilegivel demais, marque legivel=false e devolva so o que leu com certeza.`,
      instrucao: "Leia este laudo e devolva o tipo, a clinica, a data, os achados principais e a conclusao copiada.",
      entrada,
      schema: LaudoSchema,
      maxTokens: 8000,
    });

    return Response.json({ laudo: { ...laudo, achados: limparAchados(laudo.achados) } });
  } catch (e) {
    return respostaErro(e);
  }
}
