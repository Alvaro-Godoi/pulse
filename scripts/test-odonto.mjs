#!/usr/bin/env node
/**
 * Testes do módulo odontológico clínico: periograma, retornos (recall), modelos de receita
 * e as rotas da API. Roda com `npm run test:odonto`.
 * Cada número esperado aqui foi conferido à mão (as contas estão nos comentários).
 */
import assert from "node:assert/strict";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import {
  PERMANENT_TEETH,
  SITE_KEYS,
  areAdjacent,
  hasNonAdjacentPair,
  furcationSitesFor,
  sanitizePeriograma,
  siteNic,
  summarizePeriograma,
  gradePeriodontitis,
  comparePeriogramas,
  suggestedRecallMonths,
} from "../src/lib/periograma.mjs";
import {
  addMonthsToDateStr,
  daysBetween,
  fullMonthsBetween,
  recallStatus,
  renderRecallMessage,
  formatMonths,
  toSaoPauloDateStr,
  sortRecalls,
  isValidDateStr,
} from "../src/lib/retornos.mjs";
import { quantidadeTratamento, frascosNecessarios, RECEITAS_ODONTO } from "../src/lib/receitas-odonto.mjs";

let passed = 0;
let failed = 0;
const failures = [];

async function test(name, fn) {
  const t0 = Date.now();
  try {
    await fn();
    passed++;
    console.log(`  [OK] ${name} (${Date.now() - t0}ms)`);
  } catch (err) {
    failed++;
    failures.push({ name, err });
    console.error(`  [FAIL] ${name}: ${err?.message || err}`);
  }
}

/** Boca toda saudável: PS 2 mm e margem 1 mm acima da JCE (rec -1 → NIC 1? não: 2 + (-1) = 1). */
function boca({ ps = 2, rec = -2, ss = false } = {}) {
  const teeth = {};
  for (const t of PERMANENT_TEETH) {
    const sites = {};
    for (const k of SITE_KEYS) sites[k] = { ps, rec, ...(ss ? { ss: true } : {}) };
    teeth[t] = { sites };
  }
  return { teeth };
}

console.log("\n=== PULSO ODONTO — PERIOGRAMA, RETORNOS E RECEITAS ===\n");

// ---------------------------------------------------------------------------------- Periograma
await test("Periograma: vizinhança de dentes na arcada (11 e 21 são vizinhos; 18 e 48 não)", () => {
  assert.equal(areAdjacent("11", "21"), true);
  assert.equal(areAdjacent("11", "12"), true);
  assert.equal(areAdjacent("31", "41"), true);
  assert.equal(areAdjacent("18", "48"), false);
  assert.equal(areAdjacent("11", "13"), false);
  assert.equal(areAdjacent("28", "38"), false);
  assert.equal(hasNonAdjacentPair(["11", "12"]), false);
  assert.equal(hasNonAdjacentPair(["11", "12", "21"]), true, "12 e 21 não são vizinhos");
  assert.equal(hasNonAdjacentPair(["16", "36"]), true);
  assert.equal(PERMANENT_TEETH.length, 32);
});

await test("Periograma: furca só onde existe (molares sup. V/M/D, inf. V/L, 1º pré-molar sup. M/D)", () => {
  assert.deepEqual(furcationSitesFor("16"), ["V", "M", "D"]);
  assert.deepEqual(furcationSitesFor("27"), ["V", "M", "D"]);
  assert.deepEqual(furcationSitesFor("36"), ["V", "L"]);
  assert.deepEqual(furcationSitesFor("14"), ["M", "D"]);
  assert.deepEqual(furcationSitesFor("15"), []);
  assert.deepEqual(furcationSitesFor("11"), []);
  const s = sanitizePeriograma({ teeth: { "11": { furca: { V: 2 } }, "46": { furca: { V: 2, M: 3 } } } });
  assert.equal(s.teeth["11"], undefined, "incisivo não guarda furca");
  assert.deepEqual(s.teeth["46"].furca, { V: 2 }, "inferior não tem entrada mesial");
});

await test("Periograma: limpeza recusa valor impossível (PS negativa, decimal, texto, dente que não existe)", () => {
  const s = sanitizePeriograma({
    teeth: {
      "11": { sites: { V: { ps: -1, rec: 2 }, MV: { ps: 2.5 }, DV: { ps: "abc" }, L: { ps: "4", rec: "-1", ss: true }, ML: { ps: 25 } } },
      "19": { sites: { V: { ps: 3 } } },
      "55": { sites: { V: { ps: 3 } } },
      "12": { ausente: true, sites: { V: { ps: 9 } }, mobilidade: 2 },
      "13": { mobilidade: 4 },
    },
  });
  assert.deepEqual(s.teeth["11"].sites, { V: { rec: 2 }, L: { ps: 4, rec: -1, ss: true } });
  assert.equal(s.teeth["19"], undefined);
  assert.equal(s.teeth["55"], undefined);
  assert.deepEqual(s.teeth["12"], { ausente: true }, "dente ausente não guarda medidas");
  assert.equal(s.teeth["13"], undefined, "mobilidade só vai de 0 a 3");
});

await test("Periograma: NIC = PS + recessão, e não existe sem recessão medida", () => {
  assert.equal(siteNic({ ps: 3, rec: 2 }), 5);
  assert.equal(siteNic({ ps: 4, rec: -2 }), 2, "margem acima da JCE (hiperplasia) diminui o NIC");
  assert.equal(siteNic({ ps: 2, rec: 0 }), 2);
  assert.equal(siteNic({ ps: 5 }), null, "sem margem registrada não há NIC");
  assert.equal(siteNic({ rec: 2 }), null);
});

