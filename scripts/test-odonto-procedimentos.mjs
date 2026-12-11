#!/usr/bin/env node
/**
 * Testes da tabela de procedimentos odontológicos: catálogo, códigos TUSS, matemática do
 * reajuste de preços (comparada com uma referência em BigInt), importação, permissões,
 * isolamento entre clínicas e planilha CSV.
 *   npm run test:odonto
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  ARREDONDAMENTOS,
  ODONTO_CATALOGO,
  ODONTO_GRUPOS,
  ODONTO_UNIDADES,
  camposOdontoDoServico,
  limparTuss,
  percentualParaBp,
  reajustarCentavos,
} from "../server/odonto-procedimentos.mjs";
import { celulaCsv, centavosParaCsv } from "../server/routes-odonto.mjs";
import { formatPrecoBr, parsePrecoBr } from "../src/lib/preco-br.mjs";

let passed = 0;
let failed = 0;
async function test(name, fn) {
  try {
    await fn();
    passed++;
    console.log(`  [OK] ${name}`);
  } catch (err) {
    failed++;
    console.error(`  [FAIL] ${name}:`, err);
  }
}

console.log("\n=== Tabela odontológica ===\n");

// ---------------------------------------------------------------- catálogo
await test("Catálogo: chaves únicas, grupos e unidades válidos, sem preço embutido", () => {
  assert.ok(ODONTO_CATALOGO.length >= 100, "catálogo cobre as especialidades");
  const keys = new Set();
  for (const p of ODONTO_CATALOGO) {
    assert.match(p.key, /^[a-z0-9-]+$/, `chave ${p.key}`);
    assert.ok(!keys.has(p.key), `chave repetida ${p.key}`);
    keys.add(p.key);
    assert.ok(ODONTO_GRUPOS.includes(p.grupo), `grupo de ${p.key}`);
    assert.ok(Object.hasOwn(ODONTO_UNIDADES, p.unidade), `unidade de ${p.key}`);
    assert.ok(p.nome.length > 3 && p.nome.length <= 120, `nome de ${p.key}`);
    assert.ok(Number.isInteger(p.min) && p.min >= 10 && p.min <= 360, `duração de ${p.key}`);
    assert.ok(Number.isInteger(p.retorno) && p.retorno >= 7 && p.retorno <= 730, `retorno de ${p.key}`);
    for (const campo of Object.keys(p)) assert.ok(!/pre[cç]o|price|valor/i.test(campo), `${p.key} não traz preço`);
  }
  for (const grupo of ODONTO_GRUPOS) assert.ok(ODONTO_CATALOGO.some((p) => p.grupo === grupo), `grupo ${grupo} tem itens`);
});

await test("Catálogo: TUSS só com 8 dígitos e pelo menos 2 fontes; sem fonte, sem código; nenhum código repetido", () => {
  const vistos = new Map();
  for (const p of ODONTO_CATALOGO) {
    if (p.tuss) {
      assert.match(p.tuss, /^8[1-7]\d{6}$/, `${p.key}: TUSS odontológico (capítulos 81 a 87)`);
      assert.match(p.fontes, /^[MUCS]{2,4}$/, `${p.key}: fontes`);
      assert.equal(new Set(p.fontes).size, p.fontes.length, `${p.key}: fonte repetida`);
      assert.ok(!vistos.has(p.tuss), `${p.tuss} usado em ${vistos.get(p.tuss)} e ${p.key}`);
      vistos.set(p.tuss, p.key);
    } else {
      assert.equal(p.fontes, "", `${p.key}: sem código não cita fonte`);
    }
  }
  // Pontos conferidos à mão nas três tabelas (M, U, C).
  const porKey = Object.fromEntries(ODONTO_CATALOGO.map((p) => [p.key, p.tuss]));
  assert.equal(porKey["consulta-inicial"], "81000065");
  assert.equal(porKey["rx-periapical"], "81000421");
  assert.equal(porKey["rx-panoramica"], "81000405");
  assert.equal(porKey["resina-1f"], "85100196");
  assert.equal(porKey["endo-multi"], "85200158");
  assert.equal(porKey["exodontia-incluso"], "82001286");
  assert.equal(porKey["implante"], "", "implante sem TUSS confirmado");
});

await test("TUSS do formulário: aceita com espaço/ponto, recusa tamanho errado, vazio desliga", () => {
  assert.equal(limparTuss("8100.0065"), "81000065");
  assert.equal(limparTuss(""), "");
  assert.equal(limparTuss(null), "");
  assert.throws(() => limparTuss("1234567"), /8 dígitos/);
  assert.throws(() => limparTuss("123456789"), /8 dígitos/);
  const existing = { tuss_code: "81000065", billing_unit: "dente", odonto_group: "Endodontia" };
  assert.deepEqual(camposOdontoDoServico({}, existing), { tussCode: "81000065", billingUnit: "dente", odontoGroup: "Endodontia" }, "não mexe no que não veio");
  assert.deepEqual(camposOdontoDoServico({ billingUnit: "xpto", odontoGroup: "Inventado" }, existing), {
    tussCode: "81000065",
    billingUnit: "procedimento",
    odontoGroup: "",
  });
});

// ---------------------------------------------------------------- matemática
await test("Percentual: vírgula ou ponto, até 2 casas, limites de -90% a +500%", () => {
  assert.equal(percentualParaBp("7,5"), 750);
  assert.equal(percentualParaBp("7.5"), 750);
  assert.equal(percentualParaBp(7.5), 750);
  assert.equal(percentualParaBp("10"), 1000);
  assert.equal(percentualParaBp("0,01"), 1);
  assert.equal(percentualParaBp("0"), 0);
  assert.equal(percentualParaBp("-5"), -500);
  assert.equal(percentualParaBp("-12,34"), -1234);
  assert.equal(percentualParaBp("500"), 50000);
  assert.equal(percentualParaBp("-90"), -9000);
  for (const bad of ["7,555", "abc", "", "1e2", "--5", "5%", "-90,01", "500,01", "1000"]) {
    assert.throws(() => percentualParaBp(bad), undefined, `recusa ${JSON.stringify(bad)}`);
  }
});

/** Referência independente: BigInt, arredondamento meio para cima, depois passo. */
function referencia(cents, bp, passo) {
  const num = BigInt(cents) * BigInt(10000 + bp);
  const den = 10000n;
  let v = num / den;
  if ((num % den) * 2n >= den) v += 1n;
  if (passo === 1) return Number(v);
  const p = BigInt(passo);
  let q = v / p;
  if ((v % p) * 2n >= p) q += 1n;
  return Number(q * p);
}

