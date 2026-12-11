/*
 * Contas do plano de tratamento: cronograma de entrada + parcelas, datas e texto do
 * parcelamento. Sem dependências: usado pelo servidor (plano-tratamento.mjs) e pela tela
 * (orçamento no prontuário), para que a conta mostrada seja a mesma que vai ao Financeiro.
 */

export const ITEM_STATUSES = ["pending", "in_progress", "done"];
export const PAYMENT_METHODS = ["pix", "cartao_credito", "cartao_debito", "boleto", "dinheiro", "transferencia"];
export const MAX_INSTALLMENTS = 24;
const toInt = (v, fallback = 0) => {
  const n = Math.round(Number(v));
  return Number.isFinite(n) ? n : fallback;
};

export function validDate(v) {
  const s = String(v || "").trim().slice(0, 10);
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return null;
  const d = new Date(`${s}T12:00:00Z`);
  return Number.isNaN(d.getTime()) || d.toISOString().slice(0, 10) !== s ? null : s;
}

/** Soma meses mantendo o dia (31/01 + 1 mês = 28 ou 29/02). */
export function addMonths(dateStr, n) {
  const [y, m, d] = dateStr.split("-").map(Number);
  const base = new Date(Date.UTC(y, m - 1 + n, 1));
  const last = new Date(Date.UTC(base.getUTCFullYear(), base.getUTCMonth() + 1, 0)).getUTCDate();
  base.setUTCDate(Math.min(d, last));
  return base.toISOString().slice(0, 10);
}

/** Andamento do plano a partir dos procedimentos. */
export function treatmentStatusOf(items) {
  if (!items.length) return "not_started";
  if (items.every((i) => i.status === "done")) return "completed";
  if (items.some((i) => i.status !== "pending")) return "in_progress";
  return "not_started";
}

/**
 * Cronograma de pagamento: entrada (se houver) e parcelas mensais do restante.
 * Sem data da 1ª parcela: com entrada, 30 dias depois; sem entrada, no dia da aprovação.
 * Centavos que sobram da divisão vão para a 1ª parcela.
 */
export function buildSchedule({ finalCents, depositCents, installments, firstDueDate, startDate }) {
  const total = Math.max(0, toInt(finalCents));
  const deposit = Math.min(total, Math.max(0, toInt(depositCents)));
  const n = Math.min(MAX_INSTALLMENTS, Math.max(1, toInt(installments, 1)));
  const rest = total - deposit;
  const out = [];
  if (deposit > 0) out.push({ kind: "entrada", number: 0, amountCents: deposit, dueDate: startDate });
  if (rest > 0) {
    const first = validDate(firstDueDate) || (deposit > 0 ? addMonths(startDate, 1) : startDate);
    const base = Math.floor(rest / n);
    const firstAmount = rest - base * (n - 1);
    for (let i = 0; i < n; i++) {
      out.push({ kind: "parcela", number: i + 1, of: n, amountCents: i === 0 ? firstAmount : base, dueDate: addMonths(first, i) });
    }
  }
  return out;
}

/** Centavos em reais no padrão brasileiro, só com inteiros (sem erro de ponto flutuante). */
export function formatReais(cents) {
  const c = Math.round(Number(cents) || 0);
  const neg = c < 0;
  const abs = Math.abs(c);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  const centavos = String(abs % 100).padStart(2, "0");
  return `${neg ? "-" : ""}R$ ${inteiro},${centavos}`;
}

/**
 * Texto curto do parcelamento, com a conta real. Quando a divisão não é exata, diz o valor
 * da 1ª parcela (que leva os centavos que sobram).
 */
export function installmentsLabelOf({ finalCents, depositCents, installments }) {
  const n = Math.min(MAX_INSTALLMENTS, Math.max(1, toInt(installments, 1)));
  const deposit = Math.max(0, toInt(depositCents));
  const rest = Math.max(0, toInt(finalCents) - deposit);
  const parts = [];
  if (deposit > 0) parts.push(`Entrada de ${formatReais(deposit)}`);
  if (rest > 0) {
    if (n === 1) parts.push(deposit > 0 ? `saldo de ${formatReais(rest)}` : `${formatReais(rest)} à vista`);
    else {
      const base = Math.floor(rest / n);
      const first = rest - base * (n - 1);
      parts.push(first === base ? `${n}x de ${formatReais(base)}` : `${n}x de ${formatReais(base)} (1ª de ${formatReais(first)})`);
    }
  }
  return parts.join(" + ");
}