await test("Periograma: boca saudável (PS 2, margem 2 mm acima da JCE, sem sangramento) = saúde", () => {
  const r = summarizePeriograma(boca());
  assert.equal(r.indices.dentesPresentes, 32);
  assert.equal(r.indices.sitiosAvaliados, 192, "32 dentes × 6 sítios");
  assert.equal(r.indices.completo, true);
  assert.equal(r.indices.psMedia, 2);
  assert.equal(r.indices.nicMedia, 0, "2 + (−2) = 0");
  assert.equal(r.indices.sangramentoPct, 0);
  assert.equal(r.diagnostico.categoria, "saude");
  assert.equal(r.indices.placaPct, null, "placa não avaliada não vira 0%");
  assert.equal(suggestedRecallMonths(r), 6);
});

await test("Periograma: sangramento 10% é gengivite localizada; 30% ainda localizada; 30,2% generalizada", () => {
  // 192 sítios. 10% de 192 = 19,2 → 20 sítios = 10,4%; 19 sítios = 9,9% (saúde).
  const marcar = (n) => {
    const b = boca();
    let c = 0;
    for (const t of PERMANENT_TEETH) for (const k of SITE_KEYS) if (c < n) { b.teeth[t].sites[k].ss = true; c++; }
    return summarizePeriograma(b);
  };
  const r19 = marcar(19);
  assert.equal(r19.indices.sangramentoPct, 9.9, "19/192 = 9,895% → 9,9");
  assert.equal(r19.diagnostico.categoria, "saude");
  const r20 = marcar(20);
  assert.equal(r20.indices.sangramentoPct, 10.4, "20/192 = 10,416% → 10,4");
  assert.equal(r20.diagnostico.categoria, "gengivite");
  assert.equal(r20.diagnostico.extensao, "localizada");
  const r57 = marcar(57);
  assert.equal(r57.indices.sangramentoPct, 29.7, "57/192 = 29,6875% → 29,7");
  assert.equal(r57.diagnostico.extensao, "localizada");
  const r58 = marcar(58);
  assert.equal(r58.indices.sangramentoPct, 30.2, "58/192 = 30,208% → 30,2");
  assert.equal(r58.diagnostico.extensao, "generalizada");
});

await test("Periograma: exatamente 10% com 60 sítios conta como gengivite (limite inclusivo)", () => {
  // 10 dentes presentes, 22 ausentes: 60 sítios; 6 sangrando = 10,0%.
  const b = boca();
  const presentes = PERMANENT_TEETH.slice(0, 10);
  for (const t of PERMANENT_TEETH) if (!presentes.includes(t)) b.teeth[t] = { ausente: true };
  for (const k of SITE_KEYS) b.teeth[presentes[0]].sites[k].ss = true;
  const r = summarizePeriograma(b);
  assert.equal(r.indices.sitiosAvaliados, 60);
  assert.equal(r.indices.sangramentoPct, 10);
  assert.equal(r.diagnostico.categoria, "gengivite");
});

await test("Periograma: médias e contagens de bolsas conferidas à mão", () => {
  // Só o 16 e o 26 medidos (12 sítios); os outros 30 dentes ausentes.
  const teeth = {};
  for (const t of PERMANENT_TEETH) teeth[t] = { ausente: true };
  teeth["16"] = { sites: { DV: { ps: 5, rec: 1, ss: true }, V: { ps: 3, rec: 0 }, MV: { ps: 6, rec: 2, ss: true }, DL: { ps: 4, rec: 0 }, L: { ps: 2, rec: 0 }, ML: { ps: 4, rec: 1, ss: true } } };
  teeth["26"] = { sites: { DV: { ps: 3, rec: 0 }, V: { ps: 2, rec: 0 }, MV: { ps: 3, rec: 0 }, DL: { ps: 2, rec: 0 }, L: { ps: 2, rec: 0 }, ML: { ps: 3, rec: 0, ss: true } } };
  const r = summarizePeriograma({ teeth });
  // PS: 5+3+6+4+2+4 = 24 ; 3+2+3+2+2+3 = 15 ; total 39 / 12 = 3,25
  assert.equal(r.indices.psMedia, 3.25);
  // NIC: 6+3+8+4+2+5 = 28 ; 15 ; total 43 / 12 = 3,5833 → 3,58
  assert.equal(r.indices.nicMedia, 3.58);
  assert.equal(r.indices.sangramentoSitios, 4);
  assert.equal(r.indices.sangramentoPct, 33.3, "4/12");
  assert.equal(r.indices.ps4Sitios, 4, "5, 6, 4, 4");
  assert.equal(r.indices.ps5Sitios, 2);
  assert.equal(r.indices.ps6Sitios, 1);
  assert.equal(r.indices.bolsasSangrantes, 3, "DV 5, MV 6 e ML 4 sangram");
  assert.equal(r.dentes["16"].maxNic, 8);
  assert.equal(r.dentes["16"].maxNicInter, 8);
  assert.equal(r.dentes["26"].maxNicInter, 3);
});

