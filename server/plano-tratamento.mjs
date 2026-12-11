import { makeId, safeJsonParse } from "./db.mjs";
import {
  ITEM_STATUSES,
  MAX_INSTALLMENTS,
  PAYMENT_METHODS,
  addMonths,
  buildSchedule,
  installmentsLabelOf,
  treatmentStatusOf,
  validDate,
} from "./plano-parcelas.mjs";

export { ITEM_STATUSES, MAX_INSTALLMENTS, PAYMENT_METHODS, addMonths, buildSchedule, installmentsLabelOf, treatmentStatusOf, validDate };

/*
 * Plano de tratamento (orçamento odontológico e de outras especialidades).
 *
 * A proposta (tabela proposals) é o orçamento. Este módulo acrescenta:
 * - Etapas: cada procedimento pertence a uma etapa (ex.: "Urgência", "Restaurações").
 * - Andamento: depois de aprovado, cada procedimento fica pendente, em andamento ou concluído,
 *   e o plano fica "não iniciado", "em andamento" ou "concluído" (coluna treatment_status).
 * - Parcelamento: entrada + N parcelas mensais. Ao aprovar, cada valor vira uma cobrança
 *   pendente no Financeiro (transactions, categoria "plano").
 *
 * O status comercial da proposta (draft, sent, viewed, accepted, declined, expired) continua
 * o mesmo, para não mexer nas métricas que já contam propostas aceitas.
 */

export const DEFAULT_STAGE = { key: "s1", title: "Plano de tratamento" };

const clip = (v, n) => String(v ?? "").trim().slice(0, n);
const toInt = (v, fallback = 0) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : fallback;
};
/** Etapas do plano. Sem etapas, o plano tem uma só. */
export function cleanStages(raw) {
  const list = Array.isArray(raw) ? raw : [];
  const seen = new Set();
  const out = [];
  for (const s of list.slice(0, 12)) {
    const title = clip(typeof s === "string" ? s : s?.title, 80);
    if (!title) continue;
    let key = clip(typeof s === "object" ? s?.key : "", 20).replace(/[^a-zA-Z0-9_-]/g, "");
    if (!key || seen.has(key)) key = `s${out.length + 1}`;
    while (seen.has(key)) key = `${key}_`;
    seen.add(key);
    out.push({ key, title });
  }
  return out.length ? out : [{ ...DEFAULT_STAGE }];
}

/** Procedimentos do plano. Aceita name ou title (a tela antiga mandava title). */
export function cleanItems(raw, stages) {
  const keys = new Set(stages.map((s) => s.key));
  const list = Array.isArray(raw) ? raw : [];
  return list
    .slice(0, 200)
    .map((it) => {
      const stage = clip(it?.stage, 20);
      const tooth = clip(it?.tooth, 4).replace(/\D/g, "");
      const faces = Array.isArray(it?.faces)
        ? [...new Set(it.faces.map((f) => clip(f, 1).toUpperCase()).filter((f) => "VMODL".includes(f) && f))]
        : [];
      const status = ITEM_STATUSES.includes(it?.status) ? it.status : "pending";
      return {
        name: clip(it?.name || it?.title, 160),
        description: clip(it?.description, 300),
        qty: Math.min(999, Math.max(1, toInt(it?.qty, 1))),
        unit_cents: Math.max(0, toInt(it?.unitCents ?? it?.unit_cents, 0)),
        stage: keys.has(stage) ? stage : stages[0].key,
        tooth,
        faces,
        status,
        done_at: status === "done" ? clip(it?.done_at || it?.doneAt, 30) || null : null,
      };
    })
    .filter((it) => it.name.length > 0);
}

/**
 * Valor cobrado no Pix no momento do aceite: a entrada ou, sem entrada, a 1ª parcela
 * quando ela vence no dia. Zero quando a 1ª cobrança é para depois.
 */
export function upfrontCents(row) {
  const start = dateSaoPaulo(row.accepted_at);
  const first = scheduleOf(row, start)[0];
  return first && first.dueDate <= start ? first.amountCents : 0;
}

export function scheduleOf(row, startDate) {
  return buildSchedule({
    finalCents: row.final_cents,
    depositCents: row.deposit_cents,
    installments: row.installments_count || 1,
    firstDueDate: row.first_due_date,
    startDate,
  });
}

