import React, { useEffect, useState } from "react";
import { Save, Smile } from "lucide-react";
import { odontoApi, type OdontoConfig } from "../lib/api-odonto";

/** Nome e explicação de cada módulo que a clínica pode tirar do menu. */
const MODULOS: Record<string, { label: string; desc: string }> = {
  sus: { label: "Radar SUS", desc: "Tabela SIGTAP, diff mensal do DATASUS e editais de prefeitura." },
  bpa: { label: "BPA automático", desc: "Arquivo de faturamento SUS (BPA) para a prefeitura." },
  consulta: { label: "Consulta SUS", desc: "Busca de CID-10 e procedimentos SIGTAP." },
  pedagio: { label: "Pedágio", desc: "Página de apoio ao projeto open source do Pulso." },
  agencia: { label: "Agência & API", desc: "Clonar clínicas, chaves de API e webhooks." },
  crm: { label: "CRM Kanban", desc: "Funil de pacientes em colunas." },
  radar: { label: "Recuperação", desc: "Faltas a evitar, orçamentos parados e retornos." },
  relatorios: { label: "Relatórios", desc: "O mês da clínica em números." },
  contratos: { label: "Contratos", desc: "Pacotes e contratos com convênios e prefeituras." },
  site: { label: "Estúdio do Site", desc: "Editor da página pública da clínica." },
  ia: { label: "IA da clínica", desc: "Agentes de IA e gastos." },
};

/**
 * Configurações > Módulos do menu. Esconder um módulo só tira do menu lateral:
 * os dados ficam guardados e o módulo volta a aparecer quando a gestão religar.
 */
export const ModulosPanel: React.FC<{ onNotice?: (tone: "ok" | "err", text: string) => void }> = ({ onNotice }) => {
  const [config, setConfig] = useState<OdontoConfig | null>(null);
  const [hidden, setHidden] = useState<Set<string>>(new Set());
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");

  useEffect(() => {
    odontoApi
      .config()
      .then((r) => {
        setConfig(r.config);
        setHidden(new Set(r.config.hiddenSections));
      })
      .catch((err) => setError(err instanceof Error ? err.message : "Não foi possível carregar."));
  }, []);

  const salvar = async (next: Set<string>) => {
    setSaving(true);
    setError("");
    try {
      const r = await odontoApi.salvarConfig({ hiddenSections: [...next] });
      setConfig(r.config);
      setHidden(new Set(r.config.hiddenSections));
      window.dispatchEvent(new CustomEvent("pulso:modulos", { detail: { hiddenSections: r.config.hiddenSections } }));
      onNotice?.("ok", "Menu atualizado.");
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Não foi possível salvar.";
      setError(msg);
      onNotice?.("err", msg);
    } finally {
      setSaving(false);
    }
  };

  if (!config) return <p className="cfg-muted">{error || "Carregando..."}</p>;

  const toggle = (id: string) => {
    const next = new Set(hidden);
    if (next.has(id)) next.delete(id);
    else next.add(id);
    setHidden(next);
  };

  return (
    <div className="mod-panel">
      <div className="mod-preset">
        <div>
          <strong>
            <Smile size={16} /> Clínica odontológica
          </strong>
          <p>Esconde o que é de faturamento SUS e o que não é do dia a dia do consultório ({config.dentalPreset.map((s) => MODULOS[s]?.label || s).join(", ")}).</p>
        </div>
        <button type="button" className="btn btn-secondary btn-sm" disabled={saving} onClick={() => void salvar(new Set([...hidden, ...config.dentalPreset]))}>
          Aplicar
        </button>
      </div>
      <ul className="mod-list">
        {config.optionalSections.map((id) => (
          <li key={id}>
            <label className="mod-item">
              <input type="checkbox" checked={!hidden.has(id)} onChange={() => toggle(id)} />
              <span>
                <strong>{MODULOS[id]?.label || id}</strong>
                <small>{MODULOS[id]?.desc || ""}</small>
              </span>
            </label>
          </li>
        ))}
      </ul>
      <p className="mod-hint">Marcado aparece no menu. Esconder não apaga nada: os dados continuam guardados e o módulo volta quando você marcar de novo.</p>
      {error && <p className="mod-err">{error}</p>}
      <button type="button" className="btn btn-primary btn-sm" disabled={saving} onClick={() => void salvar(hidden)}>
        <Save size={14} /> Salvar menu
      </button>
    </div>
  );
};

export default ModulosPanel;