await test("Periograma: perda interproximal em 2 dentes não vizinhos fecha periodontite; em 2 vizinhos não", () => {
  const vizinhos = boca();
  vizinhos.teeth["11"].sites.MV = { ps: 3, rec: 0 }; // NIC 3
  vizinhos.teeth["21"].sites.MV = { ps: 3, rec: 0 };
  const rv = summarizePeriograma(vizinhos);
  assert.notEqual(rv.diagnostico.categoria, "periodontite");
  assert.ok(rv.diagnostico.razoes.some((x) => x.includes("vizinhos")), rv.diagnostico.razoes.join(" | "));

  const separados = boca();
  separados.teeth["13"].sites.MV = { ps: 3, rec: 0 };
  separados.teeth["36"].sites.DL = { ps: 4, rec: 0 }; // NIC 4
  const rs = summarizePeriograma(separados);
  assert.equal(rs.diagnostico.categoria, "periodontite");
  assert.equal(rs.diagnostico.estagio, 2, "maior NIC interproximal 4 mm → estágio II");
  assert.equal(rs.diagnostico.extensao, "localizada", "2 de 32 dentes com NIC ≥ 3");
});

await test("Periograma: bolsa de 5 mm sem margem registrada não vira diagnóstico, e avisa", () => {
  const b = boca();
  delete b.teeth["16"].sites.MV.rec;
  b.teeth["16"].sites.MV.ps = 5;
  delete b.teeth["36"].sites.MV.rec;
  b.teeth["36"].sites.MV.ps = 5;
  const r = summarizePeriograma(b);
  assert.equal(r.indices.ps4SemRecessao, 2);
  assert.notEqual(r.diagnostico.categoria, "periodontite");
  assert.ok(r.diagnostico.razoes.some((x) => x.includes("sem margem gengival registrada")));
});

await test("Periograma: estágios pela gravidade (NIC interproximal 1–2 I, 3–4 II, ≥ 5 III)", () => {
  const com = (nic) => {
    const b = boca();
    b.teeth["16"].sites.MV = { ps: nic, rec: 0 };
    b.teeth["46"].sites.DL = { ps: nic, rec: 0 };
    return summarizePeriograma(b).diagnostico;
  };
  assert.equal(com(1).estagio, 1);
  assert.equal(com(2).estagio, 1);
  assert.equal(com(3).estagio, 2);
  assert.equal(com(4).estagio, 2);
  const d5 = com(5);
  assert.equal(d5.estagio, 3);
  assert.equal(d5.estagioRomano, "III");
  assert.equal(d5.grau.grau, "B", "sem dados, grau B por padrão");
  assert.equal(d5.titulo, "Periodontite estágio III, grau B, localizada");
});

await test("Periograma: complexidade sobe estágio (PS ≥ 6 ou furca II → III; mobilidade 2 → IV só com NIC ≥ 5)", () => {
  const base = () => {
    const b = boca();
    b.teeth["16"].sites.MV = { ps: 2, rec: 1 }; // NIC 3 → II
    b.teeth["46"].sites.DL = { ps: 2, rec: 1 };
    return b;
  };
  const ps6 = base();
  ps6.teeth["26"].sites.V = { ps: 6, rec: -3 }; // PS 6 mas NIC 3
  assert.equal(summarizePeriograma(ps6).diagnostico.estagio, 3);

  const furca = base();
  furca.teeth["36"].furca = { V: 2 };
  assert.equal(summarizePeriograma(furca).diagnostico.estagio, 3);

  const furca1 = base();
  furca1.teeth["36"].furca = { V: 1 };
  assert.equal(summarizePeriograma(furca1).diagnostico.estagio, 2, "furca grau I não muda");

  const mob = base();
  mob.teeth["11"].mobilidade = 2;
  assert.equal(summarizePeriograma(mob).diagnostico.estagio, 2, "mobilidade sozinha não leva II a IV");

  const grave = base();
  grave.teeth["16"].sites.MV = { ps: 4, rec: 2 }; // NIC 6
  grave.teeth["11"].mobilidade = 2;
  assert.equal(summarizePeriograma(grave).diagnostico.estagio, 4);
});

await test("Periograma: perda de dentes por periodontite (1–4 → III mínimo, ≥ 5 → IV) e menos de 20 dentes", () => {
  const b = boca();
  b.teeth["16"].sites.MV = { ps: 2, rec: 0 };
  b.teeth["46"].sites.DL = { ps: 2, rec: 0 };
  assert.equal(summarizePeriograma(b).diagnostico.estagio, 1);
  assert.equal(summarizePeriograma({ ...b, perdasPorPeriodontite: 1 }).diagnostico.estagio, 3);
  assert.equal(summarizePeriograma({ ...b, perdasPorPeriodontite: 4 }).diagnostico.estagio, 3);
  assert.equal(summarizePeriograma({ ...b, perdasPorPeriodontite: 5 }).diagnostico.estagio, 4);

  // 19 dentes naturais com NIC 5 → IV pela complexidade.
  const poucos = boca();
  PERMANENT_TEETH.slice(0, 13).forEach((t) => (poucos.teeth[t] = { ausente: true }));
  poucos.teeth["31"].sites.MV = { ps: 4, rec: 1 };
  poucos.teeth["36"].sites.MV = { ps: 4, rec: 1 };
  const r = summarizePeriograma(poucos);
  assert.equal(r.indices.dentesPresentes, 19);
  assert.equal(r.diagnostico.estagio, 4);
});

