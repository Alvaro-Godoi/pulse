/**
 * Rotas da tabela odontológica (só a gestão alcança: ver isAllowedByAccess em auth.mjs).
 *   GET  /studio/odonto/catalogo   catálogo + o que a clínica já adicionou
 *   POST /studio/odonto/importar   adiciona procedimentos do catálogo com o preço da clínica
 *   POST /studio/services/reajuste prévia ou aplicação de reajuste percentual de preços
 *   GET  /studio/services.csv      tabela de preços da clínica para Excel/planilha
 */
import express from "express";
import { createActiveClinicMiddleware, createRequireAuth } from "./auth.mjs";
import { makeId } from "./db.mjs";
import { audit } from "./security.mjs";
import {
  ARREDONDAMENTOS,
  ODONTO_CATALOGO,
  ODONTO_GRUPOS,
  ODONTO_UNIDADES,
  categoriaDoGrupo,
  limparGrupo,
  percentualParaBp,
  procedimentoOdonto,
  reajustarCentavos,
} from "./odonto-procedimentos.mjs";

/** Teto de preço de um item: R$ 1.000.000,00. Evita valor digitado errado com zeros a mais. */
export const PRECO_MAXIMO_CENTAVOS = 100_000_000;

function centavosValidos(raw, campo) {
  const n = Number(raw ?? 0);
  if (!Number.isFinite(n) || n < 0 || !Number.isInteger(n) || n > PRECO_MAXIMO_CENTAVOS) {
    throw Object.assign(new Error(`${campo} inválido: use um valor entre R$ 0,00 e R$ 1.000.000,00.`), { status: 400, code: "INVALID_PRICE" });
  }
  return n;
}

/** 123456 -> "1234,56" (sem separador de milhar, para planilha ler como número). */
export function centavosParaCsv(cents) {
  const c = Math.round(Number(cents) || 0);
  const neg = c < 0;
  const abs = Math.abs(c);
  return `${neg ? "-" : ""}${Math.floor(abs / 100)},${String(abs % 100).padStart(2, "0")}`;
}

