export type FdiArches = { upperR: string[]; upperL: string[]; lowerR: string[]; lowerL: string[] };
export const PERMANENT_ARCHES: FdiArches;
export const DECIDUOUS_ARCHES: FdiArches;

export function isValidFdi(num: string): boolean;
export function isDeciduousTooth(num: string): boolean;
export function isUpperTooth(num: string): boolean;
export function isAnteriorTooth(num: string): boolean;
export function faceLabel(num: string, face: string): string;
export function faceLetter(num: string, face: string): string;
export function faceLayout(num: string): { top: string; bottom: string; left: string; right: string };
export function teethOfDentition(dentition?: string): string[];

export const MOBILITY_LABELS: Record<0 | 1 | 2 | 3, string>;
export const TREATMENT_STATUSES: string[];
export const PROC_SUGGESTIONS: Record<string, string>;
export const STATUS_LABELS: Record<string, string>;

export type OdontoToothLike = {
  status?: string;
  faces?: string[];
  procedure?: string;
  priceReais?: string;
  note?: string;
  mobility?: number;
};

export function toothHasContent(entry?: OdontoToothLike | null): boolean;
export function markedTeeth<T extends OdontoToothLike>(teeth?: Record<string, T> | null): Array<[string, T]>;
export function buildProposalItems(teeth?: Record<string, OdontoToothLike> | null): Array<{ title: string; qty: number; unitReais: string }>;

export type NoteLike = {
  id?: string;
  createdAt?: string;
  encounterAt?: string | null;
  specialtyKey?: string;
  specialtyData?: unknown;
};
export type OdontogramSnapshot<T = OdontoToothLike> = {
  noteId: string;
  date: string;
  dentition: string;
  teeth: Record<string, T>;
  markedCount: number;
};
export function odontogramSnapshots(notes?: NoteLike[] | null): OdontogramSnapshot[];
export function toothHistory(notes: NoteLike[] | null | undefined, num: string): Array<{ date: string; noteId: string; entry: OdontoToothLike }>;

export function daysBetween(fromIso: string, toIso: string): number | null;
export function todayIso(now?: Date): string;
export function formatIsoDayBr(iso?: string | null): string;
export function parseDecimal(raw: unknown): number | null;

export type BloodPressureClass = { key: string; label: string; level: number; sys: number; dia: number };
export function classifyBloodPressure(sys: unknown, dia: unknown): BloodPressureClass | null;
export function classifyGlucose(raw: unknown): { key: string; label: string; value: number } | null;
export function gestationalTrimester(weeks: unknown): 1 | 2 | 3 | null;
export function evaluateInr(inr: unknown, inrDate: string | undefined, today: string): { key: string; inr?: number; ageDays?: number | null };

export type AnestheticKey = "lidocaina" | "mepivacaina" | "articaina" | "prilocaina" | "bupivacaina";
export type VasoKey = "epi_1_50000" | "epi_1_100000" | "epi_1_200000" | "felipressina" | "sem";
export const ANESTHETICS: Record<AnestheticKey, { label: string; mgPerKg: number; maxMg: number; concentrations: number[] }>;
export const VASOCONSTRICTORS: Record<VasoKey, { label: string; epiMgPerMl: number }>;
export const EPI_MAX_MG_HEALTHY: number;
export const EPI_MAX_MG_CARDIAC: number;
export type AnestheticDose = {
  mgPerCartridge: number;
  byWeightMg: number;
  maxMg: number;
  limitedBy: "peso" | "teto";
  cartridgesByAnesthetic: number;
  epiMgPerCartridge: number;
  epiLimitMg: number;
  cartridgesByEpi: number | null;
  cartridges: number;
  wholeCartridges: number;
  limitingFactor: "anestesico" | "vasoconstritor";
};
export function maxAnestheticDose(input: {
  anesthetic: AnestheticKey | string;
  concentrationPct: number;
  vasoconstrictor?: VasoKey | string;
  weightKg: number | string;
  cartridgeMl?: number | string;
  cardiac?: boolean;
}): AnestheticDose | null;

export type AnamneseAlert = { id: string; level: "critico" | "atencao" | "info"; title: string; detail: string };
export function anamneseAlerts(an: Record<string, unknown> | null | undefined, opts?: { today?: string; patientAllergies?: string | null }): AnamneseAlert[];
export function suggestsCardiacEpiLimit(an: Record<string, unknown> | null | undefined): boolean;
export const ANAMNESE_FLAG_LABELS: Record<string, string>;
export function anamneseFlags(an: Record<string, unknown> | null | undefined): string[];
export function anamneseHasContent(an: Record<string, unknown> | null | undefined): boolean;
