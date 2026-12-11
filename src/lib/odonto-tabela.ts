import { ApiError, getStoredClinicId, request } from "./api";

/** Item do catálogo odontológico (o servidor é a fonte: server/odonto-procedimentos.mjs). */
export interface OdontoCatalogoItem {
  key: string;
  nome: string;
  grupo: string;
  unidade: string;
  unidadeLabel: string;
  tuss: string;
  fontes: string;
  duracaoMin: number;
  retornoDias: number;
  serviceId: string | null;
  serviceActive: boolean | null;
}

export interface OdontoCatalogo {
  grupos: string[];
  unidades: Record<string, string>;
  itens: OdontoCatalogoItem[];
  fontes: Record<string, string>;
  aviso: string;
}

export interface ReajusteItem {
  id: string;
  name: string;
  antesCents: number;
  depoisCents: number;
  sinalAntesCents: number;
  sinalDepoisCents: number;
}

export interface ReajusteResumo {
  percentBp: number;
  arredondar: "centavo" | "real" | "cinco" | "dez";
  itens: ReajusteItem[];
  quantidade: number;
  alterados: number;
  totalAntesCents: number;
  totalDepoisCents: number;
  aplicado: boolean;
}

/** Mesma lista do servidor, para a tela funcionar antes de o catálogo carregar. */
export const UNIDADES_ODONTO: Record<string, string> = {
  procedimento: "por procedimento",
  dente: "por dente",
  sextante: "por sextante",
  arcada: "por arcada",
  boca: "boca toda",
  sessao: "por sessão",
  segmento: "por segmento",
  raiz: "por raiz",
  peca: "por peça",
  unidade: "por unidade",
};

export const odontoApi = {
  catalogo: () => request<OdontoCatalogo>("/api/admin/studio/odonto/catalogo"),
  importar: (itens: Array<{ key: string; priceCents: number; depositCents?: number }>) =>
    request<{ criados: number; pulados: string[]; serviceIds: string[] }>("/api/admin/studio/odonto/importar", {
      method: "POST",
      body: { itens },
    }),
  reajuste: (body: {
    percent: string;
    arredondar: string;
    odontoGroup?: string;
    aplicar?: boolean;
    esperado?: { quantidade: number; totalAntesCents: number; totalDepoisCents: number };
  }) =>
    request<ReajusteResumo>("/api/admin/studio/services/reajuste", { method: "POST", body }),
  baixarPlanilha: async (fileName = "tabela-de-precos.csv") => {
    const headers: Record<string, string> = {};
    const clinicId = getStoredClinicId();
    if (clinicId) headers["X-Clinic-Id"] = clinicId;
    const res = await fetch("/api/admin/studio/services.csv", { headers, credentials: "same-origin" });
    if (!res.ok) throw new ApiError("Não foi possível baixar a planilha.", res.status);
    const url = URL.createObjectURL(await res.blob());
    const a = document.createElement("a");
    a.href = url;
    a.download = fileName;
    a.click();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
  },
};
