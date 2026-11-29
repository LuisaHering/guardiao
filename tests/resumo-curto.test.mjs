import test from "node:test";
import assert from "node:assert/strict";
import { comecoDoTexto, resumoDoPainel } from "../src/lib/resumo-curto.ts";

test("pega as duas primeiras frases", () => {
  assert.equal(comecoDoTexto("Uma frase. Outra frase. A terceira."), "Uma frase. Outra frase.");
});

test("não corta em Dr. nem em número com ponto", () => {
  const texto = "Consulta com Dr. Exemplo em 12/10/2026. Leucócitos em 5.400 hoje. Fim.";
  assert.equal(comecoDoTexto(texto), "Consulta com Dr. Exemplo em 12/10/2026. Leucócitos em 5.400 hoje.");
});

test("o resumo curto vale quando existe", () => {
  assert.deepEqual(resumoDoPainel({ destaque: "Dia tranquilo.", resumo: "A. B. C." }), { texto: "Dia tranquilo.", soOComeco: false });
});

test("sem o curto, mostra o começo do completo e avisa que é só o começo", () => {
  assert.deepEqual(resumoDoPainel({ resumo: "Um. Dois. Três." }), { texto: "Um. Dois.", soOComeco: true });
  assert.deepEqual(resumoDoPainel({ destaque: "  ", resumo: "Só uma frase." }), { texto: "Só uma frase.", soOComeco: false });
});

test("sem nada, não inventa", () => {
  assert.deepEqual(resumoDoPainel({}), { texto: null, soOComeco: false });
});