/** Célula CSV com ; e aspas; neutraliza fórmula (=, +, -, @) para não executar no Excel. */
export function celulaCsv(value) {
  let s = String(value ?? "");
  if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
  if (/[";\n\r]/.test(s)) s = `"${s.replace(/"/g, '""')}"`;
  return s;
}

export function createOdontoRouter(db) {
  const router = express.Router();
  router.use("/studio/odonto", createRequireAuth(db), createActiveClinicMiddleware(db));
  router.use("/studio/services/reajuste", createRequireAuth(db), createActiveClinicMiddleware(db));
  router.use("/studio/services.csv", createRequireAuth(db), createActiveClinicMiddleware(db));

  router.get("/studio/odonto/catalogo", (req, res) => {
    const naClinica = new Map(
      db
        .prepare("SELECT id, catalog_key, active, price_cents FROM services WHERE clinic_id = ? AND catalog_key <> ''")
        .all(req.clinic.id)
        .map((r) => [r.catalog_key, r]),
    );
    const itens = ODONTO_CATALOGO.map((p) => {
      const s = naClinica.get(p.key);
      return {
        key: p.key,
        nome: p.nome,
        grupo: p.grupo,
        unidade: p.unidade,
        unidadeLabel: ODONTO_UNIDADES[p.unidade],
        tuss: p.tuss,
        fontes: p.fontes,
        duracaoMin: p.min,
        retornoDias: p.retorno,
        serviceId: s?.id || null,
        serviceActive: s ? Boolean(s.active) : null,
      };
    });
    return res.json({
      grupos: ODONTO_GRUPOS,
      unidades: ODONTO_UNIDADES,
      itens,
      fontes: {
        M: "Plan-Assiste MPU, lista de procedimentos odontológicos 2025",
        U: "Uniodonto, tabela 2026-2027 (convênio Senac SC)",
        C: "Conab, tabela referencial de odontologia 2025 (MG)",
        S: "Senado Federal (SIS), tabela de odontologia v3",
      },
      aviso:
        "Código TUSS só aparece quando duas tabelas públicas trazem o mesmo código para o mesmo procedimento. Confira na tabela TUSS vigente da ANS antes de faturar convênio.",
    });
  });

  router.post("/studio/odonto/importar", (req, res) => {
    const clinic = req.clinic;
    const lista = Array.isArray(req.body?.itens) ? req.body.itens : [];
    if (lista.length === 0) {
      return res.status(400).json({ error: "Escolha pelo menos um procedimento.", code: "EMPTY" });
    }
    if (lista.length > ODONTO_CATALOGO.length) {
      return res.status(400).json({ error: "Lista grande demais.", code: "TOO_MANY" });
    }
    const pedidos = [];
    const vistos = new Set();
    try {
      for (const raw of lista) {
        const p = procedimentoOdonto(raw?.key);
        if (!p) throw Object.assign(new Error(`Procedimento desconhecido: ${String(raw?.key || "").slice(0, 60)}`), { status: 400, code: "UNKNOWN_KEY" });
        if (vistos.has(p.key)) continue;
        vistos.add(p.key);
        const priceCents = centavosValidos(raw.priceCents, `Preço de "${p.nome}"`);
        const depositCents = centavosValidos(raw.depositCents ?? 0, `Sinal de "${p.nome}"`);
        if (depositCents > priceCents) {
          throw Object.assign(new Error(`O sinal de "${p.nome}" não pode passar do preço.`), { status: 400, code: "DEPOSIT_ABOVE_PRICE" });
        }
        pedidos.push({ p, priceCents, depositCents });
      }
    } catch (err) {
      return res.status(Number(err.status) || 400).json({ error: err.message, code: err.code || "INVALID" });
    }

    const existentes = new Set(
      db.prepare("SELECT catalog_key FROM services WHERE clinic_id = ? AND catalog_key <> ''").all(clinic.id).map((r) => r.catalog_key),
    );
    const criados = [];
    const pulados = [];
    const nowIso = new Date().toISOString();
    let ordem = db.prepare("SELECT COALESCE(MAX(sort_order), 0) AS m FROM services WHERE clinic_id = ?").get(clinic.id)?.m || 0;
    const insert = db.prepare(`
      INSERT INTO services (
        id, clinic_id, name, category, description, duration_min, price_cents, deposit_cents,
        return_cycle_days, featured, active, sort_order, created_at,
        tuss_code, billing_unit, odonto_group, catalog_key
      ) VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, 0, 1, ?, ?, ?, ?, ?, ?)
    `);
    db.exec("BEGIN");
    try {
      for (const { p, priceCents, depositCents } of pedidos) {
        if (existentes.has(p.key)) {
          pulados.push(p.key);
          continue;
        }
        const id = makeId("srv");
        ordem += 1;
        insert.run(id, clinic.id, p.nome, categoriaDoGrupo(p.grupo), p.min, priceCents, depositCents, p.retorno, ordem, nowIso, p.tuss, p.unidade, p.grupo, p.key);
        criados.push(id);
      }
      db.exec("COMMIT");
    } catch (err) {
      db.exec("ROLLBACK");
      return res.status(500).json({ error: "Não foi possível adicionar os procedimentos.", code: "IMPORT_FAILED" });
    }
    audit(db, req, "services.odonto_import", { status: 201, meta: { criados: criados.length, pulados: pulados.length } });
    return res.status(201).json({ criados: criados.length, pulados, serviceIds: criados });
  });

  router.post("/studio/services/reajuste", (req, res) => {
    const clinic = req.clinic;
    const body = req.body || {};
    let bp;
    try {
      bp = percentualParaBp(body.percent);
    } catch (err) {
      return res.status(400).json({ error: err.message, code: err.code });
    }
    const arredondar = Object.prototype.hasOwnProperty.call(ARREDONDAMENTOS, body.arredondar) ? body.arredondar : "centavo";
    const ids = Array.isArray(body.serviceIds) ? [...new Set(body.serviceIds.map(String))].slice(0, 2000) : null;
    const grupo = body.odontoGroup != null && body.odontoGroup !== "" ? limparGrupo(body.odontoGroup, null) : "";
    if (grupo === null) return res.status(400).json({ error: "Grupo desconhecido.", code: "UNKNOWN_GROUP" });

    let rows = db
      .prepare("SELECT id, name, price_cents, deposit_cents, odonto_group FROM services WHERE clinic_id = ? AND active = 1 ORDER BY sort_order, name")
      .all(clinic.id);
    if (ids) {
      const set = new Set(ids);
      rows = rows.filter((r) => set.has(r.id));
    }
    if (grupo) rows = rows.filter((r) => r.odonto_group === grupo);

    const itens = rows.map((r) => {
      const novo = Math.min(reajustarCentavos(r.price_cents, bp, arredondar), PRECO_MAXIMO_CENTAVOS);
      const novoSinal = Math.min(r.deposit_cents, novo);
      return { id: r.id, name: r.name, antesCents: r.price_cents, depoisCents: novo, sinalAntesCents: r.deposit_cents, sinalDepoisCents: novoSinal };
    });
    const totalAntes = itens.reduce((a, i) => a + i.antesCents, 0);
    const totalDepois = itens.reduce((a, i) => a + i.depoisCents, 0);
    const resumo = {
      percentBp: bp,
      arredondar,
      itens,
      quantidade: itens.length,
      alterados: itens.filter((i) => i.antesCents !== i.depoisCents).length,
      totalAntesCents: totalAntes,
      totalDepoisCents: totalDepois,
      aplicado: false,
    };
    if (body.aplicar !== true) return res.json(resumo);
    if (itens.length === 0) return res.status(400).json({ error: "Nenhum serviço ativo para reajustar.", code: "EMPTY" });
    // A tela manda o que mostrou na prévia; se a tabela mudou nesse meio-tempo, não aplica às cegas.
    const esperado = body.esperado;
    if (esperado && (Number(esperado.quantidade) !== itens.length || Number(esperado.totalDepoisCents) !== totalDepois || Number(esperado.totalAntesCents) !== totalAntes)) {
      return res.status(409).json({ error: "A tabela mudou desde a prévia. Veja a prévia de novo antes de aplicar.", code: "PREVIEW_STALE" });
    }

    const upd = db.prepare("UPDATE services SET price_cents = ?, deposit_cents = ? WHERE id = ? AND clinic_id = ?");
    db.exec("BEGIN");
    try {
      for (const i of itens) upd.run(i.depoisCents, i.sinalDepoisCents, i.id, clinic.id);
      db.exec("COMMIT");
    } catch {
      db.exec("ROLLBACK");
      return res.status(500).json({ error: "Não foi possível aplicar o reajuste.", code: "ADJUST_FAILED" });
    }
    audit(db, req, "services.price_adjust", {
      status: 200,
      meta: { percentBp: bp, arredondar, quantidade: itens.length, totalAntes, totalDepois },
    });
    return res.json({ ...resumo, aplicado: true });
  });

  router.get("/studio/services.csv", (req, res) => {
    const rows = db
      .prepare("SELECT * FROM services WHERE clinic_id = ? AND active = 1 ORDER BY odonto_group = '', odonto_group, sort_order, name")
      .all(req.clinic.id);
    const head = ["Grupo", "Procedimento", "Código TUSS", "Código SUS (SIGTAP)", "Unidade", "Duração (min)", "Preço (R$)", "Sinal (R$)"];
    const lines = [head.map(celulaCsv).join(";")];
    for (const r of rows) {
      lines.push(
        [
          r.odonto_group || r.category,
          r.name,
          r.tuss_code || "",
          r.sigtap_code || "",
          ODONTO_UNIDADES[r.billing_unit] || ODONTO_UNIDADES.procedimento,
          r.duration_min,
          centavosParaCsv(r.price_cents),
          centavosParaCsv(r.deposit_cents),
        ]
          .map(celulaCsv)
          .join(";"),
      );
    }
    const slug = String(req.clinic.slug || "clinica").replace(/[^a-z0-9-]/gi, "").slice(0, 60) || "clinica";
    res.setHeader("Content-Type", "text/csv; charset=utf-8");
    res.setHeader("Content-Disposition", `attachment; filename="tabela-de-precos-${slug}.csv"`);
    return res.send("﻿" + lines.join("\r\n") + "\r\n");
  });

  return router;
}