await test("Reajuste: casos conferidos à mão", () => {
  assert.equal(reajustarCentavos(10000, 750), 10750, "R$ 100 + 7,5% = R$ 107,50");
  assert.equal(reajustarCentavos(12345, 1000), 13580, "R$ 123,45 + 10% = 135,795 -> R$ 135,80");
  assert.equal(reajustarCentavos(333, 3333), 444, "3,33 × 1,3333 = 4,439889 -> 4,44");
  assert.equal(reajustarCentavos(10000, -9000), 1000, "-90%");
  assert.equal(reajustarCentavos(0, 5000), 0, "zero continua zero");
  assert.equal(reajustarCentavos(9999, 0), 9999, "0% não mexe");
  assert.equal(reajustarCentavos(10750, 0, "real"), 10800, "107,50 -> R$ 108 (meio para cima)");
  assert.equal(reajustarCentavos(10749, 0, "real"), 10700);
  assert.equal(reajustarCentavos(10750, 0, "cinco"), 11000, "107,50 -> R$ 110");
  assert.equal(reajustarCentavos(10249, 0, "cinco"), 10000, "102,49 -> R$ 100");
  assert.equal(reajustarCentavos(10250, 0, "cinco"), 10500, "102,50 -> R$ 105");
  assert.equal(reajustarCentavos(10499, 0, "dez"), 10000);
  assert.equal(reajustarCentavos(10500, 0, "dez"), 11000);
  assert.equal(reajustarCentavos(15000, 500, "dez"), 16000, "150 + 5% = 157,50 -> R$ 160");
  assert.equal(reajustarCentavos(100, -9000, "real"), 0, "R$ 1 - 90% = 0,10 -> R$ 0");
  assert.throws(() => reajustarCentavos(-1, 0));
  assert.throws(() => reajustarCentavos(100, 7.5));
});

