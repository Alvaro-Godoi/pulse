import React, { Suspense, lazy, useMemo, useState } from "react";
import { ChevronDown, ChevronRight, ClipboardList, Eye, FilePlus2, History, RotateCcw, Smile, Trash2, X } from "lucide-react";
import {
  TOOTH_STATUS_META,
  type OdontoData,
  type ToothEntry,
  type ToothFace,
  type ToothStatus,
} from "../../lib/especialidades";
import {
  DECIDUOUS_ARCHES,
  MOBILITY_LABELS,
  PERMANENT_ARCHES,
  PROC_SUGGESTIONS,
  TREATMENT_STATUSES,
  anamneseHasContent,
  buildProposalItems,
  faceLabel,
  faceLayout,
  faceLetter,
  markedTeeth,
  odontogramSnapshots,
  toothHasContent,
  toothHistory,
  type NoteLike,
} from "../../lib/odonto.mjs";
import { AnamneseAlertList, AnamneseOdontoPanel, useAnamneseAlerts } from "./AnamneseOdontoPanel";
import "../../styles/especialidades.css";

const Mouth3D = lazy(() => import("./Mouth3D").then((m) => ({ default: m.Mouth3D })));

const STATUSES: ToothStatus[] = [
  "higido",
  "carie",
  "restaurado",
  "canal",
  "extracao",
  "fratura",
  "selante",
  "implante",
  "protese",
  "ausente",
];

const FACES: ToothFace[] = ["V", "M", "O", "D", "L"];
const MOBILITY: Array<0 | 1 | 2 | 3> = [0, 1, 2, 3];

function fmtDate(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? "" : d.toLocaleDateString("pt-BR");
}

/*
 * Etapa sugerida para cada achado ao montar o plano de tratamento. Suposição clínica
 * comum (dor e infecção primeiro, depois restaurações, depois reabilitação); o dentista
 * pode trocar a etapa de qualquer item na aba Planos.
 */
const PLAN_STAGES = [
  { key: "urgencia", title: "Urgência e controle de infecção" },
  { key: "restauradora", title: "Restaurações" },
  { key: "reabilitacao", title: "Reabilitação e prótese" },
];
const STAGE_FOR_STATUS: Record<ToothStatus, string> = {
  higido: "restauradora",
  carie: "restauradora",
  restaurado: "restauradora",
  canal: "urgencia",
  extracao: "urgencia",
  implante: "reabilitacao",
  protese: "reabilitacao",
  ausente: "reabilitacao",
  fratura: "urgencia",
  selante: "restauradora",
};

export type PlanItemFromTeeth = { title: string; qty: number; unitReais: string; tooth: string; faces: string[]; stage: string };

