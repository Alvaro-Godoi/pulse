import React, { useMemo, useState } from "react";
import { AlertOctagon, AlertTriangle, CheckCircle2, Info, Syringe } from "lucide-react";
import type { OdontoAnamnese } from "../../lib/especialidades";
import {
  ANESTHETICS,
  VASOCONSTRICTORS,
  anamneseAlerts,
  classifyBloodPressure,
  classifyGlucose,
  formatIsoDayBr,
  gestationalTrimester,
  maxAnestheticDose,
  suggestsCardiacEpiLimit,
  todayIso,
  type AnamneseAlert,
  type AnestheticKey,
  type VasoKey,
} from "../../lib/odonto.mjs";

type BoolKey = {
  [K in keyof OdontoAnamnese]-?: NonNullable<OdontoAnamnese[K]> extends boolean ? K : never;
}[keyof OdontoAnamnese];
type TextKey = Exclude<keyof OdontoAnamnese, BoolKey>;

const SECTIONS: Array<{ title: string; items: Array<[BoolKey, string]> }> = [
  {
    title: "Doenças e condições",
    items: [
      ["hipertensao", "Hipertensão"],
      ["diabetes", "Diabetes"],
      ["cardiopatia", "Cardiopatia (infarto, angina, insuficiência, arritmia)"],
      ["altoRiscoEndocardite", "Prótese valvar, endocardite prévia ou cardiopatia congênita de alto risco"],
      ["marcapasso", "Marcapasso / CDI"],
      ["avc", "AVC prévio"],
      ["asma", "Asma / DPOC"],
      ["epilepsia", "Epilepsia / convulsões"],
      ["doencaRenal", "Doença renal"],
      ["doencaHepatica", "Doença hepática / hepatite"],
      ["coagulopatia", "Distúrbio de coagulação (hemofilia, plaquetas baixas)"],
      ["imunossupressao", "HIV, transplante ou imunossupressão"],
      ["quimioterapia", "Quimioterapia atual"],
      ["radioterapiaCabecaPescoco", "Radioterapia de cabeça e pescoço"],
    ],
  },
  {
    title: "Medicamentos",
    items: [
      ["anticoagulante", "Anticoagulante"],
      ["antiagregante", "Antiagregante (AAS, clopidogrel)"],
      ["antirreabsortivo", "Bifosfonato / denosumabe (osteoporose, câncer)"],
      ["corticoide", "Corticoide de uso contínuo"],
    ],
  },
  {
    title: "Alergias",
    items: [
      ["alergiaAnestesico", "Anestésico local"],
      ["alergiaPenicilina", "Penicilina / amoxicilina"],
      ["alergiaAines", "AINEs / AAS"],
      ["alergiaLatex", "Látex"],
    ],
  },
  {
    title: "Gestação e hábitos",
    items: [
      ["gestante", "Gestante"],
      ["lactante", "Amamentando"],
      ["fumante", "Fumante"],
      ["etilista", "Consumo frequente de álcool"],
    ],
  },
  {
    title: "Histórico odontológico",
    items: [
      ["sangramentoGengival", "Sangramento gengival"],
      ["sensibilidade", "Sensibilidade dentinária"],
      ["bruxismo", "Bruxismo / apertamento"],
      ["dorAtm", "Dor ou estalo na ATM"],
      ["xerostomia", "Boca seca"],
      ["sangramentoProlongado", "Sangramento prolongado após extração"],
      ["complicacaoAnestesia", "Reação anterior à anestesia"],
    ],
  },
];

const LEVEL_META: Record<AnamneseAlert["level"], { cls: string; Icon: typeof Info; label: string }> = {
  critico: { cls: "is-err", Icon: AlertOctagon, label: "Crítico" },
  atencao: { cls: "is-warn", Icon: AlertTriangle, label: "Atenção" },
  info: { cls: "is-info", Icon: Info, label: "Informação" },
};

