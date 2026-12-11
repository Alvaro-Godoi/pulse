/**
 * Demonstração odontológica (só para versão de teste).
 *
 * Com PULSO_DEMO_ODONTO=1 e o modo demo ligado, a clínica de exemplo (cli_helena)
 * vira uma clínica odontológica fictícia: dentistas, tabela de procedimentos com
 * preços de exemplo, agenda e financeiro com procedimentos odontológicos, evoluções
 * com odontograma e anamnese, planos de tratamento em etapas e periogramas.
 *
 * Tudo é fictício. Roda uma vez por banco (marca em odonto_config) e não mexe em
 * nenhuma outra clínica além de tirar o acesso da conta demo à "OdontoPrime".
 */
import { makeId, makeToken } from "./db.mjs";
import { ensureOdontoSchema, DENTAL_PRESET_HIDDEN } from "./odonto-clinico.mjs";
import { ODONTO_CATALOGO, categoriaDoGrupo } from "./odonto-procedimentos.mjs";
import { cleanItems, cleanStages, createPlanCharges, markTreatmentAccepted, installmentsLabelOf } from "./plano-tratamento.mjs";
import { sanitizePeriograma, summarizePeriograma } from "../src/lib/periograma.mjs";
import { isDemoEnabled } from "./security.mjs";

export const DEMO_CLINIC_ID = "cli_helena";
export const DENTAL_CLINIC_NAME = "Clínica Sorriso Vivo · Odontologia";

export function isDentalDemo() {
  return process.env.PULSO_DEMO_ODONTO === "1" && isDemoEnabled();
}

// Preços de exemplo (R$), só para a demonstração. Cada clínica põe os seus.
const PRECOS = {
  "consulta-inicial": 180,
  consulta: 150,
  "consulta-urgencia": 220,
  "rx-periapical": 45,
  "rx-panoramica": 120,
  profilaxia: 220,
  "fluor-topico": 80,
  selante: 110,
  "resina-1f": 220,
  "resina-2f": 290,
  "resina-3f": 350,
  "endo-uni": 750,
  "endo-bi": 950,
  "endo-multi": 1250,
  "raspagem-supra": 180,
  "raspagem-sub": 320,
  "manutencao-periodontal": 260,
  "exodontia-simples": 280,
  "exodontia-incluso": 650,
  "nucleo-metalico-fundido": 450,
  "pino-pre-fabricado": 380,
  "coroa-provisoria": 250,
  "coroa-metaloceramica": 1600,
  "coroa-ceramica-pura": 2200,
  "faceta-ceramica": 2400,
  implante: 3500,
  "coroa-sobre-implante": 2300,
  "enxerto-osseo": 1800,
  "placa-oclusal": 750,
  "clareamento-consultorio": 900,
  "clareamento-caseiro": 750,
  "aparelho-fixo-instalacao": 1200,
  "aparelho-fixo-manutencao": 220,
};

const PROFISSIONAIS = [
  ["prof_helena", "Cirurgiã-Dentista · Clínica Geral e Prótese", "223208", "CRO-SP 98.214", "Responsável técnica da clínica. Clínica geral, prótese e planejamento de reabilitações."],
  ["prof_rafael", "Implantodontia e Cirurgia", "223224", "CRO-SP 101.530", "Implantes, extrações de siso e enxertos. Atende com tomografia e cirurgia guiada."],
  ["prof_camila", "Periodontia e Prevenção", "223248", "CRO-SP 112.906", "Tratamento de gengiva, raspagem, manutenção periodontal e prevenção para toda a família."],
];

// Nome antigo (medicina) → procedimento odontológico, para agenda e financeiro.
const TROCA_SERVICO = [
  [/Check-up Executivo|Check-up/i, "coroa-metaloceramica"],
  [/Consulta Clínica Completa|Consulta Clínica/i, "consulta-inicial"],
  [/Protocolo Metabólico|Programa Metabólico/i, "profilaxia"],
  [/Cardiol/i, "endo-multi"],
  [/Bioimped/i, "resina-2f"],
  [/Retorno/i, "consulta"],
];

