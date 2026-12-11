// Regras clínicas e cálculos do módulo odontológico.
// Funções puras, sem React: usadas pela interface e testadas em scripts/run-tests.mjs.
// Os alertas são apoio à decisão. Eles não substituem a avaliação do cirurgião-dentista.

// ---------------- Dentes (notação FDI / ISO 3950) ----------------

export const PERMANENT_ARCHES = {
  upperR: ["18", "17", "16", "15", "14", "13", "12", "11"],
  upperL: ["21", "22", "23", "24", "25", "26", "27", "28"],
  lowerR: ["48", "47", "46", "45", "44", "43", "42", "41"],
  lowerL: ["31", "32", "33", "34", "35", "36", "37", "38"],
};

export const DECIDUOUS_ARCHES = {
  upperR: ["55", "54", "53", "52", "51"],
  upperL: ["61", "62", "63", "64", "65"],
  lowerR: ["85", "84", "83", "82", "81"],
  lowerL: ["71", "72", "73", "74", "75"],
};

/** Dente FDI válido: quadrantes 1–4 (posições 1–8) ou 5–8 (posições 1–5). */
export function isValidFdi(num) {
  const s = String(num ?? "");
  if (!/^\d\d$/.test(s)) return false;
  const q = Number(s[0]);
  const p = Number(s[1]);
  if (q >= 1 && q <= 4) return p >= 1 && p <= 8;
  if (q >= 5 && q <= 8) return p >= 1 && p <= 5;
  return false;
}

export function isDeciduousTooth(num) {
  return isValidFdi(num) && Number(String(num)[0]) >= 5;
}

/** Superior: quadrantes 1, 2, 5 e 6. */
export function isUpperTooth(num) {
  const q = Number(String(num)[0]);
  return q === 1 || q === 2 || q === 5 || q === 6;
}

/** Anterior: incisivos e caninos (posições 1 a 3), nas duas dentições. */
export function isAnteriorTooth(num) {
  const p = Number(String(num)[1]);
  return p >= 1 && p <= 3;
}

/** Nome da face conforme o dente: incisal nos anteriores, palatina nos superiores. */
export function faceLabel(num, face) {
  switch (face) {
    case "V": return "Vestibular";
    case "M": return "Mesial";
    case "D": return "Distal";
    case "O": return isAnteriorTooth(num) ? "Incisal" : "Oclusal";
    case "L": return isUpperTooth(num) ? "Palatina" : "Lingual";
    default: return String(face);
  }
}

/** Letra exibida da face: I para incisal, P para palatina. */
export function faceLetter(num, face) {
  if (face === "O" && isAnteriorTooth(num)) return "I";
  if (face === "L" && isUpperTooth(num)) return "P";
  return face;
}

/**
 * Posição de cada face no desenho 2D, com o odontograma visto de frente para o
 * paciente (lado direito do paciente à esquerda da tela). Vestibular fica para
 * fora da arcada e mesial aponta para a linha média.
 */
export function faceLayout(num) {
  const q = Number(String(num)[0]);
  const upper = isUpperTooth(num);
  const patientRight = q === 1 || q === 4 || q === 5 || q === 8;
  return {
    top: upper ? "V" : "L",
    bottom: upper ? "L" : "V",
    left: patientRight ? "D" : "M",
    right: patientRight ? "M" : "D",
  };
}

export function teethOfDentition(dentition) {
  const perm = Object.values(PERMANENT_ARCHES).flat();
  const dec = Object.values(DECIDUOUS_ARCHES).flat();
  if (dentition === "decidua") return dec;
  if (dentition === "mista") return [...perm, ...dec];
  return perm;
}

// ---------------- Situações do dente ----------------

/** Grau de mobilidade (índice de Miller). */
export const MOBILITY_LABELS = {
  0: "Sem mobilidade",
  1: "Grau 1: primeiro sinal de mobilidade acima da fisiológica",
  2: "Grau 2: coroa se move até 1 mm em qualquer direção",
  3: "Grau 3: mais de 1 mm e/ou depressível no sentido vertical",
};