/** Alertas clínicos sempre visíveis no topo da ficha odontológica. */
export const AnamneseAlertList: React.FC<{ alerts: AnamneseAlert[]; showInfo?: boolean }> = ({ alerts, showInfo = false }) => {
  const shown = alerts.filter((a) => showInfo || a.level !== "info");
  if (shown.length === 0) return null;
  return (
    <div className="esp-alerts" role="region" aria-label="Alertas da anamnese">
      {shown.map((a) => {
        const meta = LEVEL_META[a.level];
        return (
          <div key={a.id} className={`esp-alert ${meta.cls}`} role={a.level === "critico" ? "alert" : undefined}>
            <div>
              <strong className="odonto-alert-title">
                <meta.Icon size={13} aria-hidden="true" /> <span className="odonto-alert-level">{meta.label}:</span> {a.title}
              </strong>
              {a.detail && <div className="esp-card-sub">{a.detail}</div>}
            </div>
          </div>
        );
      })}
    </div>
  );
};

export function useAnamneseAlerts(an: OdontoAnamnese | undefined, patientAllergies?: string | null) {
  return useMemo(
    () => anamneseAlerts(an as Record<string, unknown> | undefined, { today: todayIso(), patientAllergies }),
    [an, patientAllergies],
  );
}

const AnestheticCalculator: React.FC<{ anamnese: OdontoAnamnese; onWeight: (v: string) => void }> = ({ anamnese, onWeight }) => {
  const [anesthetic, setAnesthetic] = useState<AnestheticKey>("lidocaina");
  const [pct, setPct] = useState<number>(2);
  const [vaso, setVaso] = useState<VasoKey>("epi_1_100000");
  const [volume, setVolume] = useState("1,8");
  const suggestedCardiac = suggestsCardiacEpiLimit(anamnese as Record<string, unknown>);
  const [cardiacOverride, setCardiacOverride] = useState<boolean | null>(null);
  const cardiac = cardiacOverride ?? suggestedCardiac;

  const result = maxAnestheticDose({
    anesthetic,
    concentrationPct: pct,
    vasoconstrictor: vaso,
    weightKg: anamnese.pesoKg || "",
    cartridgeMl: volume,
    cardiac,
  });
  const n = (v: number, d = 1) => v.toLocaleString("pt-BR", { maximumFractionDigits: d });

  return (
    <div className="esp-subbox">
      <div className="esp-subbox-head">
        <span><Syringe size={13} /> Dose máxima de anestésico local</span>
      </div>
      <div className="esp-grid-3">
        <div>
          <label className="field-label" htmlFor="anest-sal">Anestésico</label>
          <select
            id="anest-sal"
            className="input"
            value={anesthetic}
            onChange={(e) => {
              const k = e.target.value as AnestheticKey;
              setAnesthetic(k);
              setPct(ANESTHETICS[k].concentrations[0]);
              if (k === "prilocaina") setVaso("felipressina");
              else if (vaso === "felipressina") setVaso("epi_1_100000");
            }}
          >
            {(Object.keys(ANESTHETICS) as AnestheticKey[]).map((k) => (
              <option key={k} value={k}>{ANESTHETICS[k].label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="anest-pct">Concentração</label>
          <select id="anest-pct" className="input" value={pct} onChange={(e) => setPct(Number(e.target.value))}>
            {ANESTHETICS[anesthetic].concentrations.map((c) => (
              <option key={c} value={c}>{n(c)}%</option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="anest-vaso">Vasoconstritor</label>
          <select id="anest-vaso" className="input" value={vaso} onChange={(e) => setVaso(e.target.value as VasoKey)}>
            {(Object.keys(VASOCONSTRICTORS) as VasoKey[]).map((k) => (
              <option key={k} value={k}>{VASOCONSTRICTORS[k].label}</option>
            ))}
          </select>
        </div>
        <div>
          <label className="field-label" htmlFor="anest-peso">Peso do paciente (kg)</label>
          <input id="anest-peso" className="input" inputMode="decimal" placeholder="70" value={anamnese.pesoKg || ""} onChange={(e) => onWeight(e.target.value)} />
        </div>
        <div>
          <label className="field-label" htmlFor="anest-vol">Volume do tubete (mL)</label>
          <input id="anest-vol" className="input" inputMode="decimal" value={volume} onChange={(e) => setVolume(e.target.value)} />
        </div>
        <div>
          <span className="field-label">Limite de epinefrina</span>
          <div className="esp-chips">
            <button type="button" className={`esp-chip${!cardiac ? " is-on" : ""}`} onClick={() => setCardiacOverride(false)}>0,2 mg</button>
            <button type="button" className={`esp-chip${cardiac ? " is-on" : ""}`} onClick={() => setCardiacOverride(true)}>0,04 mg (cardiopata)</button>
          </div>
        </div>
      </div>
      {result ? (
        <div className="odonto-dose-result" aria-live="polite">
          <div className="odonto-dose-main">
            Até <strong>{result.wholeCartridges} tubete(s)</strong> nesta sessão
            {result.cartridges !== result.wholeCartridges && <span className="esp-card-sub"> (limite exato: {n(result.cartridges)})</span>}
          </div>
          <ul className="odonto-dose-steps">
            <li>
              {n(pct)}% = {n(pct * 10)} mg/mL × {n(Number(String(volume).replace(",", ".")), 2)} mL = <strong>{n(result.mgPerCartridge, 2)} mg</strong> por tubete
            </li>
            <li>
              {ANESTHETICS[anesthetic].label}: {n(ANESTHETICS[anesthetic].mgPerKg)} mg/kg × {anamnese.pesoKg} kg = {n(result.byWeightMg, 2)} mg
              {result.limitedBy === "teto" ? ` → limitado ao teto de ${ANESTHETICS[anesthetic].maxMg} mg` : ` (teto ${ANESTHETICS[anesthetic].maxMg} mg)`}
              {" "}→ {n(result.maxMg, 2)} mg ÷ {n(result.mgPerCartridge, 2)} mg = {n(result.cartridgesByAnesthetic)} tubete(s)
            </li>
            {result.cartridgesByEpi !== null && (
              <li>
                Epinefrina: {n(result.epiMgPerCartridge, 3)} mg por tubete; limite {n(result.epiLimitMg, 2)} mg → {n(result.cartridgesByEpi)} tubete(s)
                {result.limitingFactor === "vasoconstritor" && <strong> (é o vasoconstritor que limita)</strong>}
              </li>
            )}
          </ul>
          <div className="esp-card-sub">
            Doses máximas conservadoras (Malamed; AAPD 2026; bula da prilocaína). Valores arredondados para baixo. Use a menor dose que funcione. Articaína não é indicada abaixo de 4 anos e bupivacaína abaixo de 12; em bebês com menos de 6 meses, reduzir 30%.
          </div>
        </div>
      ) : (
        <div className="esp-card-sub">Informe o peso (1 a 300 kg) e o volume do tubete para calcular.</div>
      )}
    </div>
  );
};

export const AnamneseOdontoPanel: React.FC<{
  value: OdontoAnamnese;
  onChange: (next: OdontoAnamnese) => void;
  patientAllergies?: string | null;
  patientMedications?: string | null;
}> = ({ value, onChange, patientAllergies, patientMedications }) => {
  const a = value || {};
  const set = (patch: Partial<OdontoAnamnese>) => onChange({ ...a, ...patch });
  const toggle = (k: BoolKey) => set({ [k]: !a[k] } as Partial<OdontoAnamnese>);
  const text = (k: TextKey, v: string) => set({ [k]: v } as Partial<OdontoAnamnese>);
  const bp = classifyBloodPressure(a.paSistolica, a.paDiastolica);
  const gl = classifyGlucose(a.glicemia);
  const tri = a.gestante ? gestationalTrimester(a.gestanteSemanas) : null;
  const alerts = useAnamneseAlerts(a, patientAllergies);
  const infos = alerts.filter((x) => x.level === "info");

  return (
    <div className="odonto-anam">
      {a.origem && !a.revisadaEm && (
        <div className="esp-alert is-warn">
          <div>
            <strong>Anamnese copiada da consulta de {formatIsoDayBr(a.origem)}</strong>
            <div className="esp-card-sub">Pergunte ao paciente se algo mudou (remédios, doenças, gestação) e confirme.</div>
          </div>
          <div className="esp-alert-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => set({ revisadaEm: todayIso(), origem: undefined })}>
              <CheckCircle2 size={13} /> Revisada com o paciente
            </button>
          </div>
        </div>
      )}
      {a.revisadaEm && <div className="esp-card-sub">Revisada com o paciente em {formatIsoDayBr(a.revisadaEm)}.</div>}

      {(patientAllergies || patientMedications) && (
        <div className="esp-card-sub">
          Do cadastro do paciente: {patientAllergies ? `alergias: ${patientAllergies}` : ""}
          {patientAllergies && patientMedications ? " · " : ""}
          {patientMedications ? `medicamentos: ${patientMedications}` : ""}
        </div>
      )}

      {SECTIONS.map((sec) => (
        <div key={sec.title} className="odonto-anam-section">
          <span className="field-label">{sec.title}</span>
          <div className="esp-chips">
            {sec.items.map(([k, label]) => (
              <button key={k} type="button" aria-pressed={Boolean(a[k])} className={`esp-chip${a[k] ? " is-on" : ""}`} onClick={() => toggle(k)}>
                {label}
              </button>
            ))}
          </div>

          {sec.title === "Doenças e condições" && (
            <div className="esp-grid-2">
              {a.diabetes && (
                <div>
                  <label className="field-label" htmlFor="anam-dm">Tipo de diabetes</label>
                  <select id="anam-dm" className="input" value={a.diabetesTipo || ""} onChange={(e) => set({ diabetesTipo: e.target.value as OdontoAnamnese["diabetesTipo"] })}>
                    <option value="">Não informado</option>
                    <option value="1">Tipo 1</option>
                    <option value="2">Tipo 2</option>
                    <option value="gestacional">Gestacional</option>
                  </select>
                </div>
              )}
              <div>
                <label className="field-label" htmlFor="anam-outras">Outras doenças</label>
                <input id="anam-outras" className="input" value={a.outrasDoencas || ""} onChange={(e) => text("outrasDoencas", e.target.value)} placeholder="Ex: hipotireoidismo" />
              </div>
            </div>
          )}

          {sec.title === "Medicamentos" && (
            <>
              {a.anticoagulante && (
                <div className="esp-grid-3">
                  <div>
                    <label className="field-label" htmlFor="anam-antic">Qual anticoagulante</label>
                    <select id="anam-antic" className="input" value={a.anticoagulanteTipo || ""} onChange={(e) => set({ anticoagulanteTipo: e.target.value as OdontoAnamnese["anticoagulanteTipo"] })}>
                      <option value="">Não informado</option>
                      <option value="varfarina">Varfarina (Marevan, Coumadin)</option>
                      <option value="doac">Rivaroxabana, apixabana, dabigatrana ou edoxabana</option>
                      <option value="outro">Outro</option>
                    </select>
                  </div>
                  {a.anticoagulanteTipo === "varfarina" && (
                    <>
                      <div>
                        <label className="field-label" htmlFor="anam-inr">INR</label>
                        <input id="anam-inr" className="input" inputMode="decimal" placeholder="2,5" value={a.inr || ""} onChange={(e) => text("inr", e.target.value)} />
                      </div>
                      <div>
                        <label className="field-label" htmlFor="anam-inr-data">Data do INR</label>
                        <input id="anam-inr-data" type="date" className="input" max={todayIso()} value={a.inrData || ""} onChange={(e) => text("inrData", e.target.value)} />
                      </div>
                    </>
                  )}
                </div>
              )}
              {a.antirreabsortivo && (
                <div className="esp-chips">
                  <button type="button" className={`esp-chip${a.antirreabsortivoVia === "oral" ? " is-on" : ""}`} onClick={() => set({ antirreabsortivoVia: "oral" })}>Via oral</button>
                  <button type="button" className={`esp-chip${a.antirreabsortivoVia === "injetavel" ? " is-on" : ""}`} onClick={() => set({ antirreabsortivoVia: "injetavel" })}>Injetável (IV ou subcutâneo)</button>
                </div>
              )}
              <div>
                <label className="field-label" htmlFor="anam-meds">Medicamentos em uso</label>
                <input id="anam-meds" className="input" value={a.medicamentosEmUso || ""} onChange={(e) => text("medicamentosEmUso", e.target.value)} placeholder="Nome e dose" />
              </div>
            </>
          )}

          {sec.title === "Alergias" && (
            <div>
              <label className="field-label" htmlFor="anam-alerg">Outras alergias</label>
              <input id="anam-alerg" className="input" value={a.alergiaOutras || ""} onChange={(e) => text("alergiaOutras", e.target.value)} placeholder="Ex: dipirona, iodo" />
            </div>
          )}

          {sec.title === "Gestação e hábitos" && a.gestante && (
            <div className="esp-grid-2">
              <div>
                <label className="field-label" htmlFor="anam-ig">Idade gestacional (semanas)</label>
                <input id="anam-ig" className="input" inputMode="numeric" placeholder="20" value={a.gestanteSemanas || ""} onChange={(e) => text("gestanteSemanas", e.target.value)} />
              </div>
              <div className="esp-card-sub odonto-anam-hint">
                {tri ? `${tri}º trimestre` : a.gestanteSemanas ? "Informe semanas inteiras de 1 a 42" : ""}
              </div>
            </div>
          )}

          {sec.title === "Histórico odontológico" && (
            <div className="esp-grid-2">
              <div>
                <label className="field-label" htmlFor="anam-hig">Higiene oral</label>
                <input id="anam-hig" className="input" value={a.higiene || ""} onChange={(e) => text("higiene", e.target.value)} placeholder="Ex: escova 3x ao dia, usa fio" />
              </div>
              <div>
                <label className="field-label" htmlFor="anam-ult">Última ida ao dentista</label>
                <input id="anam-ult" className="input" value={a.ultimaConsulta || ""} onChange={(e) => text("ultimaConsulta", e.target.value)} placeholder="Ex: há 2 anos" />
              </div>
            </div>
          )}
        </div>
      ))}

      <div className="odonto-anam-section">
        <span className="field-label">Sinais de hoje</span>
        <div className="esp-grid-3">
          <div>
            <label className="field-label" htmlFor="anam-pa-s">PA sistólica (mmHg)</label>
            <input id="anam-pa-s" className="input" inputMode="numeric" placeholder="120" value={a.paSistolica || ""} onChange={(e) => text("paSistolica", e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="anam-pa-d">PA diastólica (mmHg)</label>
            <input id="anam-pa-d" className="input" inputMode="numeric" placeholder="80" value={a.paDiastolica || ""} onChange={(e) => text("paDiastolica", e.target.value)} />
          </div>
          <div>
            <label className="field-label" htmlFor="anam-gl">Glicemia capilar (mg/dL)</label>
            <input id="anam-gl" className="input" inputMode="numeric" placeholder="95" value={a.glicemia || ""} onChange={(e) => text("glicemia", e.target.value)} />
          </div>
        </div>
        {(bp || gl) && (
          <div className="esp-card-sub">
            {bp && `PA: ${bp.label} (Diretriz Brasileira de Hipertensão 2025)`}
            {bp && gl ? " · " : ""}
            {gl && `Glicemia: ${gl.label}`}
          </div>
        )}
      </div>

      <AnestheticCalculator anamnese={a} onWeight={(v) => text("pesoKg", v)} />

      <div>
        <label className="field-label" htmlFor="anam-obs">Observações da anamnese</label>
        <textarea id="anam-obs" className="input" rows={2} value={a.observacoes || ""} onChange={(e) => text("observacoes", e.target.value)} />
      </div>

      {infos.length > 0 && <AnamneseAlertList alerts={infos} showInfo />}
      <div className="esp-card-sub">Os alertas são apoio à decisão e não substituem a avaliação clínica.</div>
    </div>
  );
};