const ToothSvg: React.FC<{ num: string; entry?: ToothEntry; selected: boolean }> = ({ num, entry, selected }) => {
  const lay = faceLayout(num) as { top: ToothFace; bottom: ToothFace; left: ToothFace; right: ToothFace };
  const status = entry?.status || "higido";
  const color = TOOTH_STATUS_META[status]?.color || "#94a3b8";
  const faces = new Set<ToothFace>(entry?.faces || []);
  const fillFace = (f: ToothFace) => {
    if (status === "ausente") return "transparent";
    if (faces.size > 0) return faces.has(f) ? color : "var(--papel)";
    return status === "higido" ? "var(--papel)" : color + "33";
  };
  const stroke = selected ? "var(--tinta)" : status === "higido" ? "var(--linha)" : color;

  return (
    <svg width="28" height="28" viewBox="0 0 32 32" aria-hidden="true">
      <polygon points="2,2 30,2 23,9 9,9" style={{ fill: fillFace(lay.top), stroke }} strokeWidth="1.2" />
      <polygon points="9,23 23,23 30,30 2,30" style={{ fill: fillFace(lay.bottom), stroke }} strokeWidth="1.2" />
      <polygon points="2,2 9,9 9,23 2,30" style={{ fill: fillFace(lay.left), stroke }} strokeWidth="1.2" />
      <polygon points="30,2 30,30 23,23 23,9" style={{ fill: fillFace(lay.right), stroke }} strokeWidth="1.2" />
      <rect x="9" y="9" width="14" height="14" style={{ fill: fillFace("O"), stroke }} strokeWidth="1.2" />
      {status === "extracao" && (
        <>
          <line x1="4" y1="4" x2="28" y2="28" stroke="#991b1b" strokeWidth="2.4" />
          <line x1="28" y1="4" x2="4" y2="28" stroke="#991b1b" strokeWidth="2.4" />
        </>
      )}
      {status === "ausente" && (
        <line x1="5" y1="16" x2="27" y2="16" stroke="#64748b" strokeWidth="2" strokeDasharray="3 2" />
      )}
      {status === "canal" && <circle cx="16" cy="16" r="4" fill="#ea580c" />}
      {status === "fratura" && (
        <polyline points="7,5 14,13 11,17 19,24 25,28" fill="none" stroke="#9d174d" strokeWidth="2.2" strokeLinejoin="round" />
      )}
      {status === "selante" && <circle cx="16" cy="16" r="3" fill="none" stroke="#0f766e" strokeWidth="1.8" />}
    </svg>
  );
};