/** Situações que indicam tratamento a fazer (entram no orçamento mesmo sem procedimento digitado). */
export const TREATMENT_STATUSES = ["carie", "canal", "extracao", "fratura"];

export const PROC_SUGGESTIONS = {
  higido: "",
  carie: "Restauração em resina composta",
  restaurado: "Polimento / revisão de restauração",
  canal: "Tratamento endodôntico",
  extracao: "Exodontia simples",
  fratura: "Restauração de fratura dentária",
  selante: "Aplicação de selante",
  implante: "Implante osseointegrável",
  protese: "Coroa / prótese fixa",
  ausente: "Avaliação protética / implante",
};

export const STATUS_LABELS = {
  higido: "Hígido",
  carie: "Cárie",
  restaurado: "Restauração",
  canal: "Endodontia (Canal)",
  extracao: "Extração indicada",
  fratura: "Fratura",
  selante: "Selante",
  implante: "Implante",
  protese: "Prótese / Coroa",
  ausente: "Ausente",
};

/** Um dente guarda alguma informação? (senão é removido do registro) */
export function toothHasContent(entry) {
  if (!entry) return false;
  return Boolean(
    (entry.status && entry.status !== "higido") ||
      (entry.procedure && String(entry.procedure).trim()) ||
      (entry.note && String(entry.note).trim()) ||
      (entry.priceReais && String(entry.priceReais).trim()) ||
      (Number(entry.mobility) > 0),
  );
}

/** Lista ordenada (FDI) dos dentes com informação. */
export function markedTeeth(teeth) {
  return Object.entries(teeth || {})
    .filter(([num, t]) => isValidFdi(num) && toothHasContent(t))
    .sort(([a], [b]) => Number(a) - Number(b));
}

/**
 * Itens do orçamento a partir do odontograma. Formato usado pela aba Planos:
 * { title, qty, unitReais }. Entra o dente com procedimento digitado ou com
 * situação que pede tratamento (cárie, canal, extração, fratura).
 */
export function buildProposalItems(teeth) {
  const items = [];
  for (const [num, t] of markedTeeth(teeth)) {
    const typed = String(t.procedure || "").trim();
    const needsTreatment = TREATMENT_STATUSES.includes(t.status);
    if (!typed && !needsTreatment) continue;
    const proc = typed || PROC_SUGGESTIONS[t.status] || STATUS_LABELS[t.status] || "Procedimento";
    items.push({ title: `Dente ${num} — ${proc}`, qty: 1, unitReais: String(t.priceReais || "").trim() });
  }
  return items;
}

// ---------------- Histórico por data ----------------

function noteDate(n) {
  return n?.encounterAt || n?.createdAt || "";
}

/** Odontogramas das consultas anteriores, do mais recente para o mais antigo. */
export function odontogramSnapshots(notes) {
  return (notes || [])
    .filter((n) => n && n.specialtyKey === "odontologia" && n.specialtyData && n.specialtyData.teeth)
    .map((n) => ({
      noteId: n.id || "",
      date: noteDate(n),
      dentition: n.specialtyData.dentition || "permanente",
      teeth: n.specialtyData.teeth,
      markedCount: markedTeeth(n.specialtyData.teeth).length,
    }))
    .filter((s) => s.markedCount > 0)
    .sort((a, b) => String(b.date).localeCompare(String(a.date)));
}

/** Registros de um dente ao longo das consultas, do mais recente para o mais antigo. */
export function toothHistory(notes, num) {
  return odontogramSnapshots(notes)
    .filter((s) => s.teeth[num] && toothHasContent(s.teeth[num]))
    .map((s) => ({ date: s.date, noteId: s.noteId, entry: s.teeth[num] }));
}

// ---------------- Datas ----------------

function parseIsoDay(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(s || ""));
  if (!m) return null;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  const t = Date.UTC(y, mo - 1, d);
  const back = new Date(t);
  if (back.getUTCFullYear() !== y || back.getUTCMonth() !== mo - 1 || back.getUTCDate() !== d) return null;
  return t;
}