await test("Periograma: extensão (< 30% localizada, ≥ 30% generalizada, padrão molar-incisivo)", () => {
  // 10 de 32 dentes com NIC 5: 31,25% → generalizada; 9 → 28,1% localizada.
  const comN = (n, lista = PERMANENT_TEETH) => {
    const b = boca();
    lista.slice(0, n).forEach((t) => (b.teeth[t].sites.MV = { ps: 4, rec: 1 }));
    return summarizePeriograma(b).diagnostico;
  };
  const longe = ["18", "14", "11", "24", "28", "48", "44", "31", "34", "38", "16", "26"];
  assert.equal(comN(9, longe).extensao, "localizada");
  assert.equal(comN(10, longe).extensao, "generalizada");
  const mi = comN(4, ["16", "26", "11", "41"]);
  assert.equal(mi.extensao, "padrão molar-incisivo");
  assert.equal(comN(4, ["17", "26", "11", "41"]).extensao, "localizada", "segundo molar quebra o padrão");
});

await test("Periograma: grau A/B/C (perda óssea ÷ idade, progressão em 5 anos, fumo, diabetes)", () => {
  assert.equal(gradePeriodontitis({}).grau, "B");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 10, idade: 50 }).grau, "A", "0,2");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 12.5, idade: 50 }).grau, "B", "0,25 exato é B");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 50, idade: 50 }).grau, "B", "1,0 exato é B");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 51, idade: 50 }).grau, "C", "1,02");
  assert.equal(gradePeriodontitis({ progressaoNic5anos: 0 }).grau, "A");
  assert.equal(gradePeriodontitis({ progressaoNic5anos: 1.5 }).grau, "B");
  assert.equal(gradePeriodontitis({ progressaoNic5anos: 2 }).grau, "C");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 10, idade: 50, cigarrosDia: 5 }).grau, "B", "fumo < 10/dia sobe A para B");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 10, idade: 50, cigarrosDia: 10 }).grau, "C");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 10, idade: 50, diabetes: true, hba1c: 6.9 }).grau, "B");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 10, idade: 50, diabetes: true, hba1c: 7 }).grau, "C");
  assert.equal(gradePeriodontitis({ perdaOsseaPct: 60, idade: 50, cigarrosDia: 3 }).grau, "C", "fator de risco nunca baixa o grau");
  // Progressão direta tem precedência sobre a conta indireta.
  assert.equal(gradePeriodontitis({ progressaoNic5anos: 0, perdaOsseaPct: 60, idade: 30 }).grau, "A");
});

await test("Periograma: estado atual (instável com PS ≥ 5 ou PS ≥ 4 sangrando) e placa só se avaliada", () => {
  const b = boca();
  b.teeth["16"].sites.MV = { ps: 4, rec: 1 };
  b.teeth["46"].sites.DL = { ps: 4, rec: 1 };
  assert.equal(summarizePeriograma(b).diagnostico.estado, "estavel");
  b.teeth["46"].sites.DL.ss = true;
  assert.equal(summarizePeriograma(b).diagnostico.estado, "instavel");
  assert.equal(suggestedRecallMonths(summarizePeriograma(b)), 3);

  const p = boca();
  p.placaAvaliada = true;
  for (const k of SITE_KEYS) p.teeth["11"].sites[k].placa = true;
  for (const k of ["V", "L"]) p.teeth["21"].sites[k].placa = true;
  const r = summarizePeriograma(p);
  assert.equal(r.indices.placaSitios, 8);
  assert.equal(r.indices.placaPct, 4.2, "8/192 = 4,166%");
});

await test("Periograma: exame parcial avisa e a extensão conta só os dentes medidos", () => {
  // Só 4 dentes medidos (16, 26, 36, 46), 2 deles com NIC 5: 2 de 4 = 50% → generalizada.
  const teeth = {};
  for (const t of ["16", "26", "36", "46"]) {
    const sites = {};
    for (const k of SITE_KEYS) sites[k] = { ps: 2, rec: -2 };
    teeth[t] = { sites };
  }
  teeth["16"].sites.MV = { ps: 4, rec: 1 };
  teeth["36"].sites.MV = { ps: 4, rec: 1 };
  const r = summarizePeriograma({ teeth });
  assert.equal(r.indices.completo, false);
  assert.equal(r.indices.dentesAvaliados, 4);
  assert.ok(r.diagnostico.razoes[0].startsWith("Exame incompleto: 24 de 192 sítios medidos (28 dentes sem medida)"), r.diagnostico.razoes[0]);
  assert.equal(r.diagnostico.extensao, "generalizada");
  assert.equal(summarizePeriograma(boca()).diagnostico.razoes.some((x) => x.startsWith("Exame incompleto")), false);
});

await test("Periograma: implante fica fora dos índices dos dentes e aparece à parte", () => {
  const b = boca();
  b.teeth["36"] = { implante: true, sites: { V: { ps: 6, rec: 0, ss: true, sup: true } } };
  const r = summarizePeriograma(b);
  assert.equal(r.indices.dentesPresentes, 31);
  assert.equal(r.indices.implantes, 1);
  assert.equal(r.indices.sitiosAvaliados, 186);
  assert.equal(r.indices.psMax, 2);
  assert.deepEqual(r.implantes, [{ dente: "36", psMax: 6, sangramento: 1, supuracao: 1 }]);
});