const QUEIXAS = {
  pat_01: "Sensibilidade ao frio no lado esquerdo",
  pat_02: "Dor ao mastigar no dente 36",
  pat_03: "Quer clarear os dentes",
  pat_04: "Falta de dente atrás (46), quer implante",
  pat_05: "Gengiva sangra ao escovar",
  pat_06: "Siso inferior incomodando",
  pat_07: "Revisão e limpeza semestral",
  pat_08: "Prótese antiga machucando",
  pat_09: "Primeira consulta, nunca fez tratamento",
  pat_10: "Avaliação para aparelho",
  pat_11: "Dente da frente lascou",
  pat_12: "Range os dentes à noite (bruxismo)",
  pat_13: "Revisão periodontal",
  pat_14: "Restauração caiu",
};

function nowIso() {
  return new Date().toISOString();
}

function daysAgoIso(days, hour = 10) {
  const d = new Date(Date.now() - days * 86400000);
  const day = new Date(d.getTime() - 3 * 3600000).toISOString().slice(0, 10);
  return `${day}T${String(hour).padStart(2, "0")}:00:00-03:00`;
}

function dateOnly(daysAgo) {
  return daysAgoIso(daysAgo).slice(0, 10);
}

function serviceIdFor(svcByKey, key) {
  return svcByKey.get(key)?.id || null;
}

