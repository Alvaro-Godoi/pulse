import type { RxDraftItem } from "./cds-farmaco";
export interface ModeloReceita { id: string; grupo: string; titulo: string; nota?: string; itens: RxDraftItem[] }
export const RECEITAS_ODONTO: ModeloReceita[];
export const ORIENTACOES_ODONTO: { id: string; titulo: string; texto: string }[];
export const ATESTADO_ODONTO_BASE_LEGAL: string;
export function quantidadeTratamento(input: { unidadesPorDose: number; intervaloHoras: number; dias: number }): number;
export function frascosNecessarios(input: { mlPorUso: number; usosPorDia: number; dias: number; frascoMl: number }): { totalMl: number; frascos: number };
