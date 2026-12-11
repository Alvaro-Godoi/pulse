import { request } from "./api";
import type { PeriogramaData, PerioSummary, PerioIndices, PerioDiagnostico } from "./periograma.mjs";
import type { RecallStatus } from "./retornos.mjs";

export interface Periograma {
  id: string;
  patientId: string;
  professionalId: string | null;
  professionalName: string;
  professionalRegistry: string;
  examDate: string;
  status: "draft" | "finalized";
  data: PeriogramaData;
  summary: PerioSummary;
  createdBy: string;
  createdAt: string;
  updatedAt: string;
  finalizedAt: string | null;
}

export interface PeriogramaListItem extends Omit<Periograma, "data" | "summary"> {
  summary: { indices: PerioIndices | null; diagnostico: PerioDiagnostico | null };
}

export interface RetornoItem {
  patientId: string;
  name: string;
  phone: string;
  hasPhone: boolean;
  lastVisitDate: string | null;
  status: RecallStatus;
  intervalMonths: number;
  intervalIsCustom: boolean;
  suggestedMonths: number | null;
  dueDate: string | null;
  daysUntilDue: number | null;
  monthsSinceVisit: number | null;
  nextAppointmentDate: string | null;
  snoozeUntil: string | null;
  lastContactAt: string | null;
  lastContactChannel: string;
  lastContactBy: string;
  contactCount: number;
  note: string;
  message: string;
  whatsappUrl: string | null;
}

export interface RetornoRow {
  intervalMonths: number | null;
  snoozeUntil: string | null;
  lastContactAt: string | null;
  lastContactChannel: string;
  lastContactBy: string;
  contactCount: number;
  note: string;
}

export interface OdontoConfig {
  recallMonths: number;
  recallWindowDays: number;
  recallTemplate: string;
  recallTemplateIsDefault: boolean;
  hiddenSections: string[];
  optionalSections: string[];
  dentalPreset: string[];
}

const enc = encodeURIComponent;

export const odontoApi = {
  periogramas: (patientId: string) => request<{ periogramas: PeriogramaListItem[] }>(`/api/admin/odonto/pacientes/${enc(patientId)}/periogramas`),
  periograma: (id: string) => request<{ periograma: Periograma }>(`/api/admin/odonto/periogramas/${enc(id)}`),
  criarPeriograma: (patientId: string, body: { data: PeriogramaData; examDate?: string; status?: "draft" | "finalized" }) =>
    request<{ periograma: Periograma }>(`/api/admin/odonto/pacientes/${enc(patientId)}/periogramas`, { method: "POST", body }),
  salvarPeriograma: (id: string, body: { data: PeriogramaData; examDate?: string; status?: "draft" | "finalized" }) =>
    request<{ periograma: Periograma }>(`/api/admin/odonto/periogramas/${enc(id)}`, { method: "PUT", body }),
  apagarPeriograma: (id: string) => request<{ ok: boolean }>(`/api/admin/odonto/periogramas/${enc(id)}`, { method: "DELETE" }),

  retornos: () =>
    request<{ today: string; items: RetornoItem[]; counts: Record<RecallStatus, number>; config: { recallMonths: number; recallWindowDays: number } }>("/api/admin/odonto/retornos"),
  ajustarRetorno: (patientId: string, body: { intervalMonths?: number | null; snoozeUntil?: string | null; note?: string }) =>
    request<{ retorno: RetornoRow }>(`/api/admin/odonto/retornos/${enc(patientId)}`, { method: "PUT", body }),
  registrarContato: (patientId: string, channel: "whatsapp" | "whatsapp_link" | "telefone" | "presencial" | "outro") =>
    request<{ retorno: RetornoRow }>(`/api/admin/odonto/retornos/${enc(patientId)}/contato`, { method: "POST", body: { channel } }),
  enviarRetorno: (patientId: string, text: string) =>
    request<{ conversationId: string; retorno: RetornoRow }>(`/api/admin/odonto/retornos/${enc(patientId)}/enviar`, { method: "POST", body: { text } }),

  config: () => request<{ config: OdontoConfig }>("/api/admin/odonto/config"),
  salvarConfig: (body: Partial<Pick<OdontoConfig, "recallMonths" | "recallWindowDays" | "recallTemplate" | "hiddenSections">>) =>
    request<{ config: OdontoConfig }>("/api/admin/odonto/config", { method: "PUT", body }),
};