/** Transforma a clínica demo em odontológica. Retorna true se aplicou agora. */
export function applyDentalDemo(db) {
  if (!isDentalDemo()) return false;
  const clinic = db.prepare("SELECT * FROM clinics WHERE id = ?").get(DEMO_CLINIC_ID);
  if (!clinic) return false;
  ensureOdontoSchema(db);
  if (clinic.name === DENTAL_CLINIC_NAME) return false;

  const ts = nowIso();
  db.exec("BEGIN");
  try {
    // 1) Clínica: nome, chave Pix inexistente (ninguém paga de verdade num teste), textos do site (copiados da clínica odonto de exemplo) e módulos médicos escondidos.
    const od = db.prepare("SELECT * FROM clinics WHERE id = 'cli_odontoprime'").get();
    db.prepare(`
      UPDATE clinics SET name = ?, specialty = ?, tagline = ?, hero_headline = ?, hero_subheadline = ?,
        email = ?, pix_key = 'pix@sorrisovivo.exemplo', pix_key_type = 'email', pix_merchant_name = ?, gallery_json = COALESCE(?, gallery_json), testimonials_json = COALESCE(?, testimonials_json),
        faqs_json = COALESCE(?, faqs_json), hero_image = COALESCE(?, hero_image), tv_notice = ?, escuta_inicial = 0, updated_at = ?
      WHERE id = ?
    `).run(
      DENTAL_CLINIC_NAME,
      "Odontologia · Clínica geral, implantes e periodontia",
      "Dentista com horário pontual, orçamento claro e parcelado.",
      "Seu sorriso cuidado do diagnóstico ao último retorno.",
      "Agende online, veja o plano de tratamento por etapas e acompanhe cada sessão.",
      "contato@sorrisovivo.exemplo",
      "SORRISO VIVO ODONTOLOGIA",
      od?.gallery_json ?? null,
      od?.testimonials_json ?? null,
      od?.faqs_json ?? null,
      od?.hero_image ?? null,
      "Clínica Sorriso Vivo · Versão de demonstração, todos os dados são fictícios.",
      ts,
      DEMO_CLINIC_ID,
    );
    // Códigos Pix já gerados com a chave antiga do exemplo saem (a chave poderia existir de verdade).
    db.prepare("UPDATE appointments SET pix_payload = '' WHERE clinic_id = ?").run(DEMO_CLINIC_ID);
    db.prepare("UPDATE transactions SET pix_payload = '' WHERE clinic_id = ?").run(DEMO_CLINIC_ID);
    db.prepare("UPDATE proposals SET pix_payload = '' WHERE clinic_id = ?").run(DEMO_CLINIC_ID);
    // A conta demo só vê a clínica odontológica (sem trocar para a OdontoPrime por engano).
    db.prepare("DELETE FROM clinic_members WHERE user_id = 'usr_admin' AND clinic_id <> ?").run(DEMO_CLINIC_ID);
    db.prepare(`
      INSERT INTO odonto_config (clinic_id, hidden_sections, updated_at) VALUES (?, ?, ?)
      ON CONFLICT(clinic_id) DO UPDATE SET hidden_sections = excluded.hidden_sections, updated_at = excluded.updated_at
    `).run(DEMO_CLINIC_ID, DENTAL_PRESET_HIDDEN.join(","), ts);

    // 2) Dentistas.
    for (const [id, role, cbo, registry, bio] of PROFISSIONAIS) {
      db.prepare("UPDATE professionals SET role = ?, cbo_code = ?, specialty_key = 'odontologia', registry = ?, bio = ? WHERE id = ? AND clinic_id = ?")
        .run(role, cbo, registry, bio, id, DEMO_CLINIC_ID);
    }

    // 3) Tabela de procedimentos: tira os serviços médicos e importa os odontológicos com preço de exemplo.
    db.prepare("UPDATE services SET active = 0, featured = 0 WHERE clinic_id = ?").run(DEMO_CLINIC_ID);
    const ins = db.prepare(`
      INSERT INTO services (id, clinic_id, name, category, description, duration_min, price_cents, deposit_cents,
        return_cycle_days, featured, active, sort_order, created_at, tuss_code, billing_unit, odonto_group, catalog_key)
      VALUES (?, ?, ?, ?, '', ?, ?, ?, ?, ?, 1, ?, ?, ?, ?, ?, ?)
    `);
    const svcByKey = new Map();
    let ordem = 100;
    for (const p of ODONTO_CATALOGO) {
      const reais = PRECOS[p.key];
      if (!reais) continue;
      const id = `srv_demo_${p.key}`;
      const price = reais * 100;
      // Sinal só na avaliação inicial (como muitas clínicas fazem); o resto sem sinal.
      const deposit = p.key === "consulta-inicial" ? 5000 : 0;
      const featured = ["consulta-inicial", "profilaxia", "clareamento-consultorio", "implante"].includes(p.key) ? 1 : 0;
      ordem += 1;
      ins.run(id, DEMO_CLINIC_ID, p.nome, categoriaDoGrupo(p.grupo), p.min, price, deposit, p.retorno, featured, ordem, ts, p.tuss, p.unidade, p.grupo, p.key);
      svcByKey.set(p.key, { id, name: p.nome, price, min: p.min });
    }

    // 4) Agenda e financeiro já existentes: troca o procedimento médico pelo odontológico.
    const svcAntigos = new Map(db.prepare("SELECT id, name FROM services WHERE clinic_id = ? AND active = 0").all(DEMO_CLINIC_ID).map((s) => [s.id, s.name]));
    const trocaKey = (nome) => (TROCA_SERVICO.find(([re]) => re.test(nome || "")) || [null, "consulta"])[1];
    for (const a of db.prepare("SELECT id, service_id, title FROM appointments WHERE clinic_id = ?").all(DEMO_CLINIC_ID)) {
      const key = trocaKey(svcAntigos.get(a.service_id) || a.title);
      const s = svcByKey.get(key);
      db.prepare("UPDATE appointments SET service_id = ?, title = ?, price_cents = ?, chief_complaint = CASE WHEN chief_complaint = '' THEN '' ELSE ? END WHERE id = ?")
        .run(s.id, s.name, s.price, "Avaliação odontológica", a.id);
    }
    for (const [pid, queixa] of Object.entries(QUEIXAS)) {
      db.prepare("UPDATE patients SET chief_complaint = ? WHERE id = ? AND clinic_id = ?").run(queixa, pid, DEMO_CLINIC_ID);
    }
    for (const t of db.prepare("SELECT id, description, type, category FROM transactions WHERE clinic_id = ?").all(DEMO_CLINIC_ID)) {
      if (t.type === "expense") {
        const desc = t.category === "insumos"
          ? "Materiais odontológicos e esterilização"
          : t.category === "marketing"
            ? "Google Ads · Campanha Implantes"
            : t.category === "folha"
              ? "Folha da recepção e auxiliares (ASB)"
              : t.description;
        db.prepare("UPDATE transactions SET description = ? WHERE id = ?").run(desc, t.id);
        continue;
      }
      const s = svcByKey.get(trocaKey(t.description));
      const quem = /\(([^)]+)\)\s*$/.exec(t.description || "");
      db.prepare("UPDATE transactions SET description = ?, category = CASE WHEN category = 'plano' THEN 'consulta' ELSE category END, proposal_id = NULL WHERE id = ?")
        .run(`${s.name}${quem ? ` (${quem[1]})` : ""}`, t.id);
    }

    // 5) Prontuário médico e propostas médicas saem; problemas médicos também.
    db.prepare("DELETE FROM clinical_notes WHERE clinic_id = ?").run(DEMO_CLINIC_ID);
    db.prepare("DELETE FROM proposals WHERE clinic_id = ?").run(DEMO_CLINIC_ID);
    try {
      db.prepare("DELETE FROM patient_problems WHERE clinic_id = ?").run(DEMO_CLINIC_ID);
    } catch {
      /* tabela criada depois, pela demo do dia */
    }

    seedDentalRecords(db, svcByKey);
    setupRecalls(db);
    db.exec("COMMIT");
  } catch (err) {
    db.exec("ROLLBACK");
    throw err;
  }
  return true;
}

