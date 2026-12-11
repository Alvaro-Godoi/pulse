/**
 * Odontologia clínica: periograma, retornos (recall de revisão/profilaxia) e as
 * preferências da clínica odontológica (intervalo padrão, texto do lembrete e
 * módulos do menu que a clínica não usa).
 *
 * Montado em /api/admin/odonto. Quem pode o quê:
 * - Periograma é dado clínico: profissional, enfermagem e gestão leem; profissional e gestão gravam.
 * - Retornos: a recepção (quem liga e manda WhatsApp) e quem atende usam; o intervalo do
 *   paciente é decisão clínica, mas a recepção pode adiar e registrar contato.
 * - Configuração: todos leem (o menu precisa), só a gestão muda.
 */
import express from "express";
import { hasAccess, hasClinicalAccess } from "./auth.mjs";
import { makeId, normalizePhoneDigits } from "./db.mjs";
import { audit, origemDoPainel } from "./security.mjs";
import { sanitizePeriograma, summarizePeriograma, suggestedRecallMonths } from "../src/lib/periograma.mjs";
import {
  DEFAULT_RECALL_MONTHS,
  DEFAULT_RECALL_TEMPLATE,
  DEFAULT_WINDOW_DAYS,
  isValidDateStr,
  recallStatus,
  renderRecallMessage,
  sortRecalls,
  toSaoPauloDateStr,
} from "../src/lib/retornos.mjs";

/** Módulos que a clínica pode tirar do menu. Os essenciais (agenda, pacientes, caixa...) nunca. */
export const OPTIONAL_SECTIONS = ["sus", "bpa", "consulta", "pedagio", "agencia", "crm", "radar", "relatorios", "contratos", "site", "ia"];
/** Preset "clínica odontológica": esconde o que é de faturamento SUS e o que não é da clínica. */
export const DENTAL_PRESET_HIDDEN = ["sus", "bpa", "consulta", "pedagio"];

export function ensureOdontoSchema(db) {
  db.exec(`
    CREATE TABLE IF NOT EXISTS periogramas (
      id TEXT PRIMARY KEY,
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      professional_id TEXT DEFAULT NULL REFERENCES professionals(id) ON DELETE SET NULL,
      exam_date TEXT NOT NULL,
      status TEXT NOT NULL DEFAULT 'draft',
      data_json TEXT NOT NULL DEFAULT '{}',
      summary_json TEXT NOT NULL DEFAULT '{}',
      created_by_user TEXT NOT NULL DEFAULT '',
      created_by TEXT NOT NULL DEFAULT '',
      finalized_at TEXT DEFAULT NULL,
      created_at TEXT NOT NULL,
      updated_at TEXT NOT NULL
    );
    CREATE INDEX IF NOT EXISTS idx_periogramas_patient ON periogramas(clinic_id, patient_id, exam_date);
    CREATE TABLE IF NOT EXISTS odonto_retornos (
      clinic_id TEXT NOT NULL REFERENCES clinics(id) ON DELETE CASCADE,
      patient_id TEXT NOT NULL REFERENCES patients(id) ON DELETE CASCADE,
      interval_months INTEGER DEFAULT NULL,
      snooze_until TEXT DEFAULT NULL,
      last_contact_at TEXT DEFAULT NULL,
      last_contact_channel TEXT NOT NULL DEFAULT '',
      last_contact_by TEXT NOT NULL DEFAULT '',
      contact_count INTEGER NOT NULL DEFAULT 0,
      note TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL,
      PRIMARY KEY (clinic_id, patient_id)
    );
    CREATE TABLE IF NOT EXISTS odonto_config (
      clinic_id TEXT PRIMARY KEY REFERENCES clinics(id) ON DELETE CASCADE,
      recall_months INTEGER NOT NULL DEFAULT ${DEFAULT_RECALL_MONTHS},
      recall_window_days INTEGER NOT NULL DEFAULT ${DEFAULT_WINDOW_DAYS},
      recall_template TEXT NOT NULL DEFAULT '',
      hidden_sections TEXT NOT NULL DEFAULT '',
      updated_at TEXT NOT NULL
    );
  `);
}