await test("Periograma: comparação entre exames (antes × depois do tratamento)", () => {
  const antes = boca({ ps: 4, rec: 0, ss: true });
  const depois = boca({ ps: 3, rec: 0 });
  const d = comparePeriogramas(antes, depois);
  assert.equal(d.psMedia, -1);
  assert.equal(d.sangramentoPct, -100);
  assert.equal(d.ps4Sitios, -192);
  assert.equal(d.bolsasSangrantes, -192);
  assert.equal(d.placaPct, null);
});

// ---------------------------------------------------------------------------------- Retornos
await test("Retornos: soma de meses no calendário, fim de mês e ano bissexto", () => {
  assert.equal(addMonthsToDateStr("2026-01-15", 6), "2026-07-15");
  assert.equal(addMonthsToDateStr("2026-08-31", 6), "2027-02-28");
  assert.equal(addMonthsToDateStr("2027-08-31", 6), "2028-02-29", "2028 é bissexto");
  assert.equal(addMonthsToDateStr("2026-10-31", 4), "2027-02-28");
  assert.equal(addMonthsToDateStr("2026-12-10", 3), "2027-03-10");
  assert.equal(addMonthsToDateStr("2026-03-31", 12), "2027-03-31");
  assert.equal(addMonthsToDateStr("2028-02-29", 12), "2029-02-28");
  assert.throws(() => addMonthsToDateStr("2026-02-30", 1));
  assert.equal(isValidDateStr("2028-02-29"), true);
  assert.equal(isValidDateStr("2026-02-29"), false);
});

await test("Retornos: dias e meses completos entre datas", () => {
  assert.equal(daysBetween("2026-12-11", "2026-12-11"), 0);
  assert.equal(daysBetween("2026-12-11", "2027-01-10"), 30);
  assert.equal(daysBetween("2027-01-10", "2026-12-11"), -30);
  assert.equal(daysBetween("2028-02-28", "2028-03-01"), 2, "29/02 existe em 2028");
  assert.equal(daysBetween("2026-02-28", "2026-03-01"), 1);
  assert.equal(fullMonthsBetween("2026-01-15", "2026-07-14"), 5);
  assert.equal(fullMonthsBetween("2026-01-15", "2026-07-15"), 6);
  assert.equal(fullMonthsBetween("2026-01-31", "2026-02-28"), 1, "fim de mês fecha o mês");
  assert.equal(fullMonthsBetween("2026-01-31", "2026-02-27"), 0);
  assert.equal(fullMonthsBetween("2025-06-10", "2026-12-11"), 18);
});

await test("Retornos: situação do paciente (vencido, a vencer, em dia, agendado, adiado, sem histórico)", () => {
  const hoje = "2026-12-11";
  let r = recallStatus({ lastVisitDate: "2026-06-11", intervalMonths: 6, today: hoje });
  assert.equal(r.dueDate, "2026-12-11");
  assert.equal(r.daysUntilDue, 0);
  assert.equal(r.status, "a_vencer", "vence hoje ainda não está vencido");
  r = recallStatus({ lastVisitDate: "2026-06-10", intervalMonths: 6, today: hoje });
  assert.equal(r.status, "vencido");
  assert.equal(r.daysUntilDue, -1);
  assert.equal(r.monthsSinceVisit, 6);
  r = recallStatus({ lastVisitDate: "2026-07-10", intervalMonths: 6, today: hoje });
  assert.equal(r.dueDate, "2027-01-10");
  assert.equal(r.daysUntilDue, 30);
  assert.equal(r.status, "a_vencer", "30 dias entra na janela");
  r = recallStatus({ lastVisitDate: "2026-07-11", intervalMonths: 6, today: hoje });
  assert.equal(r.daysUntilDue, 31);
  assert.equal(r.status, "em_dia");
  r = recallStatus({ lastVisitDate: "2026-01-02", intervalMonths: 6, today: hoje, nextAppointmentDate: "2026-12-20" });
  assert.equal(r.status, "agendado");
  r = recallStatus({ lastVisitDate: "2026-01-02", intervalMonths: 6, today: hoje, nextAppointmentDate: "2026-12-01" });
  assert.equal(r.status, "vencido", "consulta no passado não conta como agendada");
  r = recallStatus({ lastVisitDate: "2026-01-02", intervalMonths: 6, today: hoje, snoozeUntil: "2027-01-05" });
  assert.equal(r.status, "adiado");
  r = recallStatus({ lastVisitDate: "2026-01-02", intervalMonths: 6, today: hoje, snoozeUntil: "2026-12-11" });
  assert.equal(r.status, "vencido", "adiamento que terminou hoje volta para a lista");
  assert.equal(recallStatus({ lastVisitDate: null, intervalMonths: 6, today: hoje }).status, "sem_historico");
  assert.equal(recallStatus({ lastVisitDate: "2026-09-11", intervalMonths: 3, today: hoje }).status, "a_vencer");
  assert.equal(recallStatus({ lastVisitDate: "2026-01-01", intervalMonths: 99, today: hoje }).intervalMonths, 6, "intervalo inválido volta ao padrão");
});

await test("Retornos: data de São Paulo a partir de horário UTC (virada do dia)", () => {
  assert.equal(toSaoPauloDateStr("2026-12-11T02:30:00.000Z"), "2026-12-10", "23h30 em SP ainda é dia 10");
  assert.equal(toSaoPauloDateStr("2026-12-11T03:00:00.000Z"), "2026-12-11");
  assert.equal(toSaoPauloDateStr("2026-12-11T09:00:00-03:00"), "2026-12-11");
  assert.equal(toSaoPauloDateStr("2026-12-11"), "2026-12-11");
  assert.equal(toSaoPauloDateStr("lixo"), null);
});