export const OdontogramaPanel: React.FC<{
  value: OdontoData;
  onChange: (next: OdontoData) => void;
  /** Odontograma da última consulta (compatibilidade; prefira historyNotes). */
  historyTeeth?: Record<string, ToothEntry>;
  /** Evoluções anteriores do paciente, para o histórico por data. */
  historyNotes?: NoteLike[];
  patientAllergies?: string | null;
  patientMedications?: string | null;
  onCreateProposalFromTeeth?: (items: PlanItemFromTeeth[], stages: Array<{ key: string; title: string }>) => void;
}> = ({ value, onChange, historyTeeth, historyNotes, patientAllergies, patientMedications, onCreateProposalFromTeeth }) => {
  const dentition = value.dentition || "permanente";
  const teeth = value.teeth || {};
  const anamnese = value.anamnese || {};
  const [selectedTooth, setSelectedTooth] = useState<string>("");
  const [open2d, setOpen2d] = useState(false);
  const [openAnam, setOpenAnam] = useState(false);
  const [openHist, setOpenHist] = useState(false);
  const [viewNoteId, setViewNoteId] = useState<string>("");

  const snapshots = useMemo(() => odontogramSnapshots(historyNotes), [historyNotes]);
  const viewing = viewNoteId ? snapshots.find((sn) => sn.noteId === viewNoteId) : undefined;
  const shownTeeth = (viewing ? viewing.teeth : teeth) as Record<string, ToothEntry>;
  const previousTeeth = (snapshots[0]?.teeth as Record<string, ToothEntry> | undefined) || historyTeeth;

  const activeEntry: ToothEntry = (selectedTooth && teeth[selectedTooth]) || { status: "higido", faces: [] };
  const markedList = useMemo(() => markedTeeth(teeth), [teeth]);
  const proposalItems = useMemo(() => buildProposalItems(teeth), [teeth]);
  const selectedHistory = useMemo(
    () => (selectedTooth ? toothHistory(historyNotes, selectedTooth) : []),
    [historyNotes, selectedTooth],
  );
  const alerts = useAnamneseAlerts(anamnese, patientAllergies);
  const anamFilled = anamneseHasContent(anamnese as Record<string, unknown>);

  const updateTooth = (num: string, patch: Partial<ToothEntry>) => {
    if (!num) return;
    const cur = teeth[num] || { status: "higido", faces: [] };
    const nextEntry: ToothEntry = { ...cur, ...patch };
    const nextTeeth = { ...teeth };
    if (!toothHasContent(nextEntry)) delete nextTeeth[num];
    else nextTeeth[num] = nextEntry;
    onChange({ ...value, dentition, teeth: nextTeeth });
  };

  const toggleFace = (f: ToothFace) => {
    if (!selectedTooth) return;
    const set = new Set<ToothFace>(activeEntry.faces || []);
    if (set.has(f)) set.delete(f);
    else set.add(f);
    updateTooth(selectedTooth, { faces: FACES.filter((x) => set.has(x)) });
  };

  const copyTeeth = (source?: Record<string, ToothEntry>) => {
    if (!source || Object.keys(source).length === 0) return;
    onChange({ ...value, dentition, teeth: { ...source, ...teeth } });
  };

  const handleSendToProposal = () => {
    if (!onCreateProposalFromTeeth || proposalItems.length === 0) return;
    // Mesma regra de buildProposalItems (dente com procedimento digitado ou que pede tratamento),
    // com dente, faces e etapa sugerida para o plano de tratamento.
    const items: PlanItemFromTeeth[] = markedList
      .filter(([, t]) => String(t.procedure || "").trim() || TREATMENT_STATUSES.includes(t.status))
      .map(([num, t]) => ({
        title: String(t.procedure || "").trim() || PROC_SUGGESTIONS[t.status] || TOOTH_STATUS_META[t.status].label,
        qty: 1,
        unitReais: String(t.priceReais || "").trim(),
        tooth: num,
        faces: t.faces || [],
        stage: STAGE_FOR_STATUS[t.status] || "restauradora",
      }))
      .sort((a, b) => PLAN_STAGES.findIndex((s) => s.key === a.stage) - PLAN_STAGES.findIndex((s) => s.key === b.stage) || Number(a.tooth) - Number(b.tooth));
    if (items.length === 0) return;
    const stages = PLAN_STAGES.filter((s) => items.some((it) => it.stage === s.key));
    onCreateProposalFromTeeth(items, stages);
  };

  const selectTooth = (num: string) => {
    if (viewing) return;
    setSelectedTooth((prev) => (prev === num ? "" : num));
  };

  const renderQuadrant = (nums: string[]) => (
    <div className="odonto-quadrant">
      {nums.map((num) => {
        const entry = shownTeeth[num];
        const st = entry?.status || "higido";
        const meta = TOOTH_STATUS_META[st];
        return (
          <button
            key={num}
            type="button"
            className={`odonto-tooth${selectedTooth === num ? " is-selected" : ""}`}
            onClick={() => selectTooth(num)}
            disabled={Boolean(viewing)}
            aria-pressed={selectedTooth === num}
            title={`Dente ${num} · ${meta.label}${entry?.mobility ? ` · mobilidade grau ${entry.mobility}` : ""}`}
          >
            <span className="odonto-tooth-num">{num}</span>
            <ToothSvg num={num} entry={entry} selected={selectedTooth === num} />
            {st !== "higido" && (
              <span className="odonto-tooth-badge" style={{ background: meta.color }}>
                {meta.short}
              </span>
            )}
            {entry?.mobility ? <span className="odonto-tooth-mob">M{entry.mobility}</span> : null}
          </button>
        );
      })}
    </div>
  );

  const showPermanent = dentition !== "decidua";
  const showDeciduous = dentition !== "permanente";

  const setDentition = (d: NonNullable<OdontoData["dentition"]>) => {
    onChange({ ...value, dentition: d });
    if (d !== "permanente") setOpen2d(true);
    setSelectedTooth("");
  };

  return (
    <div className="esp-card">
      <div className="esp-card-head">
        <div>
          <h4 className="esp-card-title">
            <Smile size={16} /> Odontograma & Arcada 3D
          </h4>
          <span className="esp-card-sub">
            Clique em um dente (3D ou 2D) para editar. Clique de novo para desmarcar.
          </span>
        </div>
        <div className="esp-chips">
          <button type="button" className={`esp-chip${dentition === "permanente" ? " is-on" : ""}`} onClick={() => setDentition("permanente")}>
            Permanente (32)
          </button>
          <button type="button" className={`esp-chip${dentition === "mista" ? " is-on" : ""}`} onClick={() => setDentition("mista")}>
            Mista (52)
          </button>
          <button type="button" className={`esp-chip${dentition === "decidua" ? " is-on" : ""}`} onClick={() => setDentition("decidua")}>
            Decídua (20)
          </button>
          {previousTeeth && Object.keys(previousTeeth).length > 0 && (
            <button type="button" className="esp-chip" onClick={() => copyTeeth(previousTeeth)} title="Copiar o odontograma da última consulta (o que você já marcou hoje é mantido)">
              <RotateCcw size={12} /> Puxar anterior
            </button>
          )}
          {proposalItems.length > 0 && onCreateProposalFromTeeth && (
            <button type="button" className="btn btn-secondary btn-sm" onClick={handleSendToProposal}>
              <FilePlus2 size={13} /> Orçamento ({proposalItems.length})
            </button>
          )}
        </div>
      </div>

      <AnamneseAlertList alerts={alerts} />
      {!anamFilled && !patientAllergies && (
        <div className="esp-alert is-info">
          <div>
            <strong><ClipboardList size={12} /> Anamnese ainda não preenchida</strong>
            <div className="esp-card-sub">Preencha antes de anestesiar ou prescrever.</div>
          </div>
          <div className="esp-alert-actions">
            <button type="button" className="btn btn-secondary btn-sm" onClick={() => setOpenAnam(true)}>Abrir anamnese</button>
          </div>
        </div>
      )}

      {showPermanent && (
        <Suspense fallback={<div className="esp-3d-stage"><div className="esp-3d-overlay">Carregando Arcada Dentária 3D...</div></div>}>
          <Mouth3D
            teeth={teeth}
            selectedTooth={selectedTooth}
            onSelectTooth={(fdi) => setSelectedTooth((prev) => (!fdi || prev === fdi ? "" : fdi))}
          />
        </Suspense>
      )}
      {dentition === "mista" && (
        <div className="esp-card-sub">A arcada 3D mostra os permanentes. Os decíduos ficam no odontograma 2D abaixo.</div>
      )}

      {selectedTooth && (
        <div className="odonto-editor">
          <div className="esp-subbox-head">
            <span>Dente {selectedTooth}</span>
            <div style={{ display: "flex", gap: 6, alignItems: "center" }}>
              {teeth[selectedTooth] && (
                <button
                  type="button"
                  className="btn btn-secondary btn-sm"
                  onClick={() => updateTooth(selectedTooth, { status: "higido", faces: [], procedure: "", priceReais: "", note: "", mobility: 0 })}
                >
                  <Trash2 size={12} /> Limpar dente
                </button>
              )}
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => setSelectedTooth("")} title="Fechar seleção" aria-label="Fechar seleção">
                <X size={12} />
              </button>
            </div>
          </div>

          <div className="esp-chips">
            {STATUSES.map((st) => (
              <button
                key={st}
                type="button"
                aria-pressed={activeEntry.status === st}
                className={`esp-chip${activeEntry.status === st ? " is-on" : ""}`}
                onClick={() =>
                  updateTooth(selectedTooth, {
                    status: st,
                    procedure: activeEntry.procedure || PROC_SUGGESTIONS[st],
                  })
                }
              >
                {TOOTH_STATUS_META[st].label}
              </button>
            ))}
          </div>

          {activeEntry.status !== "higido" && activeEntry.status !== "ausente" && (
            <div>
              <span className="field-label">Faces acometidas</span>
              <div className="esp-chips">
                {FACES.map((f) => (
                  <button
                    key={f}
                    type="button"
                    aria-pressed={Boolean(activeEntry.faces?.includes(f))}
                    className={`esp-chip${activeEntry.faces?.includes(f) ? " is-on" : ""}`}
                    onClick={() => toggleFace(f)}
                  >
                    {faceLetter(selectedTooth, f)} · {faceLabel(selectedTooth, f)}
                  </button>
                ))}
              </div>
            </div>
          )}

          {activeEntry.status !== "ausente" && activeEntry.status !== "implante" && (
            <div>
              <span className="field-label">Mobilidade (Miller)</span>
              <div className="esp-chips">
                {MOBILITY.map((m) => (
                  <button
                    key={m}
                    type="button"
                    title={MOBILITY_LABELS[m]}
                    aria-pressed={(activeEntry.mobility || 0) === m}
                    className={`esp-chip${(activeEntry.mobility || 0) === m ? " is-on" : ""}`}
                    onClick={() => updateTooth(selectedTooth, { mobility: m })}
                  >
                    {m === 0 ? "Sem mobilidade" : `Grau ${m}`}
                  </button>
                ))}
              </div>
              {(activeEntry.mobility || 0) > 0 && (
                <div className="esp-card-sub">{MOBILITY_LABELS[(activeEntry.mobility || 0) as 0 | 1 | 2 | 3]}</div>
              )}
            </div>
          )}

          <div className="esp-grid-3">
            <div>
              <label className="field-label">Procedimento planejado</label>
              <input
                className="input"
                placeholder="Ex: Restauração resina"
                value={activeEntry.procedure || ""}
                onChange={(e) => updateTooth(selectedTooth, { procedure: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Valor estimado (R$)</label>
              <input
                className="input"
                inputMode="decimal"
                placeholder="250,00"
                value={activeEntry.priceReais || ""}
                onChange={(e) => updateTooth(selectedTooth, { priceReais: e.target.value })}
              />
            </div>
            <div>
              <label className="field-label">Observação do dente</label>
              <input
                className="input"
                placeholder="Sensibilidade ao frio..."
                value={activeEntry.note || ""}
                onChange={(e) => updateTooth(selectedTooth, { note: e.target.value })}
              />
            </div>
          </div>

          {selectedHistory.length > 0 && (
            <div className="odonto-tooth-history">
              <span className="field-label"><History size={12} /> Histórico do dente {selectedTooth}</span>
              <ul>
                {selectedHistory.slice(0, 8).map((h) => {
                  const e = h.entry as ToothEntry;
                  const st = TOOTH_STATUS_META[e.status]?.label || e.status;
                  const faces = e.faces?.length ? ` · faces ${e.faces.map((f) => faceLetter(selectedTooth, f)).join("")}` : "";
                  return (
                    <li key={h.noteId + h.date}>
                      <strong>{fmtDate(h.date)}</strong> — {st}{faces}
                      {e.mobility ? ` · mobilidade grau ${e.mobility}` : ""}
                      {e.procedure ? ` · ${e.procedure}` : ""}
                      {e.note ? ` · ${e.note}` : ""}
                    </li>
                  );
                })}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="esp-acc">
        <button type="button" className="esp-acc-trigger" onClick={() => setOpen2d((o) => !o)} aria-expanded={open2d}>
          <span className="esp-acc-left">
            {open2d ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            Odontograma 2D (FDI) & Legenda
          </span>
          <span className="esp-acc-meta">
            {markedList.length > 0 ? `${markedList.length} dente(s) marcado(s)` : "Recolhido"}
          </span>
        </button>
        {open2d && (
          <div className="esp-acc-body">
            {viewing && (
              <div className="esp-alert is-info">
                <div>
                  <strong><Eye size={12} /> Odontograma de {fmtDate(viewing.date)} (somente leitura)</strong>
                  <div className="esp-card-sub">{viewing.markedCount} dente(s) com registro nessa consulta.</div>
                </div>
                <div className="esp-alert-actions">
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => { copyTeeth(viewing.teeth as Record<string, ToothEntry>); setViewNoteId(""); }}>
                    Copiar para hoje
                  </button>
                  <button type="button" className="btn btn-secondary btn-sm" onClick={() => setViewNoteId("")}>
                    Voltar para hoje
                  </button>
                </div>
              </div>
            )}
            <div className="odonto-arches">
              {showPermanent && (
                <div className="odonto-arch-row">
                  {renderQuadrant(PERMANENT_ARCHES.upperR)}
                  <div className="odonto-divider" />
                  {renderQuadrant(PERMANENT_ARCHES.upperL)}
                </div>
              )}
              {showDeciduous && (
                <div className="odonto-arch-row">
                  {renderQuadrant(DECIDUOUS_ARCHES.upperR)}
                  <div className="odonto-divider" />
                  {renderQuadrant(DECIDUOUS_ARCHES.upperL)}
                </div>
              )}
              {showDeciduous && (
                <div className="odonto-arch-row">
                  {renderQuadrant(DECIDUOUS_ARCHES.lowerR)}
                  <div className="odonto-divider" />
                  {renderQuadrant(DECIDUOUS_ARCHES.lowerL)}
                </div>
              )}
              {showPermanent && (
                <div className="odonto-arch-row">
                  {renderQuadrant(PERMANENT_ARCHES.lowerR)}
                  <div className="odonto-divider" />
                  {renderQuadrant(PERMANENT_ARCHES.lowerL)}
                </div>
              )}
            </div>
            <div className="odonto-legend">
              {STATUSES.filter((s) => s !== "higido").map((s) => (
                <span key={s} className="odonto-legend-item">
                  <span className="odonto-dot" style={{ background: TOOTH_STATUS_META[s].color }} />
                  {TOOTH_STATUS_META[s].label}
                </span>
              ))}
              <span className="odonto-legend-item">
                <span className="odonto-tooth-mob is-legend">M1–3</span> Mobilidade
              </span>
            </div>
          </div>
        )}
      </div>

      {snapshots.length > 0 && (
        <div className="esp-acc">
          <button type="button" className="esp-acc-trigger" onClick={() => setOpenHist((o) => !o)} aria-expanded={openHist}>
            <span className="esp-acc-left">
              {openHist ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
              Histórico por data
            </span>
            <span className="esp-acc-meta">{snapshots.length} consulta(s)</span>
          </button>
          {openHist && (
            <div className="esp-acc-body">
              <ul className="odonto-snapshots">
                {snapshots.map((sn) => (
                  <li key={sn.noteId + sn.date} className={viewNoteId === sn.noteId ? "is-on" : ""}>
                    <span>
                      <strong>{fmtDate(sn.date)}</strong> · {sn.markedCount} dente(s) com registro
                      {sn.dentition !== "permanente" ? ` · dentição ${sn.dentition === "mista" ? "mista" : "decídua"}` : ""}
                    </span>
                    <button
                      type="button"
                      className="btn btn-secondary btn-sm"
                      onClick={() => {
                        setViewNoteId(sn.noteId);
                        setSelectedTooth("");
                        setOpen2d(true);
                      }}
                    >
                      <Eye size={12} /> Ver
                    </button>
                  </li>
                ))}
              </ul>
            </div>
          )}
        </div>
      )}

      <div className="esp-acc">
        <button type="button" className="esp-acc-trigger" onClick={() => setOpenAnam((o) => !o)} aria-expanded={openAnam}>
          <span className="esp-acc-left">
            {openAnam ? <ChevronDown size={15} /> : <ChevronRight size={15} />}
            Anamnese odontológica
          </span>
          <span className="esp-acc-meta">
            {alerts.filter((x) => x.level === "critico").length > 0
              ? `${alerts.filter((x) => x.level === "critico").length} alerta(s) crítico(s)`
              : anamFilled ? "Preenchida" : "Não preenchida"}
          </span>
        </button>
        {openAnam && (
          <div className="esp-acc-body">
            <AnamneseOdontoPanel
              value={anamnese}
              onChange={(next) => onChange({ ...value, dentition, anamnese: next })}
              patientAllergies={patientAllergies}
              patientMedications={patientMedications}
            />
          </div>
        )}
      </div>
    </div>
  );
};