function insertNote(db, { patientId, profId, profName, daysAgo, title, subjective, objective, assessment, plan, teeth, anamnese, dentition = "permanente" }) {
  const at = new Date(daysAgoIso(daysAgo, 10)).toISOString();
  const id = makeId("note");
  const specialtyData = { dentition, teeth: teeth || {}, ...(anamnese ? { anamnese } : {}) };
  db.prepare(`
    INSERT INTO clinical_notes (id, clinic_id, patient_id, professional_id, author_name, note_type, title, subjective, objective, assessment, plan, content, created_at)
    VALUES (?, ?, ?, ?, ?, 'evolution', ?, ?, ?, ?, ?, '', ?)
  `).run(id, DEMO_CLINIC_ID, patientId, profId, profName, title, subjective, objective, assessment, plan, at);
  // Colunas que versões novas acrescentam (especialidade, status, data do atendimento).
  const cols = new Set(db.prepare("PRAGMA table_info(clinical_notes)").all().map((c) => c.name));
  const sets = [];
  const vals = [];
  if (cols.has("specialty_key")) { sets.push("specialty_key = ?"); vals.push("odontologia"); }
  if (cols.has("specialty_data_json")) { sets.push("specialty_data_json = ?"); vals.push(JSON.stringify(specialtyData)); }
  if (cols.has("status")) { sets.push("status = ?"); vals.push("finalized"); }
  if (cols.has("finalized_at")) { sets.push("finalized_at = ?"); vals.push(at); }
  if (cols.has("updated_at")) { sets.push("updated_at = ?"); vals.push(at); }
  if (cols.has("encounter_at")) { sets.push("encounter_at = ?"); vals.push(at); }
  if (cols.has("encounter_modality")) { sets.push("encounter_modality = ?"); vals.push("presencial"); }
  if (sets.length) db.prepare(`UPDATE clinical_notes SET ${sets.join(", ")} WHERE id = ?`).run(...vals, id);
  return id;
}

function insertPlan(db, svcByKey, { patientId, patientName, profId, title, stages, items, discountReais = 0, depositReais = 0, installments = 1, status = "sent", accepted = false, doneCount = 0, daysAgo = 2 }) {
  const cleanSt = cleanStages(stages);
  const raw = items.map(([key, stage, tooth, faces = []]) => {
    const s = svcByKey.get(key);
    return { name: s.name, qty: 1, unitCents: s.price, stage, tooth, faces };
  });
  const its = cleanItems(raw, cleanSt).map((it, i) => ({
    ...it,
    status: i < doneCount ? "done" : "pending",
    done_at: i < doneCount ? new Date(daysAgoIso(Math.max(0, daysAgo - 3 - i))).toISOString() : null,
  }));
  const total = its.reduce((a, it) => a + it.qty * it.unit_cents, 0);
  const discount = discountReais * 100;
  const finalCents = total - discount;
  const deposit = depositReais * 100;
  const id = makeId("prop");
  const created = new Date(daysAgoIso(daysAgo, 11)).toISOString();
  const acceptedAt = accepted ? new Date(daysAgoIso(Math.max(0, daysAgo - 1), 15)).toISOString() : null;
  const validUntil = new Date(Date.now() + 15 * 86400000).toISOString().slice(0, 10);
  db.prepare(`
    INSERT INTO proposals (id, clinic_id, patient_id, professional_id, token, title, summary, items_json, total_cents, discount_cents,
      final_cents, deposit_cents, installments_label, guarantee_text, status, valid_until, sent_at, accepted_at, created_at, updated_at,
      stages_json, installments_count, first_due_date, payment_method)
    VALUES (?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, ?, NULL, ?)
  `).run(
    id, DEMO_CLINIC_ID, patientId, profId, `prop_${makeToken(10)}`, title,
    "Plano montado a partir do odontograma. Valores de exemplo.",
    JSON.stringify(its), total, discount, finalCents, deposit,
    installmentsLabelOf({ finalCents, depositCents: deposit, installments }),
    "Garantia de 1 ano nas restaurações e próteses, com revisão gratuita em 90 dias.",
    accepted ? "accepted" : status, validUntil, created, acceptedAt, created, created,
    JSON.stringify(cleanSt), installments, "cartao_credito",
  );
  if (accepted) {
    const row = db.prepare("SELECT * FROM proposals WHERE id = ?").get(id);
    createPlanCharges(db, row, { patientName, nowIso: acceptedAt });
    markTreatmentAccepted(db, id, acceptedAt);
    // A entrada foi paga no dia do aceite.
    const first = db.prepare("SELECT id FROM transactions WHERE proposal_id = ? ORDER BY due_date ASC, rowid ASC LIMIT 1").get(id);
    if (first && deposit > 0) db.prepare("UPDATE transactions SET status = 'paid', paid_at = ?, method = 'pix' WHERE id = ?").run(acceptedAt, first.id);
    if (doneCount > 0) {
      const allDone = doneCount >= its.length;
      db.prepare("UPDATE proposals SET treatment_status = ?, treatment_started_at = ?, treatment_completed_at = ? WHERE id = ?")
        .run(allDone ? "completed" : "in_progress", its[0].done_at, allDone ? its.at(-1).done_at : null, id);
    }
  }
  return id;
}

