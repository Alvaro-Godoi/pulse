export type ItemStatus = "pending" | "in_progress" | "done";
export type TreatmentStatus = "not_started" | "in_progress" | "completed";
export type PaymentMethod = "pix" | "cartao_credito" | "cartao_debito" | "boleto" | "dinheiro" | "transferencia";

export interface ScheduleEntry {
  kind: "entrada" | "parcela";
  number: number;
  of?: number;
  amountCents: number;
  dueDate: string;
}

export const ITEM_STATUSES: ItemStatus[];
export const PAYMENT_METHODS: PaymentMethod[];
export const MAX_INSTALLMENTS: number;

export function validDate(v: unknown): string | null;
export function addMonths(dateStr: string, n: number): string;
export function treatmentStatusOf(items: Array<{ status: string }>): TreatmentStatus;
export function buildSchedule(input: {
  finalCents: number;
  depositCents: number;
  installments: number;
  firstDueDate?: string | null;
  startDate: string;
}): ScheduleEntry[];
export function formatReais(cents: number): string;
export function installmentsLabelOf(input: { finalCents: number; depositCents: number; installments: number }): string;