await test("Retornos: texto do lembrete com marcadores e ordenação por urgência", () => {
  assert.equal(formatMonths(0), "menos de 1 mês");
  assert.equal(formatMonths(1), "1 mês");
  assert.equal(formatMonths(6), "6 meses");
  assert.equal(formatMonths(12), "1 ano");
  assert.equal(formatMonths(14), "1 ano e 2 meses");
  assert.equal(formatMonths(25), "2 anos e 1 mês");
  const msg = renderRecallMessage("Oi {primeiroNome}, {clinica}: {meses}. Retorno {dataRetorno}. {link} {xyz}", {
    nome: "  Maria  Souza ",
    clinica: "Sorriso",
    meses: 7,
    link: "https://x.test/c/sorriso",
    dataRetorno: "2026-12-11",
  });
  assert.equal(msg, "Oi Maria, Sorriso: 7 meses. Retorno 11/12/2026. https://x.test/c/sorriso {xyz}");
  const sorted = sortRecalls([
    { name: "B", status: "em_dia", dueDate: "2027-05-01" },
    { name: "C", status: "vencido", dueDate: "2026-11-01" },
    { name: "A", status: "vencido", dueDate: "2026-10-01" },
    { name: "D", status: "a_vencer", dueDate: "2026-12-20" },
  ]);
  assert.deepEqual(sorted.map((x) => x.name), ["A", "C", "D", "B"]);
});

// ---------------------------------------------------------------------------------- Receitas
await test("Receitas odonto: quantidade total do tratamento e frascos", () => {
  assert.equal(quantidadeTratamento({ unidadesPorDose: 1, intervaloHoras: 8, dias: 7 }), 21);
  assert.equal(quantidadeTratamento({ unidadesPorDose: 1, intervaloHoras: 12, dias: 7 }), 14);
  assert.equal(quantidadeTratamento({ unidadesPorDose: 2, intervaloHoras: 6, dias: 3 }), 24);
  assert.equal(quantidadeTratamento({ unidadesPorDose: 1, intervaloHoras: 24, dias: 3 }), 3);
  assert.throws(() => quantidadeTratamento({ unidadesPorDose: 1, intervaloHoras: 7, dias: 3 }), "7 h não divide o dia");
  assert.throws(() => quantidadeTratamento({ unidadesPorDose: 0, intervaloHoras: 8, dias: 3 }));
  assert.deepEqual(frascosNecessarios({ mlPorUso: 15, usosPorDia: 2, dias: 7, frascoMl: 250 }), { totalMl: 210, frascos: 1 });
  assert.deepEqual(frascosNecessarios({ mlPorUso: 15, usosPorDia: 2, dias: 14, frascoMl: 250 }), { totalMl: 420, frascos: 2 });
});

await test("Receitas odonto: cada modelo tem posologia completa, quantidade coerente e tipo regulatório certo", () => {
  const porId = Object.fromEntries(RECEITAS_ODONTO.map((r) => [r.id, r]));
  assert.equal(porId.amoxicilina_7d.itens[0].quantity, "21 cápsulas");
  assert.equal(porId.amoxicilina_7d.itens[0].frequency, "de 8 em 8 horas");
  assert.equal(porId.amoxicilina_clavulanato_7d.itens[0].quantity, "14 comprimidos");
  assert.equal(porId.azitromicina_3d.itens[0].quantity, "3 comprimidos");
  assert.equal(porId.azitromicina_3d.itens[0].frequency, "1 vez ao dia");
  assert.equal(porId.dipirona.itens[0].quantity, "12 comprimidos");
  assert.equal(porId.ibuprofeno_3d.itens[0].quantity, "9 comprimidos");
  assert.equal(porId.nimesulida_3d.itens[0].quantity, "6 comprimidos");
  assert.equal(porId.clorexidina_7d.itens[0].quantity, "1 frasco de 250 mL");
  // Paracetamol 750 mg × 4 por dia = 3 g, abaixo do teto de 4 g/dia.
  assert.ok(750 * (24 / 6) <= 4000);
  for (const r of RECEITAS_ODONTO) {
    for (const it of r.itens) {
      assert.ok(it.drug && it.concentration && it.pharmaceuticalForm && it.dosage && it.frequency, `${r.id} incompleto`);
      const antibiotico = /amoxicilina|azitromicina/i.test(it.drug);
      assert.equal(it.prescriptionType, antibiotico ? "antimicrobiano" : "simples", `${r.id}: antimicrobiano exige receita de 2 vias (RDC 471/2021)`);
    }
  }
});

// ---------------------------------------------------------------------------------- HTTP
const { createApp } = await import("../server/index.mjs");
const { seedDatabase } = await import("../server/seed.mjs");

const tmpDir = fs.mkdtempSync(path.join(os.tmpdir(), "pulso-odonto-"));
process.env.PULSO_SECRET_KEY_FILE = path.join(tmpDir, ".secret.key");
process.env.PULSO_DEMO = "1";
process.env.PULSO_QUIET_SEED = "1";
process.env.PULSO_PUBLIC_RATE_MAX = "100000";
const { app, db } = await createApp({ dbPath: path.join(tmpDir, "odonto.sqlite"), silent: true, whatsappDir: tmpDir, examesDir: path.join(tmpDir, "exames"), midiaDir: path.join(tmpDir, "midia") });
seedDatabase(db);
const server = app.listen(0, "127.0.0.1");
await new Promise((r) => server.once("listening", r));
const BASE = `http://127.0.0.1:${server.address().port}`;