function perioData(spec) {
  // spec: { default: [ps, rec], teeth: { "16": { ps: [..6], rec: [..6], ss: [..sites], mob } }, ausentes: [] }
  const teeth = {};
  const order = ["DV", "V", "MV", "DL", "L", "ML"];
  const all = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28",
    "48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
  for (const t of all) {
    if ((spec.ausentes || []).includes(t)) {
      teeth[t] = { ausente: true };
      continue;
    }
    const custom = spec.teeth?.[t];
    const sites = {};
    order.forEach((k, i) => {
      const ps = custom?.ps ? custom.ps[i] : spec.default[0];
      const rec = custom?.rec ? custom.rec[i] : spec.default[1];
      const site = { ps, rec };
      if (custom?.ss?.includes(k)) site.ss = true;
      if (custom?.placa?.includes(k)) site.placa = true;
      sites[k] = site;
    });
    teeth[t] = { sites, ...(custom?.mob ? { mobilidade: custom.mob } : {}) };
  }
  return sanitizePeriograma({ teeth });
}

function insertPerio(db, { patientId, profId, profName, daysAgo, spec }) {
  const data = perioData(spec);
  const summary = summarizePeriograma(data);
  const at = new Date(daysAgoIso(daysAgo, 14)).toISOString();
  db.prepare(`
    INSERT INTO periogramas (id, clinic_id, patient_id, professional_id, exam_date, status, data_json, summary_json, created_by_user, created_by, finalized_at, created_at, updated_at)
    VALUES (?, ?, ?, ?, ?, 'finalized', ?, ?, '', ?, ?, ?, ?)
  `).run(makeId("per"), DEMO_CLINIC_ID, patientId, profId, dateOnly(daysAgo), JSON.stringify(data), JSON.stringify(summary), profName, at, at, at);
}