function nowIso() {
  return new Date().toISOString();
}

function todaySp() {
  return toSaoPauloDateStr(new Date().toISOString());
}

function readConfig(db, clinicId) {
  const row = db.prepare("SELECT * FROM odonto_config WHERE clinic_id = ?").get(clinicId);
  const hidden = String(row?.hidden_sections || "")
    .split(",")
    .map((s) => s.trim())
    .filter((s) => OPTIONAL_SECTIONS.includes(s));
  return {
    recallMonths: row?.recall_months || DEFAULT_RECALL_MONTHS,
    recallWindowDays: row?.recall_window_days ?? DEFAULT_WINDOW_DAYS,
    recallTemplate: row?.recall_template || DEFAULT_RECALL_TEMPLATE,
    recallTemplateIsDefault: !row?.recall_template,
    hiddenSections: [...new Set(hidden)],
    optionalSections: OPTIONAL_SECTIONS,
    dentalPreset: DENTAL_PRESET_HIDDEN,
  };
}

function formatPeriograma(row) {
  let data = {};
  let summary = {};
  try { data = JSON.parse(row.data_json || "{}"); } catch {}
  try { summary = JSON.parse(row.summary_json || "{}"); } catch {}
  return {
    id: row.id,
    patientId: row.patient_id,
    professionalId: row.professional_id,
    professionalName: row.professional_name || "",
    professionalRegistry: row.professional_registry || "",
    examDate: row.exam_date,
    status: row.status,
    data,
    summary,
    createdBy: row.created_by,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    finalizedAt: row.finalized_at,
  };
}

/** Um bloco leve do resumo para listas (sem o detalhe por dente). */
function lightSummary(summary) {
  return { indices: summary?.indices || null, diagnostico: summary?.diagnostico || null };
}

