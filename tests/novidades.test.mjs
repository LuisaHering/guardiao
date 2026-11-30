import { test } from "node:test";
import assert from "node:assert/strict";
import { fotoEmDestaque, humorDeHoje, montarNovidades, rotuloDoDia } from "../src/lib/novidades.ts";

const nome = (id) => (id === "eu" ? "Você" : "Ana");
const vazio = { entradas: [], sintomas: [], doses: [], tarefas: [], consultas: [], exames: [], pedidos: [] };
const entrada = (extra) => ({
  id: "e1",
  data: "2026-11-29T13:00:00Z",
  autor_id: "c",
  alimentacao: null,
  sono: null,
  ocorrencias: null,
  foto_url: null,
  legenda: null,
  humor: null,
  queixa: null,
  ...extra,
});
const dose = (extra) => ({
  remedio: "Remédio A",
  data: "2026-11-29",
  horario: "08:00",
  status: "dada",
  motivo: null,
  registrado_por: "c",
  registrado_em: "2026-11-29T11:05:00Z",
  ...extra,
});

test("a foto do topo não se repete nas novidades", () => {
  const e = entrada({ foto_url: "x/1.jpg", legenda: "no jardim" });
  assert.equal(fotoEmDestaque([e]).id, "e1");
  assert.equal(montarNovidades({ ...vazio, entradas: [e] }, { nome, fotoNoTopo: "e1" }).length, 0);
  const [n] = montarNovidades({ ...vazio, entradas: [e] }, { nome });
  assert.equal(n.titulo, "Ana mandou uma foto");
  assert.equal(n.foto, "x/1.jpg");
});

test("relato com a foto do topo continua, sem a imagem", () => {
  const e = entrada({ foto_url: "x/1.jpg", alimentacao: "comeu bem" });
  const [n] = montarNovidades({ ...vazio, entradas: [e] }, { nome, fotoNoTopo: "e1" });
  assert.equal(n.titulo, "Ana contou como foi o dia");
  assert.equal(n.detalhe, "Comida: comeu bem");
  assert.equal(n.foto, null);
});

test("o humor que está no topo não se repete no relato", () => {
  const e = entrada({ humor: "🙂 Bem", sono: "dormiu bem" });
  const com = montarNovidades({ ...vazio, entradas: [e] }, { nome })[0];
  assert.equal(com.detalhe, "🙂 Bem · Sono: dormiu bem");
  const sem = montarNovidades({ ...vazio, entradas: [e] }, { nome, humorNoTopo: "e1" })[0];
  assert.equal(sem.detalhe, "Sono: dormiu bem");
});

test("queixa ganha linha própria, em destaque", () => {
  const lista = montarNovidades(
    { ...vazio, entradas: [entrada({ humor: "😣 Com dor", queixa: "Com dor: joelho" })] },
    { nome },
  );
  assert.equal(lista.length, 2);
  const q = lista.find((n) => n.atencao);
  assert.equal(q.titulo, "Com dor: joelho");
  assert.ok(!lista.filter((n) => !n.atencao)[0].detalhe?.includes("joelho"));
});

test("remédios dados juntos viram uma linha só", () => {
  const [n, resto] = montarNovidades(
    { ...vazio, doses: [dose({}), dose({ remedio: "Remédio B", registrado_em: "2026-11-29T11:06:00Z" })] },
    { nome },
  );
  assert.equal(resto, undefined);
  assert.equal(n.titulo, "Ana deu os remédios da manhã");
  assert.equal(n.detalhe, "Remédio A, Remédio B");
});

test("períodos e pessoas diferentes ficam separados; um só remédio leva o nome", () => {
  const lista = montarNovidades(
    { ...vazio, doses: [dose({}), dose({ horario: "noite", registrado_por: "eu", registrado_em: "2026-11-29T23:00:00Z" })] },
    { nome },
  );
  assert.deepEqual(lista.map((n) => n.titulo), ["Você deu Remédio A", "Ana deu Remédio A"]);
});

test("dose não dada aparece sozinha, com o motivo", () => {
  const [n] = montarNovidades({ ...vazio, doses: [dose({ status: "nao_dada", motivo: "recusou" })] }, { nome });
  assert.equal(n.titulo, "Remédio A não foi dado");
  assert.equal(n.detalhe, "não quis tomar · Ana");
  assert.ok(n.atencao);
});

test("dose registrada em outro dia diz de quando é", () => {
  const [n] = montarNovidades({ ...vazio, doses: [dose({ data: "2026-11-28" })] }, { nome });
  assert.equal(n.detalhe, "dose de 28/11");
});

test("o mais recente vem primeiro", () => {
  const lista = montarNovidades(
    {
      ...vazio,
      consultas: [{ id: "k", created_at: "2026-11-27T10:00:00Z", autor_id: "c", medico: "Dra. X", especialidade: null }],
      pedidos: [{ id: "p", created_at: "2026-11-28T10:00:00Z", criado_por: "c", exames: ["Hemograma"] }],
    },
    { nome },
  );
  assert.deepEqual(lista.map((n) => n.id), ["pedido-p", "consulta-k"]);
});

test("humor de hoje e nome dos dias no horário de Brasília", () => {
  // 02:00 em UTC do dia 30 ainda é dia 29 no Brasil
  const noite = entrada({ id: "n", data: "2026-11-30T02:00:00Z", humor: "🙂 Bem" });
  assert.equal(humorDeHoje([noite], "2026-11-29").id, "n");
  assert.equal(humorDeHoje([noite], "2026-11-30"), null);
  assert.equal(rotuloDoDia("2026-11-29", "2026-11-29"), "Hoje");
  assert.equal(rotuloDoDia("2026-11-30", "2026-12-01"), "Ontem");
  assert.equal(rotuloDoDia("2026-11-25", "2026-11-29"), "25/11");
});

test("humor avulso, como o aceito de uma conversa, também conta como o humor de hoje", () => {
  const avulso = { data: "2026-11-29T15:00:00+00:00", humor: "bem" };
  assert.deepEqual(humorDeHoje([], "2026-11-29", [avulso]), { id: null, ...avulso });
  const antes = entrada({ id: "a", data: "2026-11-29T13:00:00Z", humor: "🙂 Bem" });
  assert.equal(humorDeHoje([antes], "2026-11-29", [avulso]).humor, "bem");
  const depois = entrada({ id: "d", data: "2026-11-29T18:00:00Z", humor: "🙂 Bem" });
  assert.equal(humorDeHoje([depois], "2026-11-29", [avulso]).id, "d");
  assert.equal(humorDeHoje([], "2026-11-30", [avulso]), null);
});