function seedDentalRecords(db, svcByKey) {
  const H = ["prof_helena", "Dra. Helena Vilar"];
  const R = ["prof_rafael", "Dr. Rafael Nogueira"];
  const C = ["prof_camila", "Dra. Camila Duarte"];
  const nome = (id) => db.prepare("SELECT name FROM patients WHERE id = ?").get(id)?.name || "";
  const anamBase = { pesoKg: "", origem: "dentista" };

  // Ricardo (pat_02): hipertenso, cárie e canal. Plano aprovado e em andamento.
  insertNote(db, {
    patientId: "pat_02", profId: H[0], profName: H[1], daysAgo: 21,
    title: "Avaliação inicial",
    subjective: "Dor ao mastigar do lado esquerdo há 2 semanas, piora com doce.",
    objective: "36 com cárie extensa e teste de vitalidade alterado. 46 e 25 com cárie oclusal. Radiografia periapical do 36 com lesão periapical.",
    assessment: "Necrose pulpar no 36. Cáries em 25 e 46.",
    plan: "Canal do 36, núcleo e coroa. Restaurações em 25 e 46. Limpeza.",
    teeth: {
      36: { status: "canal", faces: ["O", "D"], procedure: "Tratamento de canal, multirradicular (molar)", note: "Lesão periapical na radiografia" },
      46: { status: "carie", faces: ["O"], procedure: "Restauração em resina composta, 1 face" },
      25: { status: "carie", faces: ["O", "D"], procedure: "Restauração em resina composta, 2 faces" },
      18: { status: "ausente" },
    },
    anamnese: { ...anamBase, hipertensao: true, paSistolica: "148", paDiastolica: "92" },
  });
  insertPlan(db, svcByKey, {
    patientId: "pat_02", patientName: nome("pat_02"), profId: H[0],
    title: "Plano odontológico · Ricardo Peixoto",
    stages: [{ key: "urgencia", title: "Urgência e controle de infecção" }, { key: "restauradora", title: "Restaurações" }, { key: "reabilitacao", title: "Reabilitação e prótese" }],
    items: [
      ["endo-multi", "urgencia", "36", []],
      ["resina-1f", "restauradora", "46", ["O"]],
      ["resina-2f", "restauradora", "25", ["O", "D"]],
      ["profilaxia", "restauradora", "", []],
      ["pino-pre-fabricado", "reabilitacao", "36", []],
      ["coroa-metaloceramica", "reabilitacao", "36", []],
    ],
    discountReais: 200, depositReais: 800, installments: 6, accepted: true, doneCount: 2, daysAgo: 20,
  });

  // Juliana (pat_05): gengivite/periodontite, periograma, plano enviado aguardando resposta.
  insertNote(db, {
    patientId: "pat_05", profId: C[0], profName: C[1], daysAgo: 12,
    title: "Avaliação periodontal",
    subjective: "Gengiva sangra ao escovar e ao passar fio dental.",
    objective: "Sangramento à sondagem generalizado, cálculo subgengival em molares. Periograma registrado.",
    assessment: "Periodontite (ver periograma).",
    plan: "Raspagem subgengival por quadrante e reavaliação em 45 dias.",
    teeth: { 16: { status: "higido", note: "Bolsa de 5 mm na distal", mobility: 1 }, 26: { status: "restaurado", faces: ["O"] } },
    anamnese: { ...anamBase, sangramentoGengival: true, fumante: true },
  });
  insertPerio(db, {
    patientId: "pat_05", profId: C[0], profName: C[1], daysAgo: 12,
    spec: {
      default: [2, 0],
      teeth: {
        16: { ps: [5, 3, 4, 5, 3, 4], rec: [1, 0, 1, 1, 0, 0], ss: ["DV", "MV", "DL"], placa: ["DV", "V"], mob: 1 },
        17: { ps: [4, 3, 4, 4, 2, 4], rec: [1, 0, 0, 1, 0, 0], ss: ["DV", "MV"] },
        26: { ps: [5, 2, 4, 4, 3, 5], rec: [1, 0, 1, 1, 0, 1], ss: ["DV", "ML"], placa: ["V"] },
        27: { ps: [4, 2, 3, 4, 2, 4], rec: [0, 0, 0, 1, 0, 0], ss: ["DL"] },
        36: { ps: [4, 3, 5, 4, 3, 5], rec: [1, 0, 1, 0, 0, 1], ss: ["MV", "ML"] },
        46: { ps: [5, 3, 4, 5, 3, 4], rec: [1, 1, 0, 1, 0, 0], ss: ["DV", "DL", "MV"], placa: ["L"] },
        31: { ps: [3, 2, 3, 3, 2, 3], rec: [0, 1, 0, 0, 0, 0], ss: ["V"], placa: ["L", "DL", "ML"] },
        41: { ps: [3, 2, 3, 3, 2, 3], rec: [0, 1, 0, 0, 0, 0], ss: ["V"], placa: ["L"] },
      },
      ausentes: ["18", "28", "38", "48"],
    },
  });
  insertPlan(db, svcByKey, {
    patientId: "pat_05", patientName: nome("pat_05"), profId: C[0],
    title: "Tratamento periodontal · Juliana Ferraz",
    stages: [{ key: "basica", title: "Terapia periodontal básica" }, { key: "manutencao", title: "Reavaliação e manutenção" }],
    items: [
      ["raspagem-sub", "basica", "", []],
      ["raspagem-sub", "basica", "", []],
      ["raspagem-sub", "basica", "", []],
      ["raspagem-sub", "basica", "", []],
      ["manutencao-periodontal", "manutencao", "", []],
    ],
    installments: 3, status: "sent", daysAgo: 11,
  });

  // Thiago (pat_06): siso incluso. Plano visualizado.
  insertNote(db, {
    patientId: "pat_06", profId: R[0], profName: R[1], daysAgo: 8,
    title: "Avaliação de terceiros molares",
    subjective: "Incômodo atrás do último dente inferior direito.",
    objective: "48 semi-incluso com pericoronarite leve. 38 incluso. Panorâmica solicitada.",
    assessment: "Indicação de extração de 38 e 48.",
    plan: "Extração do 48 primeiro, depois do 38.",
    teeth: { 48: { status: "extracao", procedure: "Remoção de dente incluso/impactado (ex.: siso)" }, 38: { status: "extracao", procedure: "Remoção de dente incluso/impactado (ex.: siso)" } },
    anamnese: { ...anamBase },
  });
  insertPlan(db, svcByKey, {
    patientId: "pat_06", patientName: nome("pat_06"), profId: R[0],
    title: "Extração dos sisos · Thiago Sampaio",
    stages: [{ key: "cirurgia", title: "Cirurgias" }],
    items: [["rx-panoramica", "cirurgia", "", []], ["exodontia-incluso", "cirurgia", "48", []], ["exodontia-incluso", "cirurgia", "38", []]],
    installments: 2, status: "viewed", daysAgo: 7,
  });

  // Renata (pat_07): alergia a penicilina, histórico de duas consultas (odontograma por data).
  insertNote(db, {
    patientId: "pat_07", profId: H[0], profName: H[1], daysAgo: 210,
    title: "Revisão semestral",
    subjective: "Sem queixas.",
    objective: "Restaurações em bom estado. 14 com cárie incipiente.",
    assessment: "Cárie inicial no 14.",
    plan: "Restaurar 14. Retorno em 6 meses.",
    teeth: { 14: { status: "carie", faces: ["M"] }, 26: { status: "restaurado", faces: ["O"] }, 36: { status: "restaurado", faces: ["O", "V"] } },
    anamnese: { ...anamBase, alergiaPenicilina: true },
  });
  insertNote(db, {
    patientId: "pat_07", profId: H[0], profName: H[1], daysAgo: 203,
    title: "Restauração do 14",
    subjective: "",
    objective: "Restauração em resina na face mesial do 14.",
    assessment: "",
    plan: "Retorno em 6 meses para limpeza.",
    teeth: { 14: { status: "restaurado", faces: ["M"] }, 26: { status: "restaurado", faces: ["O"] }, 36: { status: "restaurado", faces: ["O", "V"] } },
    anamnese: { ...anamBase, alergiaPenicilina: true },
  });

  // Carlos (pat_04): perdeu o 46, quer implante; alergia a AINEs. Plano de implante enviado.
  insertNote(db, {
    patientId: "pat_04", profId: R[0], profName: R[1], daysAgo: 5,
    title: "Avaliação para implante",
    subjective: "Perdeu o dente 46 há 2 anos, sente falta para mastigar.",
    objective: "Ausência do 46 com boa altura óssea na tomografia. 47 inclinado levemente para mesial.",
    assessment: "Área edêntula 46, indicação de implante.",
    plan: "Implante no 46 com coroa sobre implante após osseointegração.",
    teeth: { 46: { status: "ausente", procedure: "Implante dentário osseointegrado (cirurgia)" }, 16: { status: "protese", faces: [] } },
    anamnese: { ...anamBase, alergiaAines: true, diabetes: true, glicemia: "118" },
  });
  insertPlan(db, svcByKey, {
    patientId: "pat_04", patientName: nome("pat_04"), profId: R[0],
    title: "Implante do 46 · Carlos Eduardo Menezes",
    stages: [{ key: "cirurgia", title: "Cirurgia" }, { key: "protese", title: "Prótese sobre implante" }],
    items: [["implante", "cirurgia", "46", []], ["coroa-sobre-implante", "protese", "46", []]],
    discountReais: 300, depositReais: 1000, installments: 10, status: "sent", daysAgo: 4,
  });

  // Mariana (pat_01): sensibilidade; plano concluído no passado (histórico).
  insertNote(db, {
    patientId: "pat_01", profId: C[0], profName: C[1], daysAgo: 165,
    title: "Limpeza e flúor",
    subjective: "Sensibilidade ao frio no 24 e 25.",
    objective: "Recessão gengival leve em 24 e 25. Sem cárie.",
    assessment: "Hipersensibilidade dentinária.",
    plan: "Profilaxia, flúor e orientação de escovação. Retorno em 6 meses.",
    teeth: { 24: { status: "higido", note: "Recessão 1 mm, sensibilidade" }, 25: { status: "higido", note: "Recessão 1 mm, sensibilidade" } },
    anamnese: { ...anamBase, sensibilidade: true },
  });
  insertPlan(db, svcByKey, {
    patientId: "pat_01", patientName: nome("pat_01"), profId: C[0],
    title: "Prevenção · Mariana Albuquerque",
    stages: [{ key: "prevencao", title: "Prevenção" }],
    items: [["profilaxia", "prevencao", "", []], ["fluor-topico", "prevencao", "", []]],
    installments: 1, accepted: true, doneCount: 2, daysAgo: 167,
  });

  // Luciana (pat_13): manutenção periodontal com periograma estável.
  insertPerio(db, {
    patientId: "pat_13", profId: C[0], profName: C[1], daysAgo: 160,
    spec: { default: [2, 0], teeth: { 16: { ps: [3, 2, 3, 3, 2, 3], rec: [1, 1, 1, 1, 0, 1] }, 46: { ps: [3, 2, 3, 3, 2, 3], rec: [1, 0, 1, 1, 0, 0] } } },
  });
}