export function createOdontoRouter(db, { requireAuth, activeClinic, wa = null, team = null }) {
  ensureOdontoSchema(db);
  const router = express.Router();
  router.use(requireAuth, activeClinic);

  const deny = (res, msg = "Seu acesso nesta clínica não inclui esta ação.") => res.status(403).json({ error: msg, code: "ROLE_FORBIDDEN" });
  const notFound = (res, msg = "Não encontrado.") => res.status(404).json({ error: msg, code: "NOT_FOUND" });
  const bad = (res, msg, code = "INVALID") => res.status(400).json({ error: msg, code });
  const who = (req) => req.user?.name || req.user?.email || "equipe";
  const canWriteClinical = (req) => hasAccess(req, "profissional");
  const canUseRecall = (req) => hasAccess(req, "recepcao", "profissional", "enfermagem");

  function getPatient(req, id) {
    return db.prepare("SELECT * FROM patients WHERE id = ? AND clinic_id = ? LIMIT 1").get(String(id || ""), req.clinic.id);
  }

  /** Mesma regra do prontuário: na clínica com carteira própria, o profissional só vê os pacientes dele. */
  function outOfScope(req, patientId) {
    if (req.clinic?.professional_scope !== "own" || !req.professionalId) return false;
    const a = req.clinicAccesses || new Set();
    if (a.has("gestao") || a.has("recepcao") || a.has("enfermagem")) return false;
    const has =
      db.prepare("SELECT 1 FROM appointments WHERE clinic_id = ? AND professional_id = ? AND patient_id = ? LIMIT 1").get(req.clinic.id, req.professionalId, patientId) ||
      db.prepare("SELECT 1 FROM clinical_notes WHERE clinic_id = ? AND professional_id = ? AND patient_id = ? LIMIT 1").get(req.clinic.id, req.professionalId, patientId) ||
      db.prepare("SELECT 1 FROM break_glass_access WHERE clinic_id = ? AND user_id = ? AND patient_id = ? AND expires_at > ? LIMIT 1").get(req.clinic.id, req.user?.id, patientId, nowIso());
    return !has;
  }

  const PERIO_SELECT = `
    SELECT g.*, pr.name AS professional_name, pr.registry AS professional_registry
    FROM periogramas g LEFT JOIN professionals pr ON pr.id = g.professional_id`;

  // ------------------------------------------------------------------ Periograma

  router.get("/pacientes/:id/periogramas", (req, res) => {
    if (!hasClinicalAccess(req)) return deny(res, "O periograma é visto pela equipe clínica.");
    const patient = getPatient(req, req.params.id);
    if (!patient) return notFound(res, "Paciente não encontrado.");
    if (outOfScope(req, patient.id)) return deny(res, "Paciente fora da sua carteira.");
    const rows = db.prepare(`${PERIO_SELECT} WHERE g.clinic_id = ? AND g.patient_id = ? ORDER BY g.exam_date DESC, g.created_at DESC`).all(req.clinic.id, patient.id);
    const items = rows.map((r) => {
      const f = formatPeriograma(r);
      return { ...f, data: undefined, summary: lightSummary(f.summary) };
    });
    res.json({ periogramas: items });
  });

  router.get("/periogramas/:id", (req, res) => {
    if (!hasClinicalAccess(req)) return deny(res, "O periograma é visto pela equipe clínica.");
    const row = db.prepare(`${PERIO_SELECT} WHERE g.id = ? AND g.clinic_id = ?`).get(req.params.id, req.clinic.id);
    if (!row) return notFound(res, "Periograma não encontrado.");
    if (outOfScope(req, row.patient_id)) return deny(res, "Paciente fora da sua carteira.");
    res.json({ periograma: formatPeriograma(row) });
  });

  function examDateFrom(body, fallback) {
    const d = String(body?.examDate || "").trim();
    if (!d) return fallback;
    return isValidDateStr(d) && d <= todaySp() ? d : null;
  }

  router.post("/pacientes/:id/periogramas", (req, res) => {
    if (!canWriteClinical(req)) return deny(res, "Quem registra o periograma é o profissional.");
    const patient = getPatient(req, req.params.id);
    if (!patient) return notFound(res, "Paciente não encontrado.");
    if (outOfScope(req, patient.id)) return deny(res, "Paciente fora da sua carteira.");
    const examDate = examDateFrom(req.body, todaySp());
    if (!examDate) return bad(res, "Data do exame inválida (não pode ser no futuro).", "INVALID_DATE");
    const data = sanitizePeriograma(req.body?.data);
    const summary = summarizePeriograma(data);
    const finalize = req.body?.status === "finalized";
    const id = makeId("per");
    const ts = nowIso();
    db.prepare(`
      INSERT INTO periogramas (id, clinic_id, patient_id, professional_id, exam_date, status, data_json, summary_json, created_by_user, created_by, finalized_at, created_at, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
    `).run(id, req.clinic.id, patient.id, req.professionalId || null, examDate, finalize ? "finalized" : "draft", JSON.stringify(data), JSON.stringify(summary), req.user?.id || "", who(req), finalize ? ts : null, ts, ts);
    audit(db, req, "odonto.periograma.created", { meta: { patientId: patient.id, periogramaId: id, finalized: finalize } });
    res.status(201).json({ periograma: formatPeriograma(db.prepare(`${PERIO_SELECT} WHERE g.id = ?`).get(id)) });
  });

  router.put("/periogramas/:id", (req, res) => {
    if (!canWriteClinical(req)) return deny(res, "Quem registra o periograma é o profissional.");
    const row = db.prepare("SELECT * FROM periogramas WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!row) return notFound(res, "Periograma não encontrado.");
    if (outOfScope(req, row.patient_id)) return deny(res, "Paciente fora da sua carteira.");
    if (row.status !== "draft") {
      return res.status(409).json({ error: "Periograma finalizado não muda. Faça um novo exame para registrar a evolução.", code: "PERIOGRAMA_FINALIZED" });
    }
    const examDate = examDateFrom(req.body, row.exam_date);
    if (!examDate) return bad(res, "Data do exame inválida (não pode ser no futuro).", "INVALID_DATE");
    const data = req.body?.data !== undefined ? sanitizePeriograma(req.body.data) : JSON.parse(row.data_json || "{}");
    const summary = summarizePeriograma(data);
    const finalize = req.body?.status === "finalized";
    const ts = nowIso();
    db.prepare("UPDATE periogramas SET exam_date = ?, data_json = ?, summary_json = ?, status = ?, finalized_at = ?, updated_at = ? WHERE id = ?").run(
      examDate,
      JSON.stringify(data),
      JSON.stringify(summary),
      finalize ? "finalized" : "draft",
      finalize ? ts : null,
      ts,
      row.id,
    );
    audit(db, req, finalize ? "odonto.periograma.finalized" : "odonto.periograma.updated", { meta: { patientId: row.patient_id, periogramaId: row.id } });
    res.json({ periograma: formatPeriograma(db.prepare(`${PERIO_SELECT} WHERE g.id = ?`).get(row.id)) });
  });

  router.delete("/periogramas/:id", (req, res) => {
    if (!canWriteClinical(req)) return deny(res);
    const row = db.prepare("SELECT * FROM periogramas WHERE id = ? AND clinic_id = ?").get(req.params.id, req.clinic.id);
    if (!row) return notFound(res, "Periograma não encontrado.");
    if (outOfScope(req, row.patient_id)) return deny(res, "Paciente fora da sua carteira.");
    if (row.status !== "draft") {
      return res.status(409).json({ error: "Periograma finalizado faz parte do prontuário e não pode ser apagado.", code: "PERIOGRAMA_FINALIZED" });
    }
    db.prepare("DELETE FROM periogramas WHERE id = ?").run(row.id);
    audit(db, req, "odonto.periograma.deleted", { meta: { patientId: row.patient_id, periogramaId: row.id } });
    res.json({ ok: true });
  });

  // ------------------------------------------------------------------ Retornos

  function recallRow(clinicId, patientId) {
    return db.prepare("SELECT * FROM odonto_retornos WHERE clinic_id = ? AND patient_id = ?").get(clinicId, patientId);
  }

  function upsertRecall(clinicId, patientId, patch) {
    const cur = recallRow(clinicId, patientId);
    const next = {
      interval_months: cur?.interval_months ?? null,
      snooze_until: cur?.snooze_until ?? null,
      last_contact_at: cur?.last_contact_at ?? null,
      last_contact_channel: cur?.last_contact_channel ?? "",
      last_contact_by: cur?.last_contact_by ?? "",
      contact_count: cur?.contact_count ?? 0,
      note: cur?.note ?? "",
      ...patch,
    };
    db.prepare(`
      INSERT INTO odonto_retornos (clinic_id, patient_id, interval_months, snooze_until, last_contact_at, last_contact_channel, last_contact_by, contact_count, note, updated_at)
      VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?)
      ON CONFLICT(clinic_id, patient_id) DO UPDATE SET
        interval_months = excluded.interval_months, snooze_until = excluded.snooze_until,
        last_contact_at = excluded.last_contact_at, last_contact_channel = excluded.last_contact_channel,
        last_contact_by = excluded.last_contact_by, contact_count = excluded.contact_count,
        note = excluded.note, updated_at = excluded.updated_at
    `).run(clinicId, patientId, next.interval_months, next.snooze_until, next.last_contact_at, next.last_contact_channel, next.last_contact_by, next.contact_count, next.note, nowIso());
    return recallRow(clinicId, patientId);
  }

  function formatRecallRow(r) {
    return {
      intervalMonths: r?.interval_months ?? null,
      snoozeUntil: r?.snooze_until ?? null,
      lastContactAt: r?.last_contact_at ?? null,
      lastContactChannel: r?.last_contact_channel || "",
      lastContactBy: r?.last_contact_by || "",
      contactCount: r?.contact_count ?? 0,
      note: r?.note || "",
    };
  }

  /** Monta a lista de retornos da clínica (uma linha por paciente com visita ou ajuste). */
  function buildRecallList(req) {
    const clinic = req.clinic;
    const cfg = readConfig(db, clinic.id);
    const today = todaySp();
    const todayStart = `${today}T00:00:00`;
    const patients = db
      .prepare(`
        SELECT p.id, p.name, p.phone, p.last_visit_at,
          (SELECT MAX(a.starts_at) FROM appointments a WHERE a.clinic_id = p.clinic_id AND a.patient_id = p.id AND a.status = 'completed' AND a.kind != 'block') AS last_completed,
          (SELECT MIN(a.starts_at) FROM appointments a WHERE a.clinic_id = p.clinic_id AND a.patient_id = p.id AND a.starts_at >= ? AND a.status NOT IN ('cancelled', 'no_show') AND a.kind != 'block') AS next_appt
        FROM patients p
        WHERE p.clinic_id = ?
      `)
      .all(todayStart, clinic.id);
    const recalls = new Map(db.prepare("SELECT * FROM odonto_retornos WHERE clinic_id = ?").all(clinic.id).map((r) => [r.patient_id, r]));
    // Sugestão pelo último periograma finalizado (manutenção periodontal costuma ser a cada 3 meses).
    const lastPerio = new Map();
    for (const r of db.prepare("SELECT patient_id, summary_json, exam_date FROM periogramas WHERE clinic_id = ? AND status = 'finalized' ORDER BY exam_date ASC, created_at ASC").all(clinic.id)) {
      try { lastPerio.set(r.patient_id, JSON.parse(r.summary_json || "{}")); } catch {}
    }
    const origin = origemDoPainel(req) || "";
    const link = clinic.slug ? `${origin}/c/${clinic.slug}` : "";
    const items = [];
    for (const p of patients) {
      const visits = [toSaoPauloDateStr(p.last_completed), toSaoPauloDateStr(p.last_visit_at)].filter(Boolean).filter((d) => d <= today);
      const lastVisitDate = visits.length ? visits.sort().at(-1) : null;
      const r = recalls.get(p.id);
      const suggested = lastPerio.has(p.id) ? suggestedRecallMonths(lastPerio.get(p.id)) : null;
      const intervalMonths = r?.interval_months || cfg.recallMonths;
      const st = recallStatus({
        lastVisitDate,
        intervalMonths,
        today,
        nextAppointmentDate: toSaoPauloDateStr(p.next_appt),
        snoozeUntil: r?.snooze_until || null,
        windowDays: cfg.recallWindowDays,
      });
      if (st.status === "sem_historico" && !r) continue;
      const message = renderRecallMessage(cfg.recallTemplate, {
        nome: p.name,
        clinica: clinic.name,
        meses: st.monthsSinceVisit ?? 0,
        link,
        dataRetorno: st.dueDate,
      });
      const digits = normalizePhoneDigits(p.phone);
      items.push({
        patientId: p.id,
        name: p.name,
        phone: p.phone || "",
        hasPhone: digits.length >= 12 && digits.length <= 15,
        lastVisitDate,
        ...st,
        intervalIsCustom: Boolean(r?.interval_months),
        suggestedMonths: suggested,
        ...formatRecallRow(r),
        intervalMonths: st.intervalMonths,
        message,
        whatsappUrl: digits.length >= 12 && digits.length <= 15 ? `https://wa.me/${digits}?text=${encodeURIComponent(message)}` : null,
      });
    }
    const counts = { vencido: 0, a_vencer: 0, adiado: 0, em_dia: 0, agendado: 0, sem_historico: 0 };
    for (const i of items) counts[i.status] = (counts[i.status] || 0) + 1;
    return { today, items: sortRecalls(items), counts, config: { recallMonths: cfg.recallMonths, recallWindowDays: cfg.recallWindowDays } };
  }

  router.get("/retornos", (req, res) => {
    if (!canUseRecall(req)) return deny(res);
    res.json(buildRecallList(req));
  });

  router.put("/retornos/:patientId", (req, res) => {
    if (!canUseRecall(req)) return deny(res);
    const patient = getPatient(req, req.params.patientId);
    if (!patient) return notFound(res, "Paciente não encontrado.");
    const body = req.body || {};
    const patch = {};
    if (body.intervalMonths !== undefined) {
      // Intervalo é conduta clínica: a recepção não muda.
      if (!hasAccess(req, "profissional")) return deny(res, "O intervalo de retorno é definido por quem atende.");
      if (body.intervalMonths === null) patch.interval_months = null;
      else {
        const n = Number(body.intervalMonths);
        if (!Number.isInteger(n) || n < 1 || n > 24) return bad(res, "Intervalo deve ser de 1 a 24 meses.", "INVALID_INTERVAL");
        patch.interval_months = n;
      }
    }
    if (body.snoozeUntil !== undefined) {
      if (body.snoozeUntil === null || body.snoozeUntil === "") patch.snooze_until = null;
      else {
        const d = String(body.snoozeUntil);
        if (!isValidDateStr(d)) return bad(res, "Data para lembrar de novo é inválida.", "INVALID_DATE");
        patch.snooze_until = d;
      }
    }
    if (body.note !== undefined) patch.note = String(body.note || "").trim().slice(0, 300);
    const row = upsertRecall(req.clinic.id, patient.id, patch);
    audit(db, req, "odonto.retorno.updated", { meta: { patientId: patient.id, fields: Object.keys(patch) } });
    res.json({ retorno: formatRecallRow(row) });
  });

  router.post("/retornos/:patientId/contato", (req, res) => {
    if (!canUseRecall(req)) return deny(res);
    const patient = getPatient(req, req.params.patientId);
    if (!patient) return notFound(res, "Paciente não encontrado.");
    const channel = ["whatsapp", "whatsapp_link", "telefone", "presencial", "outro"].includes(String(req.body?.channel)) ? String(req.body.channel) : "outro";
    const cur = recallRow(req.clinic.id, patient.id);
    const row = upsertRecall(req.clinic.id, patient.id, {
      last_contact_at: nowIso(),
      last_contact_channel: channel,
      last_contact_by: who(req),
      contact_count: (cur?.contact_count || 0) + 1,
    });
    audit(db, req, "odonto.retorno.contacted", { meta: { patientId: patient.id, channel } });
    res.json({ retorno: formatRecallRow(row) });
  });

  /** Manda o lembrete pela conversa do WhatsApp da clínica (fica registrado em Conversas). */
  router.post("/retornos/:patientId/enviar", async (req, res) => {
    if (!hasAccess(req, "recepcao")) return deny(res, "Quem manda mensagem pelo WhatsApp da clínica é a recepção.");
    if (req.verComo) return deny(res, "Modo visitante: só para ver.");
    if (!wa || !team) return res.status(503).json({ error: "WhatsApp indisponível neste servidor.", code: "WA_UNAVAILABLE" });
    const patient = getPatient(req, req.params.patientId);
    if (!patient) return notFound(res, "Paciente não encontrado.");
    const text = String(req.body?.text || "").trim().slice(0, 1500);
    if (!text) return bad(res, "Escreva a mensagem.", "EMPTY");
    const digits = normalizePhoneDigits(patient.phone);
    if (digits.length < 12 || digits.length > 15) return bad(res, "Esse paciente está sem telefone válido na ficha.", "INVALID_PHONE");
    try {
      const contact = wa.upsertContact(req.clinic.id, { phone: digits, name: patient.name });
      if (!contact.patient_id) db.prepare("UPDATE wa_contacts SET patient_id = ? WHERE id = ?").run(patient.id, contact.id);
      const msg = await wa.sendText(req.clinic.id, contact.id, team.sign(req.clinic.id, req.user, text), {
        author: req.user.name,
        userId: req.user.id,
        meta: { recall: true },
      });
      const sent = msg.status !== "failed";
      let retorno = formatRecallRow(recallRow(req.clinic.id, patient.id));
      if (sent) {
        const cur = recallRow(req.clinic.id, patient.id);
        retorno = formatRecallRow(
          upsertRecall(req.clinic.id, patient.id, { last_contact_at: nowIso(), last_contact_channel: "whatsapp", last_contact_by: who(req), contact_count: (cur?.contact_count || 0) + 1 }),
        );
      }
      audit(db, req, "odonto.retorno.sent", { meta: { patientId: patient.id, sent } });
      res.status(sent ? 201 : 502).json({
        conversationId: contact.id,
        retorno,
        ...(sent ? {} : { error: msg.error || "Não foi possível enviar agora. A mensagem ficou na conversa para tentar de novo.", code: "NOT_SENT" }),
      });
    } catch (err) {
      res.status(500).json({ error: err?.message || "Não foi possível enviar.", code: "SEND_FAILED" });
    }
  });

  // ------------------------------------------------------------------ Configuração

  router.get("/config", (req, res) => {
    res.json({ config: readConfig(db, req.clinic.id) });
  });

  router.put("/config", (req, res) => {
    if (!req.clinicAccesses?.has("gestao")) return deny(res, "Só a gestão muda as preferências da clínica.");
    const body = req.body || {};
    const cur = readConfig(db, req.clinic.id);
    let months = cur.recallMonths;
    if (body.recallMonths !== undefined) {
      const n = Number(body.recallMonths);
      if (!Number.isInteger(n) || n < 1 || n > 24) return bad(res, "Intervalo padrão deve ser de 1 a 24 meses.", "INVALID_INTERVAL");
      months = n;
    }
    let windowDays = cur.recallWindowDays;
    if (body.recallWindowDays !== undefined) {
      const n = Number(body.recallWindowDays);
      if (!Number.isInteger(n) || n < 0 || n > 120) return bad(res, "Aviso antecipado deve ser de 0 a 120 dias.", "INVALID_WINDOW");
      windowDays = n;
    }
    let template = cur.recallTemplateIsDefault ? "" : cur.recallTemplate;
    if (body.recallTemplate !== undefined) {
      template = String(body.recallTemplate || "").trim().slice(0, 1000);
      if (template === DEFAULT_RECALL_TEMPLATE) template = "";
    }
    let hidden = cur.hiddenSections;
    if (body.hiddenSections !== undefined) {
      if (!Array.isArray(body.hiddenSections)) return bad(res, "Lista de módulos inválida.");
      hidden = [...new Set(body.hiddenSections.map(String).filter((s) => OPTIONAL_SECTIONS.includes(s)))];
    }
    db.prepare(`
      INSERT INTO odonto_config (clinic_id, recall_months, recall_window_days, recall_template, hidden_sections, updated_at)
      VALUES (?, ?, ?, ?, ?, ?)
      ON CONFLICT(clinic_id) DO UPDATE SET recall_months = excluded.recall_months, recall_window_days = excluded.recall_window_days,
        recall_template = excluded.recall_template, hidden_sections = excluded.hidden_sections, updated_at = excluded.updated_at
    `).run(req.clinic.id, months, windowDays, template, hidden.join(","), nowIso());
    audit(db, req, "odonto.config.updated", { meta: { recallMonths: months, hidden } });
    res.json({ config: readConfig(db, req.clinic.id) });
  });

  return router;
}