await test("Reajuste: 200 mil combinações batem com a referência em BigInt", () => {
  let seed = 20261211;
  const rnd = (n) => {
    seed = (seed * 1103515245 + 12345) % 2147483648;
    return seed % n;
  };
  const passos = Object.entries(ARREDONDAMENTOS);
  for (let i = 0; i < 200000; i++) {
    const cents = i < 1000 ? i : rnd(100_000_001);
    const bp = rnd(59001) - 9000;
    const [nome, passo] = passos[i % passos.length];
    const got = reajustarCentavos(cents, bp, nome);
    assert.equal(got, referencia(cents, bp, passo), `cents=${cents} bp=${bp} ${nome}`);
    assert.ok(got >= 0);
    if (nome === "centavo" && bp > 0) assert.ok(got >= cents, "aumento nunca baixa o preço");
    if (nome === "centavo" && bp < 0) assert.ok(got <= cents, "desconto nunca sobe o preço");
  }
});

await test("Reajuste: mais percentual nunca dá preço menor (monotonia)", () => {
  for (const cents of [1, 99, 12345, 99999, 100_000_000]) {
    let prev = -1;
    for (let bp = -9000; bp <= 50000; bp += 37) {
      const v = reajustarCentavos(cents, bp);
      assert.ok(v >= prev, `${cents} em ${bp}`);
      prev = v;
    }
  }
});

await test("CSV: valor com vírgula e 2 casas, célula protegida contra fórmula e com aspas", () => {
  assert.equal(centavosParaCsv(123456), "1234,56");
  assert.equal(centavosParaCsv(5), "0,05");
  assert.equal(centavosParaCsv(0), "0,00");
  assert.equal(centavosParaCsv(100), "1,00");
  assert.equal(centavosParaCsv(-250), "-2,50");
  assert.equal(celulaCsv("=HYPERLINK(1)"), "'=HYPERLINK(1)");
  assert.equal(celulaCsv("+1"), "'+1");
  assert.equal(celulaCsv("@x"), "'@x");
  assert.equal(celulaCsv("a;b"), '"a;b"');
  assert.equal(celulaCsv('diz "oi"'), '"diz ""oi"""');
  assert.equal(celulaCsv("Restauração"), "Restauração");
});

await test("Preço digitado na tela: formato brasileiro vira centavos exatos; ambíguo é recusado", () => {
  const ok = {
    "250": 25000,
    "250,5": 25050,
    "250,00": 25000,
    "0,99": 99,
    "0,05": 5,
    "1.250,00": 125000,
    "1.250": 125000,
    "12.500": 1250000,
    "1.000.000,00": 100000000,
    "R$ 1.250,90": 125090,
    " 89,90 ": 8990,
    "1250.50": 125050,
    "19.99": 1999,
    "0": 0,
  };
  for (const [txt, cents] of Object.entries(ok)) assert.equal(parsePrecoBr(txt), cents, txt);
  for (const bad of ["", "  ", "abc", "-5", "1,2,3", "12.34.5", "1.25,00", "1,234", "0.500", "1.2345", "12,", ",5", "1e3", "1234567890"]) {
    assert.equal(parsePrecoBr(bad), null, `recusa ${JSON.stringify(bad)}`);
  }
  assert.equal(formatPrecoBr(125000), "1.250,00");
  assert.equal(formatPrecoBr(5), "0,05");
  assert.equal(formatPrecoBr(100000000), "1.000.000,00");
  for (let c = 0; c < 300000; c += 7) assert.equal(parsePrecoBr(formatPrecoBr(c)), c, `ida e volta ${c}`);
});

