/**
 * Retornos (recall) da clínica odontológica: quando cada paciente deve voltar para
 * revisão/profilaxia, e o texto do lembrete.
 *
 * Datas são dias do calendário de São Paulo, no formato AAAA-MM-DD. Nada aqui usa
 * horário, então não há erro de fuso nem de horário de verão.
 */

export const RECALL_INTERVALS = [3, 4, 6, 12];
export const DEFAULT_RECALL_MONTHS = 6;
/** A partir de quantos dias antes do vencimento o paciente entra em "a vencer". */
export const DEFAULT_WINDOW_DAYS = 30;

export const DEFAULT_RECALL_TEMPLATE =
  "Olá, {primeiroNome}! Aqui é da {clinica}. Já faz {meses} desde a sua última visita e está na hora da revisão e limpeza. Quer que a gente reserve um horário para você? {link}";

const DATE_RE = /^(\d{4})-(\d{2})-(\d{2})$/;

function pad(n) {
  return String(n).padStart(2, "0");
}

export function isValidDateStr(s) {
  const m = DATE_RE.exec(String(s || ""));
  if (!m) return false;
  const y = Number(m[1]);
  const mo = Number(m[2]);
  const d = Number(m[3]);
  if (mo < 1 || mo > 12 || d < 1) return false;
  return d <= daysInMonth(y, mo);
}

export function daysInMonth(year, month) {
  return new Date(Date.UTC(year, month, 0)).getUTCDate();
}

/** Soma meses de calendário. Se o dia não existe no mês final, usa o último dia (31/08 + 6 = 28 ou 29/02). */
export function addMonthsToDateStr(dateStr, months) {
  if (!isValidDateStr(dateStr)) throw new Error(`Data inválida: ${dateStr}`);
  const [y, m, d] = dateStr.split("-").map(Number);
  const total = y * 12 + (m - 1) + Math.trunc(months);
  const ny = Math.floor(total / 12);
  const nm = (total % 12) + 1;
  const nd = Math.min(d, daysInMonth(ny, nm));
  return `${ny}-${pad(nm)}-${pad(nd)}`;
}

/** Dias de a até b (b − a). Positivo se b é depois de a. */
export function daysBetween(a, b) {
  if (!isValidDateStr(a) || !isValidDateStr(b)) throw new Error("Data inválida");
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  return Math.round((Date.UTC(yb, mb - 1, db) - Date.UTC(ya, ma - 1, da)) / 86_400_000);
}

/** Meses completos de calendário entre a e b (a <= b). 15/01 → 14/07 = 5; 15/01 → 15/07 = 6. */
export function fullMonthsBetween(a, b) {
  const [ya, ma, da] = a.split("-").map(Number);
  const [yb, mb, db] = b.split("-").map(Number);
  let months = (yb - ya) * 12 + (mb - ma);
  // O mês só fecha no mesmo dia (ou no último dia do mês, se o dia de origem não existe nele).
  const diaQueFecha = Math.min(da, daysInMonth(yb, mb));
  if (db < diaQueFecha) months -= 1;
  return Math.max(0, months);
}

/** Dia (AAAA-MM-DD) em São Paulo de um instante ISO. Uma data pura volta igual. */
export function toSaoPauloDateStr(value) {
  if (!value) return null;
  const s = String(value);
  if (isValidDateStr(s)) return s;
  const dt = new Date(s);
  if (Number.isNaN(dt.getTime())) return null;
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(dt);
}

export function normalizeInterval(months) {
  const n = Number(months);
  return Number.isInteger(n) && n >= 1 && n <= 24 ? n : DEFAULT_RECALL_MONTHS;
}

/**
 * Situação do retorno de um paciente.
 * - agendado: já tem consulta marcada de hoje em diante (nada a fazer).
 * - sem_historico: nunca teve visita concluída.
 * - adiado: a clínica pediu para lembrar só depois de uma data.
 * - vencido: a data do retorno já passou.
 * - a_vencer: vence nos próximos `windowDays` dias (inclui hoje).
 * - em_dia: falta mais que isso.
 */