/**
 * Retornos: três pacientes sem consulta marcada e com a última visita há tempo, para a
 * tela de Retornos ter quem chamar (vencido e a vencer). Eles ficam fora da agenda do dia.
 */
const RETORNOS_DEMO = [
  ["pat_07", 203], // Renata: restauração há ~7 meses → vencido
  ["pat_08", 250], // Marcos: ~8 meses → vencido
  ["pat_01", 165], // Mariana: ~5 meses e meio → a vencer
];

function setupRecalls(db) {
  // A agenda de hoje vem só do plano odontológico do dia (demo-day); os horários de hoje
  // criados pelo exemplo médico saem para não repetir paciente na fila.
  const today = new Date(Date.now() - 3 * 3600000).toISOString().slice(0, 10);
  db.prepare("DELETE FROM appointments WHERE clinic_id = ? AND substr(starts_at, 1, 10) = ? AND id NOT LIKE 'apt_demo_%'").run(DEMO_CLINIC_ID, today);
  for (const [pid, days] of RETORNOS_DEMO) {
    const last = daysAgoIso(days, 10);
    db.prepare("DELETE FROM appointments WHERE clinic_id = ? AND patient_id = ? AND starts_at > ?").run(DEMO_CLINIC_ID, pid, last);
    db.prepare("UPDATE patients SET last_visit_at = ? WHERE id = ? AND clinic_id = ?").run(last, pid, DEMO_CLINIC_ID);
  }
}