// ---------------------------------------------------------------- HTTP
const tmp = fs.mkdtempSync(path.join(os.tmpdir(), "pulso-odonto-"));
process.env.PULSO_SECRET_KEY_FILE = path.join(tmp, ".secret.key");
process.env.PULSO_DEMO = "1";
process.env.PULSO_QUIET_SEED = "1";
const { createApp } = await import("../server/index.mjs");
const { seedDatabase } = await import("../server/seed.mjs");
const dbPath = path.join(tmp, "t.sqlite");
const { app, db } = await createApp({ dbPath, silent: true, whatsappDir: tmp, examesDir: path.join(tmp, "exames"), midiaDir: path.join(tmp, "midia") });
seedDatabase(db);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

async function http(url, { method = "GET", cookie = "", clinic = "", body } = {}) {
  const headers = {};
  if (cookie) headers.Cookie = cookie;
  if (clinic) headers["X-Clinic-Id"] = clinic;
  if (body !== undefined) headers["Content-Type"] = "application/json";
  const res = await fetch(BASE + url, { method, headers, body: body === undefined ? undefined : JSON.stringify(body) });
  const text = await res.text();
  let json = null;
  try {
    json = JSON.parse(text);
  } catch {}
  return { status: res.status, json, text, headers: res.headers };
}
async function demo(as) {
  const r = await fetch(BASE + "/api/auth/demo-login", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(as ? { as } : {}) });
  return { status: r.status, cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}