export function todaySaoPaulo() {
  return new Date(Date.now() - 3 * 3600 * 1000).toISOString().slice(0, 10);
}

/** Data (AAAA-MM-DD) em São Paulo de um instante ISO; sem instante, hoje. */
export function dateSaoPaulo(iso) {
  const t = iso ? Date.parse(iso) : NaN;
  return Number.isFinite(t) ? new Date(t - 3 * 3600 * 1000).toISOString().slice(0, 10) : todaySaoPaulo();
}

/**
 * Lança no Financeiro as cobranças do plano aprovado. Não faz nada se a proposta já tem
 * cobranças (aceite repetido ou contrato já criado). A primeira cobrança leva o Pix.
 * Retorna quantas cobranças foram criadas.
 */
export function createPlanCharges(db, row, { patientName = "", pixTxid = "", pixPayload = "", nowIso = new Date().toISOString() } = {}) {
  const existing = db.prepare("SELECT id FROM transactions WHERE proposal_id = ? AND status != 'cancelled' LIMIT 1").get(row.id);
  if (existing) return 0;
  const startDate = dateSaoPaulo(row.accepted_at || nowIso);
  const schedule = scheduleOf(row, startDate);
  const method = PAYMENT_METHODS.includes(row.payment_method) ? row.payment_method : "pix";
  const who = patientName ? ` (${patientName})` : "";
  const insert = db.prepare(`
    INSERT INTO transactions (
      id, clinic_id, patient_id, proposal_id, professional_id,
      type, category, description, amount_cents, method, status,
      pix_txid, pix_payload, due_date, created_at
    ) VALUES (?, ?, ?, ?, ?, 'income', 'plano', ?, ?, ?, 'pending', ?, ?, ?, ?)
  `);
  schedule.forEach((p, idx) => {
    const label =
      p.kind === "entrada" ? "Entrada" : p.of > 1 ? `Parcela ${p.number}/${p.of}` : schedule.length > 1 ? "Saldo" : "Pagamento";
    // A entrada (ou o pagamento do dia) sai no Pix do aceite; as parcelas seguem a forma escolhida.
    const isUpfront = idx === 0 && p.dueDate === startDate;
    insert.run(
      makeId("tx"),
      row.clinic_id,
      row.patient_id,
      row.id,
      row.professional_id || null,
      `${label} · ${row.title}${who}`,
      p.amountCents,
      isUpfront ? "pix" : method,
      isUpfront ? pixTxid || row.pix_txid || "" : "",
      isUpfront ? pixPayload || row.pix_payload || "" : "",
      p.dueDate,
      nowIso,
    );
  });
  return schedule.length;
}

/** Ao aprovar, o plano começa "não iniciado". */
export function markTreatmentAccepted(db, proposalId, nowIso) {
  db.prepare("UPDATE proposals SET treatment_status = CASE WHEN treatment_status = '' THEN 'not_started' ELSE treatment_status END, updated_at = ? WHERE id = ?").run(nowIso, proposalId);
}

/** Campos de plano para as respostas da API (admin e página pública). */
export function formatPlanFields(row) {
  const stages = cleanStages(safeJsonParse(row.stages_json, []));
  const keys = new Set(stages.map((s) => s.key));
  const items = safeJsonParse(row.items_json, []).map((it) => ({
    name: it.name || it.title || "",
    description: it.description || "",
    qty: Number(it.qty || 1),
    unitCents: Number(it.unit_cents ?? it.unitCents ?? 0),
    stage: keys.has(it.stage) ? it.stage : stages[0].key,
    tooth: it.tooth || "",
    faces: Array.isArray(it.faces) ? it.faces : [],
    status: ITEM_STATUSES.includes(it.status) ? it.status : "pending",
    doneAt: it.done_at || null,
  }));
  const startDate = dateSaoPaulo(row.accepted_at);
  return {
    stages,
    items,
    installmentsCount: row.installments_count || 1,
    firstDueDate: row.first_due_date || null,
    paymentMethod: row.payment_method || "pix",
    paymentSchedule: scheduleOf(row, startDate),
    treatmentStatus: row.treatment_status || (row.status === "accepted" ? "not_started" : ""),
    treatmentStartedAt: row.treatment_started_at || null,
    treatmentCompletedAt: row.treatment_completed_at || null,
  };
}
