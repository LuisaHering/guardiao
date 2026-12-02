import { test } from "node:test";
import assert from "node:assert/strict";
import { faltaNoResumo, limparAchados, linhaDoLaudo, resumoVazio } from "../src/lib/laudo.ts";
import { montarNovidades } from "../src/lib/novidades.ts";

const resumo = (extra) => ({
  tipo: "Ultrassonografia do joelho direito",
  data: "2026-11-26",
  laboratorio: null,
  achados: ["Pequeno derrame articular."],
  conclusao: "Pequeno derrame articular e cisto de Baker.",
  ...extra,
});

test("achados: sem vazios, sem espaços sobrando, no máximo três", () => {
  assert.deepEqual(limparAchados(["  a  b ", "", null, "c", "d", "e"]), ["a b", "c", "d"]);
  assert.deepEqual(limparAchados(undefined), []);
});

test("resumo vazio: sem conclusão e sem achados", () => {
  assert.equal(resumoVazio({ achados: [" ", ""], conclusao: "  " }), true);
  assert.equal(resumoVazio({ achados: [], conclusao: "Normal." }), false);
  assert.equal(resumoVazio({ achados: ["Derrame."], conclusao: null }), false);
});

test("o que falta para guardar", () => {
  assert.equal(faltaNoResumo(resumo({})), null);
  assert.equal(faltaNoResumo(resumo({ tipo: " " })), "Diga que exame é.");
  assert.equal(faltaNoResumo(resumo({ data: null })), "Informe a data do exame.");
  assert.equal(faltaNoResumo(resumo({ achados: [], conclusao: "" })), "Escreva a conclusão ou pelo menos um achado.");
});

test("linha da Visão 360: conclusão entre aspas e achados juntos", () => {
  const dia = (iso) => iso.slice(0, 10);
  assert.equal(
    linhaDoLaudo(resumo({}), dia),
    '2026-11-26 | Ultrassonografia do joelho direito | conclusão do laudo: "Pequeno derrame articular e cisto de Baker." | achados: Pequeno derrame articular.',
  );
  assert.equal(linhaDoLaudo(resumo({ conclusao: null, achados: [] }), dia), "2026-11-26 | Ultrassonografia do joelho direito | sem conclusão escrita");
});

test("novidades: laudo resumido não é chamado de valores", () => {
  const vazio = { entradas: [], sintomas: [], doses: [], tarefas: [], consultas: [], exames: [], pedidos: [] };
  const exames = [
    { id: "l", created_at: "2026-12-01T15:00:00Z", autor_id: "a", tipo: "Ultrassonografia do joelho", laudo: true },
    { id: "v", created_at: "2026-12-01T14:00:00Z", autor_id: "a", tipo: "Exame de sangue" },
  ];
  const titulos = montarNovidades({ ...vazio, exames }, { nome: () => "Ana" }).map((n) => n.titulo);
  assert.ok(titulos.includes("Resumo de laudo guardado: Ultrassonografia do joelho"), titulos.join(" / "));
  assert.ok(titulos.includes("Valores de exame guardados: Exame de sangue"), titulos.join(" / "));
});