try {
  const gestao = await demo();
  assert.equal(gestao.status, 200);
  const odonto = "cli_odontoprime";
  const me = await http("/api/auth/me", { cookie: gestao.cookie });
  const outra = me.json.clinics.map((c) => c.id).find((id) => id !== odonto);
  assert.ok(me.json.clinics.some((c) => c.id === odonto), "demo enxerga a clínica odonto");
  const G = { cookie: gestao.cookie, clinic: odonto };

  await test("HTTP: sem login não entra (401)", async () => {
    assert.equal((await http("/api/admin/studio/odonto/catalogo")).status, 401);
    assert.equal((await http("/api/admin/studio/services.csv")).status, 401);
    assert.equal((await http("/api/admin/studio/services/reajuste", { method: "POST", body: { percent: "5" } })).status, 401);
  });

  await test("HTTP: catálogo traz itens, fontes e aviso; nada marcado como já adicionado", async () => {
    const r = await http("/api/admin/studio/odonto/catalogo", G);
    assert.equal(r.status, 200);
    assert.equal(r.json.itens.length, ODONTO_CATALOGO.length);
    assert.ok(r.json.aviso.includes("ANS"));
    assert.ok(r.json.itens.every((i) => i.serviceId === null));
    assert.equal(r.json.itens.find((i) => i.key === "resina-1f").unidadeLabel, "por dente");
  });

  let resinaId = "";
  await test("HTTP: importa com preço da clínica, guarda TUSS/unidade/grupo e não duplica", async () => {
    const r = await http("/api/admin/studio/odonto/importar", {
      ...G,
      method: "POST",
      body: {
        itens: [
          { key: "resina-1f", priceCents: 25000, depositCents: 5000 },
          { key: "raspagem-sub", priceCents: 18000 },
          { key: "implante", priceCents: 350000 },
          { key: "resina-1f", priceCents: 1 },
        ],
      },
    });
    assert.equal(r.status, 201, r.text);
    assert.equal(r.json.criados, 3, "item repetido no pedido entra uma vez");
    const resina = db.prepare("SELECT * FROM services WHERE clinic_id = ? AND catalog_key = 'resina-1f'").get(odonto);
    resinaId = resina.id;
    assert.equal(resina.price_cents, 25000, "vale o primeiro preço do pedido");
    assert.equal(resina.deposit_cents, 5000);
    assert.equal(resina.tuss_code, "85100196");
    assert.equal(resina.billing_unit, "dente");
    assert.equal(resina.odonto_group, "Dentística");
    assert.equal(resina.category, "Procedimento");
    assert.equal(resina.active, 1);
    assert.equal(resina.featured, 0, "não aparece no site sem a clínica decidir");
    assert.equal(db.prepare("SELECT tuss_code FROM services WHERE clinic_id = ? AND catalog_key = 'implante'").get(odonto).tuss_code, "");

    const again = await http("/api/admin/studio/odonto/importar", { ...G, method: "POST", body: { itens: [{ key: "resina-1f", priceCents: 99900 }] } });
    assert.equal(again.status, 201);
    assert.equal(again.json.criados, 0);
    assert.deepEqual(again.json.pulados, ["resina-1f"]);
    assert.equal(db.prepare("SELECT price_cents FROM services WHERE id = ?").get(resinaId).price_cents, 25000, "reimportar não muda preço");

    const cat = await http("/api/admin/studio/odonto/catalogo", G);
    assert.equal(cat.json.itens.find((i) => i.key === "resina-1f").serviceId, resinaId);

    const list = await http("/api/admin/studio/services", G);
    const sv = list.json.services.find((x) => x.id === resinaId);
    assert.equal(sv.tussCode, "85100196");
    assert.equal(sv.billingUnit, "dente");
    assert.equal(sv.odontoGroup, "Dentística");
    assert.equal(sv.catalogKey, "resina-1f");
  });

  await test("HTTP: importação recusa chave desconhecida, preço negativo/quebrado/gigante e sinal acima do preço, sem gravar nada", async () => {
    const antes = db.prepare("SELECT COUNT(*) AS n FROM services WHERE clinic_id = ?").get(odonto).n;
    const casos = [
      [{ itens: [] }, "EMPTY"],
      [{ itens: [{ key: "nao-existe", priceCents: 100 }] }, "UNKNOWN_KEY"],
      [{ itens: [{ key: "profilaxia", priceCents: -1 }] }, "INVALID_PRICE"],
      [{ itens: [{ key: "profilaxia", priceCents: 150.5 }] }, "INVALID_PRICE"],
      [{ itens: [{ key: "profilaxia", priceCents: "abc" }] }, "INVALID_PRICE"],
      [{ itens: [{ key: "profilaxia", priceCents: 100_000_001 }] }, "INVALID_PRICE"],
      [{ itens: [{ key: "profilaxia", priceCents: 1000, depositCents: 1001 }] }, "DEPOSIT_ABOVE_PRICE"],
      [{ itens: [{ key: "profilaxia", priceCents: 1000 }, { key: "xx", priceCents: 1 }] }, "UNKNOWN_KEY"],
    ];
    for (const [body, code] of casos) {
      const r = await http("/api/admin/studio/odonto/importar", { ...G, method: "POST", body });
      assert.equal(r.status, 400, JSON.stringify(body));
      assert.equal(r.json.code, code, JSON.stringify(body));
    }
    assert.equal(db.prepare("SELECT COUNT(*) AS n FROM services WHERE clinic_id = ?").get(odonto).n, antes, "nada gravado");
  });

  await test("HTTP: serviço manual com TUSS e unidade; TUSS errado dá 400; editar outro campo mantém", async () => {
    const bad = await http("/api/admin/studio/services", { ...G, method: "POST", body: { name: "Clareamento X", tussCode: "123" } });
    assert.equal(bad.status, 400);
    assert.equal(bad.json.code, "INVALID_TUSS");
    const ok = await http("/api/admin/studio/services", { ...G, method: "POST", body: { name: "Clareamento X", tussCode: "8510 0021", billingUnit: "sessao", odontoGroup: "Estética", priceCents: 90000 } });
    assert.equal(ok.status, 201, ok.text);
    assert.equal(ok.json.service.tussCode, "85100021");
    assert.equal(ok.json.service.billingUnit, "sessao");
    assert.equal(ok.json.service.odontoGroup, "Estética");
    const keep = await http(`/api/admin/studio/services/${ok.json.service.id}`, { ...G, method: "PUT", body: { priceCents: 95000 } });
    assert.equal(keep.json.service.tussCode, "85100021");
    assert.equal(keep.json.service.billingUnit, "sessao");
    const clear = await http(`/api/admin/studio/services/${ok.json.service.id}`, { ...G, method: "PUT", body: { tussCode: "" } });
    assert.equal(clear.json.service.tussCode, "");
    // Serviço antigo (sem campos novos) continua funcionando e vem com unidade padrão.
    const antigo = (await http("/api/admin/studio/services", G)).json.services.find((x) => x.id === "srv_odonto_avaliacao");
    assert.ok(antigo, "serviço do seed");
    assert.equal(antigo.billingUnit, "procedimento");
    assert.equal(antigo.tussCode, "");
    db.prepare("DELETE FROM services WHERE id = ?").run(ok.json.service.id);
  });

  await test("HTTP: reajuste em prévia não grava; aplicado grava exatamente a prévia; sinal nunca passa do preço", async () => {
    const ativos = db.prepare("SELECT id, price_cents, deposit_cents FROM services WHERE clinic_id = ? AND active = 1").all(odonto);
    const prev = await http("/api/admin/studio/services/reajuste", { ...G, method: "POST", body: { percent: "7,5", arredondar: "centavo" } });
    assert.equal(prev.status, 200, prev.text);
    assert.equal(prev.json.aplicado, false);
    assert.equal(prev.json.percentBp, 750);
    assert.equal(prev.json.quantidade, ativos.length);
    for (const it of prev.json.itens) {
      const row = ativos.find((a) => a.id === it.id);
      assert.equal(it.antesCents, row.price_cents);
      assert.equal(it.depoisCents, reajustarCentavos(row.price_cents, 750));
    }
    assert.equal(prev.json.totalAntesCents, ativos.reduce((a, r) => a + r.price_cents, 0));
    assert.equal(prev.json.totalDepoisCents, prev.json.itens.reduce((a, i) => a + i.depoisCents, 0));
    for (const a of ativos) assert.equal(db.prepare("SELECT price_cents FROM services WHERE id = ?").get(a.id).price_cents, a.price_cents, "prévia não grava");

    const stale = await http("/api/admin/studio/services/reajuste", {
      ...G,
      method: "POST",
      body: { percent: "7,5", arredondar: "centavo", aplicar: true, esperado: { quantidade: prev.json.quantidade, totalAntesCents: prev.json.totalAntesCents, totalDepoisCents: prev.json.totalDepoisCents + 1 } },
    });
    assert.equal(stale.status, 409, "prévia diferente do que seria gravado: não aplica");
    assert.equal(stale.json.code, "PREVIEW_STALE");
    for (const a of ativos) assert.equal(db.prepare("SELECT price_cents FROM services WHERE id = ?").get(a.id).price_cents, a.price_cents, "409 não grava");
    const ap = await http("/api/admin/studio/services/reajuste", {
      ...G,
      method: "POST",
      body: { percent: "7,5", arredondar: "centavo", aplicar: true, esperado: { quantidade: prev.json.quantidade, totalAntesCents: prev.json.totalAntesCents, totalDepoisCents: prev.json.totalDepoisCents } },
    });
    assert.equal(ap.status, 200);
    assert.equal(ap.json.aplicado, true);
    for (const it of prev.json.itens) {
      assert.equal(db.prepare("SELECT price_cents FROM services WHERE id = ?").get(it.id).price_cents, it.depoisCents, "aplicado = prévia");
    }
    assert.ok(db.prepare("SELECT 1 FROM audit_log WHERE action = 'services.price_adjust' AND clinic_id = ?").get(odonto), "fica na auditoria");

    // Só os escolhidos, -90% e arredondando a R$ 1: o sinal (R$ 50) é cortado para o novo preço.
    const corte = await http("/api/admin/studio/services/reajuste", { ...G, method: "POST", body: { percent: "-90", arredondar: "real", serviceIds: [resinaId], aplicar: true } });
    assert.equal(corte.json.quantidade, 1);
    const resina = db.prepare("SELECT price_cents, deposit_cents FROM services WHERE id = ?").get(resinaId);
    const esperado = reajustarCentavos(reajustarCentavos(25000, 750), -9000, "real");
    assert.equal(esperado, 2700, "268,75 - 90% = 26,875 -> 26,88 -> R$ 27");
    assert.equal(resina.price_cents, esperado);
    assert.equal(resina.deposit_cents, 2700, "sinal de R$ 50 virou R$ 27");
  });

  await test("HTTP: reajuste por grupo, percentual inválido, grupo inválido e isolamento entre clínicas", async () => {
    const g = await http("/api/admin/studio/services/reajuste", { ...G, method: "POST", body: { percent: "10", odontoGroup: "Periodontia" } });
    assert.equal(g.status, 200);
    assert.equal(g.json.quantidade, 1, "só a raspagem");
    assert.equal(g.json.itens[0].name, ODONTO_CATALOGO.find((p) => p.key === "raspagem-sub").nome);
    for (const percent of ["abc", "7,555", "600", "-95"]) {
      const r = await http("/api/admin/studio/services/reajuste", { ...G, method: "POST", body: { percent } });
      assert.equal(r.status, 400, percent);
    }
    assert.equal((await http("/api/admin/studio/services/reajuste", { ...G, method: "POST", body: { percent: "5", odontoGroup: "Inventado" } })).status, 400);
    assert.ok(outra, "demo tem outra clínica para testar isolamento");
    {
      const alheio = db.prepare("SELECT id, price_cents FROM services WHERE clinic_id = ? AND active = 1 LIMIT 1").get(outra);
      const r = await http("/api/admin/studio/services/reajuste", { ...G, method: "POST", body: { percent: "50", serviceIds: [alheio.id], aplicar: true } });
      assert.equal(r.status, 400, "serviço de outra clínica não entra");
      assert.equal(db.prepare("SELECT price_cents FROM services WHERE id = ?").get(alheio.id).price_cents, alheio.price_cents);
    }
  });

  await test("HTTP: planilha CSV com BOM, cabeçalho, TUSS e preço em reais", async () => {
    const r = await fetch(BASE + "/api/admin/studio/services.csv", { headers: { Cookie: gestao.cookie, "X-Clinic-Id": odonto } });
    assert.equal(r.status, 200);
    assert.match(r.headers.get("content-type"), /text\/csv/);
    assert.match(r.headers.get("content-disposition"), /attachment; filename="tabela-de-precos-[a-z0-9-]+\.csv"/);
    const buf = Buffer.from(await r.arrayBuffer());
    assert.deepEqual([...buf.subarray(0, 3)], [0xef, 0xbb, 0xbf], "BOM para o Excel abrir acentos");
    const lines = buf.toString("utf8").slice(1).trim().split("\r\n");
    assert.equal(lines[0], "Grupo;Procedimento;Código TUSS;Código SUS (SIGTAP);Unidade;Duração (min);Preço (R$);Sinal (R$)");
    const resina = lines.find((l) => l.includes("85100196"));
    assert.ok(resina, "linha da resina");
    assert.equal(resina, "Dentística;Restauração em resina composta, 1 face;85100196;;por dente;40;27,00;27,00");
  });

  await test("HTTP: recepção e consultório não mexem na tabela de preços (403)", async () => {
    for (const as of ["recepcao", "dentista"]) {
      const who = await demo(as);
      assert.equal(who.status, 200, `demo ${as}`);
      const H = { cookie: who.cookie };
      const pedidos = [
        await http("/api/admin/studio/odonto/catalogo", H),
        await http("/api/admin/studio/odonto/importar", { ...H, method: "POST", body: { itens: [{ key: "profilaxia", priceCents: 1 }] } }),
        await http("/api/admin/studio/services/reajuste", { ...H, method: "POST", body: { percent: "5", aplicar: true } }),
        await http("/api/admin/studio/services.csv", H),
      ];
      for (const r of pedidos) {
        assert.equal(r.status, 403, as);
        assert.equal(r.json?.code, "ROLE_FORBIDDEN", `${as}: barrado pelo acesso, não por outro motivo`);
      }
    }
  });
} finally {
  server.close();
  try {
    db.close();
  } catch {}
  fs.rmSync(tmp, { recursive: true, force: true });
}

console.log(`\nResultado: ${passed} passou, ${failed} falhou.\n`);
process.exit(failed > 0 ? 1 : 0);
