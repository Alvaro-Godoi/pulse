export type PerioSiteKey = "DV" | "V" | "MV" | "DL" | "L" | "ML";
export interface PerioSite { ps?: number; rec?: number; ss?: boolean; sup?: boolean; placa?: boolean }
export interface PerioTooth {
  ausente?: boolean;
  implante?: boolean;
  mobilidade?: number;
  furca?: Partial<Record<"V" | "L" | "M" | "D", number>>;
  sites?: Partial<Record<PerioSiteKey, PerioSite>>;
  nota?: string;
}
export interface PeriogramaData {
  teeth: Record<string, PerioTooth>;
  placaAvaliada?: boolean;
  perdasPorPeriodontite?: number;
  perdaOsseaPct?: number;
  idade?: number;
  progressaoNic5anos?: number;
  cigarrosDia?: number;
  diabetes?: boolean;
  hba1c?: number;
  historicoPeriodontite?: boolean;
  reabilitacaoComplexa?: boolean;
  observacoes?: string;
}
export interface PerioIndices {
  dentesPresentes: number;
  dentesAusentes: number;
  implantes: number;
  dentesAvaliados: number;
  sitiosAvaliados: number;
  completo: boolean;
  psMedia: number | null;
  nicMedia: number | null;
  sitiosComNic: number;
  sitiosSemRecessao: number;
  ps4SemRecessao: number;
  psMax: number | null;
  sangramentoSitios: number;
  sangramentoPct: number | null;
  supuracaoSitios: number;
  ps4Sitios: number;
  ps4Pct: number | null;
  ps5Sitios: number;
  ps6Sitios: number;
  bolsasSangrantes: number;
  placaSitios: number | null;
  placaPct: number | null;
}
export interface PerioGrau { grau: "A" | "B" | "C"; fonte: string; razoes: string[] }
export interface PerioDiagnostico {
  categoria: "incompleto" | "saude" | "observar" | "gengivite" | "periodontite";
  titulo: string;
  razoes: string[];
  estagio: number | null;
  estagioRomano?: string;
  grau: PerioGrau | null;
  extensao: string | null;
  dentesEnvolvidos?: string[];
  estado: "estavel" | "inflamacao_gengival" | "instavel" | null;
}
export interface PerioToothSummary {
  avaliados: number;
  maxPs: number | null;
  maxNic: number | null;
  maxNicInter: number | null;
  ss: number;
  sup: number;
  placa: number;
  furcaMax: number | null;
  mobilidade: number | null;
  livreNic3Ps4: boolean;
}
export interface PerioSummary {
  indices: PerioIndices;
  diagnostico: PerioDiagnostico;
  dentes: Record<string, PerioToothSummary>;
  implantes: { dente: string; psMax: number | null; sangramento: number; supuracao: number }[];
  aviso: string;
}
export const SITE_KEYS: PerioSiteKey[];
export const INTERPROXIMAL_SITES: PerioSiteKey[];
export const FREE_SITES: PerioSiteKey[];
export const UPPER_ARCH: string[];
export const LOWER_ARCH: string[];
export const PERMANENT_TEETH: string[];
export const DISCLAIMER: string;
export function furcationSitesFor(tooth: string): ("V" | "L" | "M" | "D")[];
export function isUpper(tooth: string): boolean;
export function isMolar(tooth: string): boolean;
export function isIncisor(tooth: string): boolean;
export function areAdjacent(a: string, b: string): boolean;
export function hasNonAdjacentPair(teeth: string[]): boolean;
export function sanitizePeriograma(raw: unknown): PeriogramaData;
export function siteNic(site: PerioSite | undefined): number | null;
export function toothSummary(t: PerioTooth | undefined): PerioToothSummary;
export function summarizePeriograma(raw: unknown): PerioSummary;
export function gradePeriodontitis(raw: Partial<PeriogramaData>): PerioGrau;
export function comparePeriogramas(a: unknown, b: unknown): Record<"psMedia" | "nicMedia" | "sangramentoPct" | "ps4Sitios" | "bolsasSangrantes" | "placaPct", number | null>;
export function suggestedRecallMonths(summary: PerioSummary | { diagnostico?: PerioDiagnostico } | null | undefined): number | null;
