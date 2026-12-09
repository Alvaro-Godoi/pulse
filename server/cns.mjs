/**
 * Normaliza o formato do CNS para integrações. Isso verifica apenas 15 dígitos;
 * a existência e validade cadastral precisam ser confirmadas no CADSUS.
 */
export function normalizeCns(value) {
  if (typeof value !== "string") return null;
  const cns = value.trim().replace(/[ .-]/g, "");
  if (!cns) return "";
  return /^\d{15}$/.test(cns) && !/^0+$/.test(cns) ? cns : null;
}