/** Agenda do dia na demo odontológica: minutos · dentista · paciente · situação · queixa · procedimento. */
export const DENTAL_DAY_PLAN = [
  [-150, "prof_helena", "pat_09", "completed", "Primeira consulta", "consulta-inicial"],
  [-90, "prof_helena", "pat_02", "completed", "Restauração do 46", "resina-1f"],
  [-20, "prof_helena", "pat_11", "waiting", "Dente da frente lascou", "consulta-urgencia"],
  [30, "prof_helena", "pat_03", "confirmed", "Quer clarear os dentes", "clareamento-consultorio"],
  [120, "prof_helena", "pat_14", "scheduled", "Restauração caiu", "resina-2f"],
  [-120, "prof_rafael", "pat_04", "completed", "Planejamento do implante", "rx-panoramica"],
  [-10, "prof_rafael", "pat_06", "waiting", "Siso inferior incomodando", "exodontia-incluso"],
  [-60, "prof_camila", "pat_05", "completed", "Raspagem quadrante 1", "raspagem-sub"],
  [-15, "prof_camila", "pat_12", "waiting", "Range os dentes à noite", "placa-oclusal"],
  [60, "prof_camila", "pat_13", "confirmed", "Manutenção periodontal", "manutencao-periodontal"],
  [150, "prof_camila", "pat_10", "scheduled", "Avaliação para aparelho", "consulta-inicial"],
];