export function recallStatus({ lastVisitDate, intervalMonths, today, nextAppointmentDate = null, snoozeUntil = null, windowDays = DEFAULT_WINDOW_DAYS }) {
  if (!isValidDateStr(today)) throw new Error("Data de hoje inválida");
  const interval = normalizeInterval(intervalMonths);
  const base = { intervalMonths: interval, dueDate: null, daysUntilDue: null, monthsSinceVisit: null, nextAppointmentDate: null };
  if (nextAppointmentDate && isValidDateStr(nextAppointmentDate) && nextAppointmentDate >= today) {
    const out = { ...base, status: "agendado", nextAppointmentDate };
    if (lastVisitDate && isValidDateStr(lastVisitDate)) {
      out.dueDate = addMonthsToDateStr(lastVisitDate, interval);
      out.daysUntilDue = daysBetween(today, out.dueDate);
      out.monthsSinceVisit = lastVisitDate <= today ? fullMonthsBetween(lastVisitDate, today) : 0;
    }
    return out;
  }
  if (!lastVisitDate || !isValidDateStr(lastVisitDate)) return { ...base, status: "sem_historico" };
  const dueDate = addMonthsToDateStr(lastVisitDate, interval);
  const daysUntilDue = daysBetween(today, dueDate);
  const monthsSinceVisit = lastVisitDate <= today ? fullMonthsBetween(lastVisitDate, today) : 0;
  const common = { ...base, dueDate, daysUntilDue, monthsSinceVisit };
  if (snoozeUntil && isValidDateStr(snoozeUntil) && snoozeUntil > today) return { ...common, status: "adiado", snoozeUntil };
  if (daysUntilDue < 0) return { ...common, status: "vencido" };
  if (daysUntilDue <= windowDays) return { ...common, status: "a_vencer" };
  return { ...common, status: "em_dia" };
}

/** "1 mês", "6 meses", "1 ano e 2 meses". */
export function formatMonths(n) {
  const m = Math.max(0, Math.trunc(Number(n) || 0));
  if (m === 0) return "menos de 1 mês";
  if (m < 12) return m === 1 ? "1 mês" : `${m} meses`;
  const anos = Math.floor(m / 12);
  const resto = m % 12;
  const a = anos === 1 ? "1 ano" : `${anos} anos`;
  if (!resto) return a;
  return `${a} e ${resto === 1 ? "1 mês" : `${resto} meses`}`;
}

export function formatDateBr(dateStr) {
  if (!isValidDateStr(dateStr)) return "";
  const [y, m, d] = dateStr.split("-");
  return `${d}/${m}/${y}`;
}

/** Troca {primeiroNome}, {nome}, {clinica}, {meses}, {link} e {dataRetorno}. Marcador desconhecido fica como está. */
export function renderRecallMessage(template, vars) {
  const t = String(template || DEFAULT_RECALL_TEMPLATE);
  const nome = String(vars?.nome || "").trim();
  const map = {
    primeiroNome: nome.split(/\s+/)[0] || "",
    nome,
    clinica: String(vars?.clinica || "").trim(),
    meses: formatMonths(vars?.meses ?? 0),
    link: String(vars?.link || "").trim(),
    dataRetorno: formatDateBr(vars?.dataRetorno || ""),
  };
  return t
    .replace(/\{(\w+)\}/g, (all, key) => (Object.prototype.hasOwnProperty.call(map, key) ? map[key] : all))
    .replace(/[ \t]+$/gm, "")
    .trim();
}

const ORDER = { vencido: 0, a_vencer: 1, adiado: 2, em_dia: 3, agendado: 4, sem_historico: 5 };

/** Mais urgente primeiro; dentro da mesma situação, quem venceu antes. */
export function sortRecalls(items) {
  return [...items].sort((a, b) => {
    const oa = ORDER[a.status] ?? 9;
    const ob = ORDER[b.status] ?? 9;
    if (oa !== ob) return oa - ob;
    const da = a.dueDate || "9999-12-31";
    const dbb = b.dueDate || "9999-12-31";
    if (da !== dbb) return da < dbb ? -1 : 1;
    return String(a.name || "").localeCompare(String(b.name || ""), "pt-BR");
  });
}