async function http(url, { method = "GET", headers = {}, body } = {}) {
  const res = await fetch(BASE + url, { method, headers: { ...(body !== undefined ? { "Content-Type": "application/json" } : {}), Origin: BASE, ...headers }, body: body !== undefined ? JSON.stringify(body) : undefined });
  const text = await res.text();
  let json = null;
  try { json = text ? JSON.parse(text) : null; } catch {}
  return { status: res.status, json, text };
}

async function login(as) {
  const r = await fetch(`${BASE}/api/auth/demo-login`, { method: "POST", headers: { "Content-Type": "application/json", Origin: BASE }, body: JSON.stringify(as ? { as } : {}) });
  assert.equal(r.status, 200, `login ${as || "gestão"}`);
  return { Cookie: (r.headers.get("set-cookie") || "").split(";")[0] };
}

try {
  const gestao = await login();
  const dentista = await login("dentista");
  const recepcao = await login("recepcao");
  // A equipe demo (recepção, dentista) fica na clínica demo cli_helena.
  const clinicId = "cli_helena";
  const H = (h) => ({ ...h, "X-Clinic-Id": clinicId });
  const paciente = db.prepare("SELECT id, name FROM patients WHERE clinic_id = ? ORDER BY name LIMIT 1").get(clinicId);
  assert.ok(paciente, "seed tem paciente");

  await test("API periograma: dentista grava rascunho, o servidor calcula o resumo e a recepção não vê", async () => {
    const chart = boca();
    chart.teeth["16"].sites.MV = { ps: 6, rec: 1, ss: true };
    chart.teeth["46"].sites.DL = { ps: 5, rec: 0, ss: true };
    const criado = await http(`/api/admin/odonto/pacientes/${paciente.id}/periogramas`, { method: "POST", headers: H(dentista), body: { data: chart } });
    assert.equal(criado.status, 201, criado.text);
    const p = criado.json.periograma;
    assert.equal(p.status, "draft");
    assert.equal(p.summary.diagnostico.categoria, "periodontite");
    assert.equal(p.summary.diagnostico.estagio, 3, "NIC 7 → III");
    assert.equal(p.summary.indices.sitiosAvaliados, 192);

    const lista = await http(`/api/admin/odonto/pacientes/${paciente.id}/periogramas`, { headers: H(dentista) });
    assert.equal(lista.status, 200);
    assert.equal(lista.json.periogramas.length, 1);

    const rec = await http(`/api/admin/odonto/pacientes/${paciente.id}/periogramas`, { headers: H(recepcao) });
    assert.equal(rec.status, 403, "periograma é dado clínico");
    const recPost = await http(`/api/admin/odonto/pacientes/${paciente.id}/periogramas`, { method: "POST", headers: H(recepcao), body: { data: chart } });
    assert.equal(recPost.status, 403);

    // Edita o rascunho e finaliza; depois disso não muda mais.
    chart.teeth["46"].sites.DL = { ps: 3, rec: 0 };
    const edit = await http(`/api/admin/odonto/periogramas/${p.id}`, { method: "PUT", headers: H(dentista), body: { data: chart, status: "finalized" } });
    assert.equal(edit.status, 200, edit.text);
    assert.equal(edit.json.periograma.status, "finalized");
    assert.equal(edit.json.periograma.summary.indices.ps5Sitios, 1);
    const denovo = await http(`/api/admin/odonto/periogramas/${p.id}`, { method: "PUT", headers: H(dentista), body: { data: chart } });
    assert.equal(denovo.status, 409, "exame finalizado é imutável");
    const apagar = await http(`/api/admin/odonto/periogramas/${p.id}`, { method: "DELETE", headers: H(dentista) });
    assert.equal(apagar.status, 409);
  });

  await test("API periograma: outra clínica não alcança o exame (404) e paciente inexistente dá 404", async () => {
    const outro = await http(`/api/admin/odonto/pacientes/pat_nao_existe/periogramas`, { method: "POST", headers: H(dentista), body: { data: boca() } });
    assert.equal(outro.status, 404);
    const row = db.prepare("SELECT id FROM periogramas LIMIT 1").get();
    db.prepare("UPDATE periogramas SET clinic_id = 'cli_odontoprime' WHERE id = ?").run(row.id);
    const r = await http(`/api/admin/odonto/periogramas/${row.id}`, { headers: H(dentista) });
    assert.equal(r.status, 404);
    db.prepare("UPDATE periogramas SET clinic_id = ? WHERE id = ?").run(clinicId, row.id);
  });

  await test("API retornos: lista quem venceu, a recepção registra contato e adia; intervalo por paciente", async () => {
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    // Paciente com última visita há 7 meses e sem consulta futura.
    const pid = paciente.id;
    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE patient_id = ? AND starts_at >= ?").run(pid, `${hoje}T00:00:00`);
    const seteMeses = addMonthsToDateStr(hoje, -7);
    db.prepare("UPDATE patients SET last_visit_at = ? WHERE id = ?").run(`${seteMeses}T15:00:00.000Z`, pid);
    db.prepare("UPDATE appointments SET status = 'cancelled' WHERE patient_id = ? AND status = 'completed'").run(pid);

    const lista = await http("/api/admin/odonto/retornos", { headers: H(recepcao) });
    assert.equal(lista.status, 200, lista.text);
    const item = lista.json.items.find((i) => i.patientId === pid);
    assert.ok(item, "paciente aparece");
    assert.equal(item.status, "vencido");
    assert.equal(item.lastVisitDate, seteMeses);
    assert.equal(item.dueDate, addMonthsToDateStr(seteMeses, 6));
    assert.ok(item.message.includes(paciente.name.split(/\s+/)[0]), item.message);
    assert.ok(item.whatsappUrl === null || item.whatsappUrl.startsWith("https://wa.me/"));
    assert.ok(lista.json.counts.vencido >= 1);

    const contato = await http(`/api/admin/odonto/retornos/${pid}/contato`, { method: "POST", headers: H(recepcao), body: { channel: "whatsapp_link" } });
    assert.equal(contato.status, 200, contato.text);
    assert.equal(contato.json.retorno.contactCount, 1);

    const adiar = await http(`/api/admin/odonto/retornos/${pid}`, { method: "PUT", headers: H(recepcao), body: { snoozeUntil: addMonthsToDateStr(hoje, 1) } });
    assert.equal(adiar.status, 200, adiar.text);
    const depois = (await http("/api/admin/odonto/retornos", { headers: H(recepcao) })).json.items.find((i) => i.patientId === pid);
    assert.equal(depois.status, "adiado");
    assert.equal(depois.contactCount, 1);

    const intervalo = await http(`/api/admin/odonto/retornos/${pid}`, { method: "PUT", headers: H(dentista), body: { intervalMonths: 12, snoozeUntil: null } });
    assert.equal(intervalo.status, 200, intervalo.text);
    const ok12 = (await http("/api/admin/odonto/retornos", { headers: H(gestao) })).json.items.find((i) => i.patientId === pid);
    assert.equal(ok12.intervalMonths, 12);
    assert.equal(ok12.status, "em_dia", "7 meses de 12");

    const recIntervalo = await http(`/api/admin/odonto/retornos/${pid}`, { method: "PUT", headers: H(recepcao), body: { intervalMonths: 3 } });
    assert.equal(recIntervalo.status, 403, "intervalo é conduta clínica, a recepção não muda");
    const ruim = await http(`/api/admin/odonto/retornos/${pid}`, { method: "PUT", headers: H(gestao), body: { intervalMonths: 0 } });
    assert.equal(ruim.status, 400);
    const dataRuim = await http(`/api/admin/odonto/retornos/${pid}`, { method: "PUT", headers: H(gestao), body: { snoozeUntil: "2026-02-30" } });
    assert.equal(dataRuim.status, 400);
  });

  await test("API retornos: consulta futura tira o paciente da cobrança (agendado)", async () => {
    const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
    const pid = paciente.id;
    await http(`/api/admin/odonto/retornos/${pid}`, { method: "PUT", headers: H(gestao), body: { intervalMonths: 6 } });
    const prof = db.prepare("SELECT id FROM professionals WHERE clinic_id = ? LIMIT 1").get(clinicId);
    const amanha = addMonthsToDateStr(hoje, 1);
    db.prepare("INSERT INTO appointments (id, clinic_id, patient_id, professional_id, kind, title, starts_at, ends_at, status, created_at, updated_at) VALUES (?, ?, ?, ?, 'consultation', 'Revisão', ?, ?, 'scheduled', ?, ?)")
      .run("apt_teste_retorno", clinicId, pid, prof.id, `${amanha}T09:00:00-03:00`, `${amanha}T09:45:00-03:00`, new Date().toISOString(), new Date().toISOString());
    const item = (await http("/api/admin/odonto/retornos", { headers: H(gestao) })).json.items.find((i) => i.patientId === pid);
    assert.equal(item.status, "agendado");
    assert.equal(item.nextAppointmentDate, amanha);
  });

  await test("API configuração odonto: só a gestão muda; intervalo padrão, texto e módulos escondidos", async () => {
    const ler = await http("/api/admin/odonto/config", { headers: H(recepcao) });
    assert.equal(ler.status, 200);
    assert.equal(ler.json.config.recallMonths, 6);
    const negar = await http("/api/admin/odonto/config", { method: "PUT", headers: H(recepcao), body: { recallMonths: 4 } });
    assert.equal(negar.status, 403);
    const salvar = await http("/api/admin/odonto/config", { method: "PUT", headers: H(gestao), body: { recallMonths: 4, recallTemplate: "Oi {primeiroNome}!", hiddenSections: ["sus", "bpa", "dashboard", "inventado"] } });
    assert.equal(salvar.status, 200, salvar.text);
    assert.equal(salvar.json.config.recallMonths, 4);
    assert.deepEqual(salvar.json.config.hiddenSections, ["sus", "bpa"], "só módulos opcionais podem ser escondidos");
    const ruim = await http("/api/admin/odonto/config", { method: "PUT", headers: H(gestao), body: { recallMonths: 30 } });
    assert.equal(ruim.status, 400);
  });
} finally {
  server.close();
  try { db.close(); } catch {}
  try { fs.rmSync(tmpDir, { recursive: true, force: true }); } catch {}
}

console.log(`\nOdonto: ${passed} passou, ${failed} falhou.\n`);
if (failed > 0) {
  for (const f of failures) console.error(`DETALHE [${f.name}]:`, f.err);
  process.exit(1);
}