/** Dias entre duas datas AAAA-MM-DD (to − from). null se alguma for inválida. */
export function daysBetween(fromIso, toIso) {
  const a = parseIsoDay(fromIso);
  const b = parseIsoDay(toIso);
  if (a === null || b === null) return null;
  return Math.round((b - a) / 86400000);
}

/** Data local de hoje em AAAA-MM-DD. */
export function todayIso(now = new Date()) {
  const y = now.getFullYear();
  const m = String(now.getMonth() + 1).padStart(2, "0");
  const d = String(now.getDate()).padStart(2, "0");
  return `${y}-${m}-${d}`;
}

export function formatIsoDayBr(iso) {
  const m = /^(\d{4})-(\d{2})-(\d{2})/.exec(String(iso || ""));
  return m ? `${m[3]}/${m[2]}/${m[1]}` : "";
}

// ---------------- Números digitados ----------------

/** "1,5" ou "1.5" → 1.5. Vazio ou inválido → null. */
export function parseDecimal(raw) {
  const t = String(raw ?? "").trim().replace(",", ".");
  if (!t || !/^-?\d+(\.\d+)?$/.test(t)) return null;
  const n = Number(t);
  return Number.isFinite(n) ? n : null;
}

function fmt(n, digits = 1) {
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: digits });
}

// ---------------- Pressão arterial ----------------

// Diretriz Brasileira de Hipertensão Arterial 2025 (SBC/SBH/SBN), medida no
// consultório. Quando sistólica e diastólica caem em categorias diferentes, vale a
// mais alta.
const BP_CATEGORIES = [
  { key: "normal", label: "Normal", sys: 0, dia: 0 },
  { key: "pre", label: "Pré-hipertensão", sys: 120, dia: 80 },
  { key: "estagio1", label: "Hipertensão estágio 1", sys: 140, dia: 90 },
  { key: "estagio2", label: "Hipertensão estágio 2", sys: 160, dia: 100 },
  { key: "estagio3", label: "Hipertensão estágio 3", sys: 180, dia: 110 },
];

export function classifyBloodPressure(sysRaw, diaRaw) {
  const sys = parseDecimal(sysRaw);
  const dia = parseDecimal(diaRaw);
  if (sys === null || dia === null) return null;
  if (sys < 50 || sys > 300 || dia < 20 || dia > 200 || dia >= sys) {
    return { key: "invalida", label: "Valor fora da faixa possível", level: 0, sys, dia };
  }
  let iSys = 0;
  let iDia = 0;
  BP_CATEGORIES.forEach((c, i) => {
    if (sys >= c.sys) iSys = i;
    if (dia >= c.dia) iDia = i;
  });
  const i = Math.max(iSys, iDia);
  return { key: BP_CATEGORIES[i].key, label: BP_CATEGORIES[i].label, level: i, sys, dia };
}

// ---------------- Glicemia capilar ----------------

export function classifyGlucose(raw) {
  const g = parseDecimal(raw);
  if (g === null) return null;
  if (g < 10 || g > 1000) return { key: "invalida", label: "Valor fora da faixa possível", value: g };
  if (g < 54) return { key: "hipo2", label: "Hipoglicemia grave (< 54 mg/dL)", value: g };
  if (g < 70) return { key: "hipo1", label: "Hipoglicemia (< 70 mg/dL)", value: g };
  if (g >= 250) return { key: "alta", label: "Glicemia muito alta (≥ 250 mg/dL)", value: g };
  if (g > 180) return { key: "elevada", label: "Glicemia elevada (> 180 mg/dL)", value: g };
  return { key: "ok", label: "Glicemia entre 70 e 180 mg/dL", value: g };
}

// ---------------- Gestação ----------------

/** Trimestre pela idade gestacional em semanas completas: 1º até 13, 2º de 14 a 27, 3º a partir de 28. */
export function gestationalTrimester(weeksRaw) {
  const w = parseDecimal(weeksRaw);
  if (w === null || w < 1 || w > 42 || !Number.isInteger(w)) return null;
  if (w <= 13) return 1;
  if (w <= 27) return 2;
  return 3;
}

