/**
 * Preço em reais digitado no formato brasileiro -> centavos inteiros, sem ponto flutuante.
 * Aceita "250", "250,5", "250,00", "1.250,00", "R$ 1.250", "1250.50" (ponto decimal com 1-2 casas).
 * Devolve null quando o texto é vazio ou ambíguo/errado (ex.: "1,2,3", "12.34.5", "1.25,00", "-5").
 */
export function parsePrecoBr(raw) {
  let t = String(raw ?? "").trim().replace(/^R\$\s*/i, "").replace(/\s+/g, "");
  if (!t) return null;
  let inteiro;
  let frac = "";
  if (t.includes(",")) {
    const m = /^([1-9]\d{0,2}(?:\.\d{3})+|\d+),(\d{1,2})$/.exec(t);
    if (!m) return null;
    inteiro = m[1].replace(/\./g, "");
    frac = m[2];
  } else if (/^[1-9]\d{0,2}(?:\.\d{3})+$/.test(t)) {
    inteiro = t.replace(/\./g, "");
  } else {
    const m = /^(\d+)(?:\.(\d{1,2}))?$/.exec(t);
    if (!m) return null;
    inteiro = m[1];
    frac = m[2] || "";
  }
  if (inteiro.length > 9) return null;
  return Number(inteiro) * 100 + Number((frac + "00").slice(0, 2));
}

/** 125000 -> "1.250,00" */
export function formatPrecoBr(cents) {
  const c = Math.round(Number(cents) || 0);
  const neg = c < 0;
  const abs = Math.abs(c);
  const inteiro = String(Math.floor(abs / 100)).replace(/\B(?=(\d{3})+(?!\d))/g, ".");
  return `${neg ? "-" : ""}${inteiro},${String(abs % 100).padStart(2, "0")}`;
}