// ---------------- INR (varfarina) ----------------

// Referência: SDCEP, Management of Dental Patients Taking Anticoagulants or
// Antiplatelet Drugs. Com INR estável abaixo de 4, procedimentos com risco de
// sangramento seguem com hemostasia local; o INR deve ser de até 72 horas antes
// (até 24 h é o ideal).
export function evaluateInr(inrRaw, inrDate, today) {
  const inr = parseDecimal(inrRaw);
  if (inr === null) return { key: "sem_inr" };
  if (inr < 0.5 || inr > 15) return { key: "invalido", inr };
  const age = inrDate ? daysBetween(inrDate, today) : null;
  if (inrDate && age === null) return { key: "data_invalida", inr };
  if (age !== null && age < 0) return { key: "data_futura", inr };
  if (inr >= 4) return { key: "alto", inr, ageDays: age };
  if (age === null) return { key: "sem_data", inr };
  if (age > 3) return { key: "desatualizado", inr, ageDays: age };
  return { key: "ok", inr, ageDays: age };
}

// ---------------- Dose máxima de anestésico local ----------------

// Doses máximas conservadoras usadas no ensino de odontologia: Malamed (Manual de
// Anestesia Local) e AAPD 2026 (lidocaína e mepivacaína 4,4 mg/kg, articaína
// 7 mg/kg, bupivacaína 1,3 mg/kg). Prilocaína: 6 mg/kg com teto de 400 mg, como na
// bula brasileira da prilocaína 3% com felipressina.
export const ANESTHETICS = {
  lidocaina: { label: "Lidocaína", mgPerKg: 4.4, maxMg: 300, concentrations: [2] },
  mepivacaina: { label: "Mepivacaína", mgPerKg: 4.4, maxMg: 300, concentrations: [2, 3] },
  articaina: { label: "Articaína", mgPerKg: 7.0, maxMg: 500, concentrations: [4] },
  prilocaina: { label: "Prilocaína", mgPerKg: 6.0, maxMg: 400, concentrations: [3] },
  bupivacaina: { label: "Bupivacaína", mgPerKg: 1.3, maxMg: 90, concentrations: [0.5] },
};

/** Epinefrina em mg por mL. Limite por sessão: 0,2 mg (saudável) e 0,04 mg (cardiopata). */
export const VASOCONSTRICTORS = {
  "epi_1_50000": { label: "Epinefrina 1:50.000", epiMgPerMl: 0.02 },
  "epi_1_100000": { label: "Epinefrina 1:100.000", epiMgPerMl: 0.01 },
  "epi_1_200000": { label: "Epinefrina 1:200.000", epiMgPerMl: 0.005 },
  felipressina: { label: "Felipressina", epiMgPerMl: 0 },
  sem: { label: "Sem vasoconstritor", epiMgPerMl: 0 },
};

export const EPI_MAX_MG_HEALTHY = 0.2;
export const EPI_MAX_MG_CARDIAC = 0.04;

/** Arredonda para baixo em 1 casa (nunca arredonda uma dose para cima). */
function floor1(n) {
  return Math.floor(n * 10 + 1e-9) / 10;
}

/**
 * Calcula quantos tubetes podem ser usados na sessão.
 * Retorna null se o peso ou o volume forem inválidos.
 */
export function maxAnestheticDose({ anesthetic, concentrationPct, vasoconstrictor = "epi_1_100000", weightKg, cartridgeMl = 1.8, cardiac = false }) {
  const a = ANESTHETICS[anesthetic];
  const v = VASOCONSTRICTORS[vasoconstrictor];
  const w = typeof weightKg === "number" ? weightKg : parseDecimal(weightKg);
  const vol = typeof cartridgeMl === "number" ? cartridgeMl : parseDecimal(cartridgeMl);
  const pct = Number(concentrationPct);
  if (!a || !v || w === null || vol === null) return null;
  if (w < 1 || w > 300 || vol <= 0 || vol > 5 || !a.concentrations.includes(pct)) return null;

  const mgPerCartridge = Math.round(pct * 10 * vol * 1000) / 1000; // % → mg/mL × mL
  const byWeightMg = Math.round(a.mgPerKg * w * 1000) / 1000;
  const maxMg = Math.min(byWeightMg, a.maxMg);
  const limitedBy = byWeightMg > a.maxMg ? "teto" : "peso";
  const cartridgesByAnesthetic = floor1(maxMg / mgPerCartridge);

  const epiMgPerCartridge = Math.round(v.epiMgPerMl * vol * 100000) / 100000;
  const epiLimitMg = cardiac ? EPI_MAX_MG_CARDIAC : EPI_MAX_MG_HEALTHY;
  const cartridgesByEpi = epiMgPerCartridge > 0 ? floor1(epiLimitMg / epiMgPerCartridge) : null;

  const cartridges = cartridgesByEpi === null ? cartridgesByAnesthetic : Math.min(cartridgesByAnesthetic, cartridgesByEpi);
  const limitingFactor = cartridgesByEpi !== null && cartridgesByEpi < cartridgesByAnesthetic ? "vasoconstritor" : "anestesico";

  return {
    mgPerCartridge,
    byWeightMg,
    maxMg,
    limitedBy,
    cartridgesByAnesthetic,
    epiMgPerCartridge,
    epiLimitMg,
    cartridgesByEpi,
    cartridges,
    wholeCartridges: Math.floor(cartridges + 1e-9),
    limitingFactor,
  };
}

// ---------------- Anamnese: alertas ----------------

const LEVEL_ORDER = { critico: 0, atencao: 1, info: 2 };

function realText(s) {
  const t = String(s || "").trim();
  if (!t) return "";
  if (/^(nenhum|nenhuma|nao|não|sem|nada|n\/a|-)\b/i.test(t)) return "";
  return t;
}

/**
 * Alertas clínicos a partir da anamnese odontológica.
 * opts.today: AAAA-MM-DD (data de hoje, para conferir a validade do INR)
 * opts.patientAllergies: texto de alergias do cadastro do paciente
 */
export function anamneseAlerts(an, opts = {}) {
  const a = an || {};
  const today = opts.today || todayIso();
  const out = [];
  const add = (id, level, title, detail) => out.push({ id, level, title, detail });

  // Alergias
  const cadastro = realText(opts.patientAllergies);
  if (cadastro) add("alergia_cadastro", "critico", `Alergia no cadastro: ${cadastro}`, "Conferir antes de anestesiar ou prescrever.");
  if (a.alergiaAnestesico) add("alergia_anestesico", "critico", "Alergia a anestésico local", "Confirmar qual anestésico e qual reação. Alergia verdadeira a amidas é rara; reação a sulfito (conservante do vasoconstritor) é mais comum. Na dúvida, encaminhar para teste alérgico.");
  if (a.alergiaPenicilina) add("alergia_penicilina", "critico", "Alergia a penicilina", "Não prescrever penicilinas (amoxicilina, ampicilina, penicilina V), inclusive com clavulanato.");
  if (a.alergiaAines) add("alergia_aines", "atencao", "Alergia ou intolerância a AINEs / AAS", "Evitar ibuprofeno, nimesulida, diclofenaco, cetoprofeno e AAS. Rever o plano de analgesia.");
  if (a.alergiaLatex) add("alergia_latex", "critico", "Alergia ao látex", "Usar luvas, dique e materiais sem látex. Preferir o primeiro horário do dia.");
  const outras = realText(a.alergiaOutras);
  if (outras) add("alergia_outras", "atencao", `Outras alergias: ${outras}`, "");

  // Sangramento
  if (a.coagulopatia) add("coagulopatia", "critico", "Distúrbio de coagulação", "Procedimento invasivo só com orientação do hematologista e hemostasia local.");
  if (a.anticoagulante) {
    const tipo = a.anticoagulanteTipo || "";
    if (tipo === "varfarina") {
      const r = evaluateInr(a.inr, a.inrData, today);
      const inrTxt = r.inr !== undefined ? fmt(r.inr, 2) : "";
      if (r.key === "alto") add("inr", "critico", `Varfarina com INR ${inrTxt} (≥ 4,0)`, "Não fazer procedimento com risco de sangramento. Contatar o médico que acompanha a anticoagulação.");
      else if (r.key === "ok") add("inr", "info", `Varfarina com INR ${inrTxt} de ${r.ageDays === 0 ? "hoje" : `${r.ageDays} dia(s) atrás`}`, "INR abaixo de 4,0 e de até 72 h: seguir com hemostasia local (sutura, esponja hemostática, ácido tranexâmico local).");
      else if (r.key === "desatualizado") add("inr", "atencao", `Varfarina: INR ${inrTxt} de ${r.ageDays} dias atrás`, "INR com mais de 72 h. Pedir novo INR antes de procedimento com risco de sangramento.");
      else if (r.key === "sem_data") add("inr", "atencao", `Varfarina: INR ${inrTxt} sem data`, "Informar a data do exame. O INR precisa ser de até 72 h antes.");
      else if (r.key === "data_futura" || r.key === "data_invalida") add("inr", "atencao", "Varfarina: data do INR inválida", "Corrigir a data do exame.");
      else if (r.key === "invalido") add("inr", "atencao", "Varfarina: valor de INR inválido", "Conferir o valor digitado.");
      else add("inr", "atencao", "Varfarina sem INR recente", "Pedir INR de até 72 h (ideal: 24 h) antes de procedimento com risco de sangramento.");
    } else if (tipo === "doac") {
      add("doac", "atencao", "Anticoagulante oral direto (rivaroxabana, apixabana, dabigatrana, edoxabana)", "Não suspender por conta própria. Em procedimento com maior risco de sangramento, combinar com o médico o horário da dose do dia. Hemostasia local.");
    } else {
      add("anticoagulante", "atencao", "Usa anticoagulante", "Informar qual medicamento. Não suspender sem orientação médica; hemostasia local.");
    }
  }
  if (a.antiagregante) add("antiagregante", "info", "Antiagregante plaquetário (AAS, clopidogrel...)", "Em geral não se suspende para procedimentos odontológicos. Usar hemostasia local.");
  if (a.sangramentoProlongado) add("sangramento_previo", "atencao", "Relata sangramento prolongado após extração", "Investigar causa e planejar hemostasia local.");

  // Ossos e cicatrização
  if (a.antirreabsortivo) {
    const injetavel = a.antirreabsortivoVia === "injetavel";
    add(
      "antirreabsortivo",
      injetavel ? "critico" : "atencao",
      `Bifosfonato / denosumabe${injetavel ? " injetável" : a.antirreabsortivoVia === "oral" ? " oral" : ""}`,
      "Risco de osteonecrose dos maxilares em extrações, implantes e cirurgias ósseas. Preferir tratamentos não invasivos; discutir com o médico prescritor.",
    );
  }
  if (a.radioterapiaCabecaPescoco) add("radioterapia", "critico", "Radioterapia de cabeça e pescoço", "Risco de osteorradionecrose em extrações e cirurgias. Planejar com a equipe de oncologia.");
  if (a.quimioterapia) add("quimioterapia", "atencao", "Em quimioterapia", "Ver hemograma recente (neutrófilos e plaquetas) antes de procedimento invasivo.");
  if (a.imunossupressao) add("imunossupressao", "atencao", "Imunossupressão (HIV, transplante, imunossupressores)", "Maior risco de infecção e cicatrização mais lenta.");
  if (a.corticoide) add("corticoide", "atencao", "Corticoide de uso contínuo", "Cicatrização mais lenta. Uso prolongado pode causar insuficiência adrenal em procedimentos longos ou estressantes.");

  // Cardiovascular
  if (a.altoRiscoEndocardite) add("endocardite", "critico", "Alto risco de endocardite infecciosa", "Avaliar profilaxia antibiótica (AHA 2021) antes de procedimentos que manipulem gengiva, região periapical ou perfurem a mucosa.");
  if (a.cardiopatia) add("cardiopatia", "atencao", "Cardiopatia", `Limitar epinefrina a ${fmt(EPI_MAX_MG_CARDIAC, 2)} mg por sessão (cerca de 2 tubetes de 1,8 mL a 1:100.000). Sessões curtas e controle da dor e da ansiedade.`);
  if (a.marcapasso) add("marcapasso", "atencao", "Marcapasso / cardiodesfibrilador", "Evitar bisturi elétrico monopolar. Confirmar o tipo de dispositivo com o cardiologista.");
  if (a.avc) add("avc", "atencao", "AVC prévio", "Conferir uso de anticoagulante ou antiagregante. Sessões curtas.");

  const bp = classifyBloodPressure(a.paSistolica, a.paDiastolica);
  const bpTxt = bp ? `${fmt(bp.sys, 0)}/${fmt(bp.dia, 0)} mmHg` : "";
  if (bp && bp.key === "invalida") add("pa", "atencao", "Pressão arterial inválida", "Conferir os valores digitados (sistólica deve ser maior que a diastólica).");
  else if (bp && bp.key === "estagio3") add("pa", "critico", `PA ${bpTxt}: ${bp.label}`, "PA ≥ 180/110: adiar procedimentos eletivos e encaminhar para avaliação médica (com urgência se houver sintomas).");
  else if (bp && bp.key === "estagio2") add("pa", "atencao", `PA ${bpTxt}: ${bp.label}`, "Somente procedimentos simples e com cautela; limitar vasoconstritor e reaferir a PA. Encaminhar para controle médico.");
  else if (bp && bp.key === "estagio1") add("pa", "info", `PA ${bpTxt}: ${bp.label}`, "Atendimento permitido. Orientar acompanhamento médico.");
  else if (bp) add("pa", "info", `PA ${bpTxt}: ${bp.label}`, "");
  else if (a.hipertensao) add("pa", "atencao", "Hipertenso: aferir a pressão antes do procedimento", "");

  // Metabólico
  const gl = classifyGlucose(a.glicemia);
  if (gl && gl.key === "invalida") add("glicemia", "atencao", "Glicemia inválida", "Conferir o valor digitado.");
  else if (gl && (gl.key === "hipo1" || gl.key === "hipo2")) add("glicemia", "critico", `Glicemia ${fmt(gl.value, 0)} mg/dL: ${gl.label}`, "Não iniciar o procedimento. Oferecer 15 g de carboidrato de absorção rápida e medir de novo em 15 minutos.");
  else if (gl && gl.key === "alta") add("glicemia", "critico", `Glicemia ${fmt(gl.value, 0)} mg/dL: ${gl.label}`, "Considerar adiar procedimentos eletivos invasivos e orientar contato com o médico.");
  else if (gl && gl.key === "elevada") add("glicemia", "atencao", `Glicemia ${fmt(gl.value, 0)} mg/dL: ${gl.label}`, "Diabetes possivelmente descompensado: maior risco de infecção e cicatrização lenta.");
  else if (gl) add("glicemia", "info", `Glicemia ${fmt(gl.value, 0)} mg/dL`, "");
  else if (a.diabetes) add("glicemia", "atencao", "Diabético: confirmar alimentação e medicação do dia", "Considerar glicemia capilar antes de procedimentos longos ou cirúrgicos.");

  if (a.doencaRenal) add("renal", "atencao", "Doença renal", "Ajustar dose de medicamentos à função renal e evitar AINEs.");
  if (a.doencaHepatica) add("hepatica", "atencao", "Doença hepática", "Pode haver sangramento aumentado e metabolismo mais lento dos anestésicos. Considerar coagulograma.");

  // Outros sistemas
  if (a.asma) add("asma", "atencao", "Asma", "Pedir que traga a bombinha. AINEs e AAS podem desencadear crise em parte dos asmáticos.");
  if (a.epilepsia) add("epilepsia", "atencao", "Epilepsia", "Confirmar controle das crises e uso da medicação no dia.");

  // Gestação
  if (a.gestante) {
    const tri = gestationalTrimester(a.gestanteSemanas);
    const triTxt = tri ? ` (${tri}º trimestre)` : "";
    const extra =
      tri === 1 ? "Preferir urgências e adequação do meio; eletivos ficam melhor no 2º trimestre."
        : tri === 2 ? "2º trimestre: período mais indicado para tratamento eletivo."
          : tri === 3 ? "3º trimestre: sessões curtas, cadeira levemente inclinada para a esquerda (evita hipotensão supina)."
            : "Informar a idade gestacional em semanas.";
    add("gestante", "atencao", `Gestante${triTxt}`, `${extra} Lidocaína 2% com epinefrina 1:100.000 é a opção de referência; evitar prilocaína com felipressina e AINEs. Radiografia só se necessária, com avental de chumbo e protetor de tireoide.`);
  }
  if (a.lactante) add("lactante", "info", "Lactante", "Conferir a compatibilidade dos medicamentos com a amamentação antes de prescrever.");
  if (a.fumante) add("fumante", "info", "Fumante", "Maior risco de alveolite, doença periodontal e falha de implante. Orientar a cessação.");

  return out.sort((x, y) => LEVEL_ORDER[x.level] - LEVEL_ORDER[y.level]);
}

/** Usar limite de epinefrina para cardiopata? (cardiopatia, alto risco de endocardite ou PA estágio 2+) */
export function suggestsCardiacEpiLimit(an) {
  const a = an || {};
  const bp = classifyBloodPressure(a.paSistolica, a.paDiastolica);
  return Boolean(a.cardiopatia || a.altoRiscoEndocardite || (bp && (bp.key === "estagio2" || bp.key === "estagio3")));
}

/** Rótulos dos itens marcados, para resumo no histórico e na impressão. */
export const ANAMNESE_FLAG_LABELS = {
  hipertensao: "Hipertensão",
  diabetes: "Diabetes",
  cardiopatia: "Cardiopatia",
  altoRiscoEndocardite: "Alto risco de endocardite",
  marcapasso: "Marcapasso",
  avc: "AVC prévio",
  asma: "Asma",
  epilepsia: "Epilepsia",
  doencaRenal: "Doença renal",
  doencaHepatica: "Doença hepática",
  coagulopatia: "Distúrbio de coagulação",
  imunossupressao: "Imunossupressão",
  quimioterapia: "Quimioterapia",
  radioterapiaCabecaPescoco: "Radioterapia de cabeça e pescoço",
  anticoagulante: "Anticoagulante",
  antiagregante: "Antiagregante",
  antirreabsortivo: "Bifosfonato / denosumabe",
  corticoide: "Corticoide contínuo",
  alergiaAnestesico: "Alergia a anestésico",
  alergiaPenicilina: "Alergia a penicilina",
  alergiaAines: "Alergia a AINEs",
  alergiaLatex: "Alergia ao látex",
  gestante: "Gestante",
  lactante: "Lactante",
  fumante: "Fumante",
  etilista: "Consumo frequente de álcool",
  sangramentoGengival: "Sangramento gengival",
  sensibilidade: "Sensibilidade",
  bruxismo: "Bruxismo",
  dorAtm: "Dor / estalo na ATM",
  xerostomia: "Boca seca",
  sangramentoProlongado: "Sangramento prolongado após extração",
  complicacaoAnestesia: "Reação anterior à anestesia",
};

export function anamneseFlags(an) {
  const a = an || {};
  return Object.keys(ANAMNESE_FLAG_LABELS).filter((k) => a[k] === true).map((k) => ANAMNESE_FLAG_LABELS[k]);
}

/** A anamnese tem algum conteúdo preenchido? */
export function anamneseHasContent(an) {
  if (!an || typeof an !== "object") return false;
  return Object.entries(an).some(([k, v]) => k !== "origem" && (v === true || (typeof v === "string" && v.trim() !== "")));
}
