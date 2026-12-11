import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import { Activity, CalendarClock, CheckCircle2, ChevronRight, Plus, Printer, Save, Trash2, X } from "lucide-react";
import {
  DISCLAIMER,
  LOWER_ARCH,
  UPPER_ARCH,
  comparePeriogramas,
  furcationSitesFor,
  sanitizePeriograma,
  siteNic,
  suggestedRecallMonths,
  summarizePeriograma,
  type PerioSite,
  type PerioSiteKey,
  type PerioTooth,
  type PeriogramaData,
} from "../lib/periograma.mjs";
import { odontoApi, type Periograma, type PeriogramaListItem } from "../lib/api-odonto";
import "../styles/periograma.css";

type Face = "V" | "L";
type Field = "ps" | "rec";

const ROMAN = ["", "I", "II", "III"];

function idadeDe(birthDate?: string | null): number | null {
  if (!birthDate) return null;
  const b = new Date(`${String(birthDate).slice(0, 10)}T12:00:00`);
  if (Number.isNaN(b.getTime())) return null;
  const h = new Date();
  let a = h.getFullYear() - b.getFullYear();
  if (h.getMonth() < b.getMonth() || (h.getMonth() === b.getMonth() && h.getDate() < b.getDate())) a -= 1;
  return a > 0 && a < 120 ? a : null;
}

function hojeSp(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
}

function dataBr(d: string): string {
  const [y, m, dd] = d.slice(0, 10).split("-");
  return `${dd}/${m}/${y}`;
}

function fmtNum(n: number | null | undefined, places = 1): string {
  if (n === null || n === undefined) return "—";
  return n.toLocaleString("pt-BR", { minimumFractionDigits: 0, maximumFractionDigits: places });
}

/** Ordem dos sítios na tela: lado direito do paciente (quadrantes 1 e 4) aparece à esquerda, com a distal na ponta. */
function siteOrder(tooth: string, face: Face): PerioSiteKey[] {
  const right = tooth[0] === "1" || tooth[0] === "4";
  if (face === "V") return right ? ["DV", "V", "MV"] : ["MV", "V", "DV"];
  return right ? ["DL", "L", "ML"] : ["ML", "L", "DL"];
}

function furcaForFace(tooth: string, face: Face): ("V" | "L" | "M" | "D")[] {
  const all = furcationSitesFor(tooth);
  if (face === "V") return all.filter((s) => s === "V");
  return all.filter((s) => s !== "V");
}

const DIAG_TONE: Record<string, string> = {
  saude: "ok",
  observar: "info",
  gengivite: "alerta",
  periodontite: "erro",
  incompleto: "neutro",
};

const ESTADO_LABEL: Record<string, string> = {
  estavel: "Estável",
  inflamacao_gengival: "Estável com inflamação gengival",
  instavel: "Instável (bolsa ≥ 5 mm ou ≥ 4 mm sangrando)",
};

// ------------------------------------------------------------------------------------------
// Painel (aba da ficha do paciente)
// ------------------------------------------------------------------------------------------

export const PeriogramaPanel: React.FC<{
  patientId: string;
  patientName: string;
  birthDate?: string | null;
  canEdit: boolean;
}> = ({ patientId, patientName, birthDate, canEdit }) => {
  const [items, setItems] = useState<PeriogramaListItem[]>([]);
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [open, setOpen] = useState<{ current: Periograma | null; base: PeriogramaData; anterior: PeriogramaData | null; anteriorData: string | null } | null>(null);
  const [opening, setOpening] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await odontoApi.periogramas(patientId);
      setItems(res.periogramas);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar os periogramas.");
    } finally {
      setLoading(false);
    }
  }, [patientId]);

  useEffect(() => {
    void load();
  }, [load]);

  /** Exame finalizado mais recente antes de `exceptId`, para comparar a evolução. */
  const loadAnterior = async (exceptId: string | null, beforeDate: string | null) => {
    const prev = items.find((i) => i.status === "finalized" && i.id !== exceptId && (!beforeDate || i.examDate <= beforeDate));
    if (!prev) return { data: null, date: null };
    const full = await odontoApi.periograma(prev.id);
    return { data: full.periograma.data, date: prev.examDate };
  };

  const novo = async () => {
    setOpening(true);
    setError("");
    try {
      const anterior = await loadAnterior(null, null);
      // Começa com os dentes ausentes e implantes do último exame: o resto se mede de novo.
      const base: PeriogramaData = { teeth: {} };
      if (anterior.data) {
        for (const [t, v] of Object.entries(anterior.data.teeth || {})) {
          if (v.ausente) base.teeth[t] = { ausente: true };
          else if (v.implante) base.teeth[t] = { implante: true };
        }
        for (const k of ["perdasPorPeriodontite", "historicoPeriodontite", "diabetes", "hba1c", "cigarrosDia", "perdaOsseaPct"] as const) {
          if (anterior.data[k] !== undefined) (base as unknown as Record<string, unknown>)[k] = anterior.data[k];
        }
      }
      const idade = idadeDe(birthDate);
      if (idade) base.idade = idade;
      setOpen({ current: null, base, anterior: anterior.data, anteriorData: anterior.date });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível abrir o periograma.");
    } finally {
      setOpening(false);
    }
  };

  const abrir = async (id: string) => {
    setOpening(true);
    setError("");
    try {
      const res = await odontoApi.periograma(id);
      const anterior = await loadAnterior(id, res.periograma.examDate);
      setOpen({ current: res.periograma, base: res.periograma.data, anterior: anterior.data, anteriorData: anterior.date });
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível abrir o periograma.");
    } finally {
      setOpening(false);
    }
  };

  return (
    <section className="p360-section pg-panel">
      <div className="p360-section-head">
        <div>
          <h3 className="pg-panel-title">
            <Activity size={16} /> Periograma
          </h3>
          <p className="pg-muted">Sondagem em 6 sítios por dente, com cálculo de sangramento, bolsas, perda de inserção e classificação AAP/EFP 2017.</p>
        </div>
        {canEdit && (
          <button type="button" className="btn btn-primary btn-sm" onClick={novo} disabled={opening}>
            <Plus size={14} /> Novo periograma
          </button>
        )}
      </div>
      {error && <p className="p360-feedback-err">{error}</p>}
      {loading ? (
        <p className="pg-muted">Carregando...</p>
      ) : items.length === 0 ? (
        <div className="pg-empty">
          <p>Nenhum periograma registrado para {patientName.split(/\s+/)[0]}.</p>
          {canEdit && <p className="pg-muted">Clique em “Novo periograma” para registrar o primeiro exame.</p>}
        </div>
      ) : (
        <ul className="pg-list">
          {items.map((it) => {
            const d = it.summary.diagnostico;
            const ind = it.summary.indices;
            return (
              <li key={it.id}>
                <button type="button" className="pg-list-item" onClick={() => abrir(it.id)} disabled={opening}>
                  <span className="pg-list-date">{dataBr(it.examDate)}</span>
                  <span className={`pg-chip pg-tone-${DIAG_TONE[d?.categoria || "incompleto"]}`}>{d?.titulo || "Sem medidas"}</span>
                  <span className="pg-list-stats">
                    Sangramento {fmtNum(ind?.sangramentoPct)}% · PS média {fmtNum(ind?.psMedia, 2)} mm · {ind?.ps4Sitios ?? 0} sítios ≥ 4 mm
                  </span>
                  <span className={`pg-chip ${it.status === "finalized" ? "pg-tone-ok" : "pg-tone-neutro"}`}>{it.status === "finalized" ? "Finalizado" : "Rascunho"}</span>
                  <ChevronRight size={16} />
                </button>
              </li>
            );
          })}
        </ul>
      )}
      {open && (
        <PeriogramaEditor
          patientId={patientId}
          patientName={patientName}
          current={open.current}
          base={open.base}
          anterior={open.anterior}
          anteriorData={open.anteriorData}
          canEdit={canEdit}
          onClose={() => setOpen(null)}
          onSaved={() => void load()}
        />
      )}
    </section>
  );
};

// ------------------------------------------------------------------------------------------
// Editor em tela cheia
// ------------------------------------------------------------------------------------------

const PeriogramaEditor: React.FC<{
  patientId: string;
  patientName: string;
  current: Periograma | null;
  base: PeriogramaData;
  anterior: PeriogramaData | null;
  anteriorData: string | null;
  canEdit: boolean;
  onClose: () => void;
  onSaved: () => void;
}> = ({ patientId, patientName, current, base, anterior, anteriorData, canEdit, onClose, onSaved }) => {
  const [record, setRecord] = useState<Periograma | null>(current);
  const [data, setData] = useState<PeriogramaData>(() => sanitizePeriograma(base));
  const [examDate, setExamDate] = useState(current?.examDate || hojeSp());
  const [autoAdvance, setAutoAdvance] = useState(true);
  const [saving, setSaving] = useState(false);
  const [msg, setMsg] = useState<{ kind: "ok" | "err"; text: string } | null>(null);
  const [dirty, setDirty] = useState(false);
  const rootRef = useRef<HTMLDivElement | null>(null);

  const readOnly = !canEdit || record?.status === "finalized";
  const summary = useMemo(() => summarizePeriograma(data), [data]);
  const delta = useMemo(() => (anterior ? comparePeriogramas(anterior, data) : null), [anterior, data]);
  const recall = suggestedRecallMonths(summary);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === "Escape") onClose();
    };
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  const update = (fn: (d: PeriogramaData) => void) => {
    setData((prev) => {
      const next: PeriogramaData = JSON.parse(JSON.stringify(prev));
      fn(next);
      return next;
    });
    setDirty(true);
  };

  const setTooth = (tooth: string, patch: Partial<PerioTooth>) =>
    update((d) => {
      const t = { ...(d.teeth[tooth] || {}), ...patch };
      for (const k of Object.keys(t) as (keyof PerioTooth)[]) if (t[k] === undefined) delete t[k];
      d.teeth[tooth] = t;
    });

  const setSite = (tooth: string, site: PerioSiteKey, patch: Partial<PerioSite>) =>
    update((d) => {
      const t = d.teeth[tooth] || (d.teeth[tooth] = {});
      const sites = t.sites || (t.sites = {});
      const s = { ...(sites[site] || {}), ...patch };
      for (const k of Object.keys(s) as (keyof PerioSite)[]) if (s[k] === undefined || s[k] === false) delete s[k];
      sites[site] = s;
    });

  const cycleTooth = (tooth: string) => {
    if (readOnly) return;
    const t = data.teeth[tooth] || {};
    if (!t.ausente && !t.implante) setTooth(tooth, { ausente: true, implante: undefined, sites: undefined, furca: undefined, mobilidade: undefined });
    else if (t.ausente) setTooth(tooth, { ausente: undefined, implante: true, furca: undefined });
    else setTooth(tooth, { implante: undefined });
  };

  const focusNext = (el: HTMLInputElement) => {
    const row = el.dataset.row;
    const col = Number(el.dataset.col);
    const root = rootRef.current;
    if (!root || !row) return;
    const candidates = Array.from(root.querySelectorAll<HTMLInputElement>(`input[data-row="${row}"]`)).filter((x) => Number(x.dataset.col) > col && !x.disabled);
    candidates.sort((a, b) => Number(a.dataset.col) - Number(b.dataset.col));
    candidates[0]?.focus();
    candidates[0]?.select();
  };

  const onMeasure = (tooth: string, site: PerioSiteKey, field: Field, raw: string, el: HTMLInputElement) => {
    const clean = field === "ps" ? raw.replace(/\D/g, "").slice(0, 2) : raw.replace(/[^\d-]/g, "").replace(/(?!^)-/g, "").slice(0, 3);
    if (clean === "" || clean === "-") {
      setSite(tooth, site, { [field]: undefined });
      return;
    }
    const n = Number(clean);
    if (!Number.isFinite(n)) return;
    if (field === "ps" && n > 20) return;
    if (field === "rec" && (n < -10 || n > 20)) return;
    setSite(tooth, site, { [field]: n });
    if (autoAdvance && /^-?\d$/.test(clean)) focusNext(el);
  };

  const save = async (status: "draft" | "finalized") => {
    if (status === "finalized" && !window.confirm("Finalizar o periograma? Depois de finalizado ele não pode ser alterado (vale como registro do prontuário).")) return;
    setSaving(true);
    setMsg(null);
    try {
      const body = { data, examDate, status };
      const res = record ? await odontoApi.salvarPeriograma(record.id, body) : await odontoApi.criarPeriograma(patientId, body);
      setRecord(res.periograma);
      setDirty(false);
      setMsg({ kind: "ok", text: status === "finalized" ? "Periograma finalizado." : "Rascunho salvo." });
      onSaved();
    } catch (err) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : "Não foi possível salvar." });
    } finally {
      setSaving(false);
    }
  };

  const apagar = async () => {
    if (!record || !window.confirm("Apagar este rascunho de periograma?")) return;
    try {
      await odontoApi.apagarPeriograma(record.id);
      onSaved();
      onClose();
    } catch (err) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : "Não foi possível apagar." });
    }
  };

  const aplicarRetorno = async () => {
    if (!recall) return;
    try {
      await odontoApi.ajustarRetorno(patientId, { intervalMonths: recall });
      setMsg({ kind: "ok", text: `Retorno do paciente ajustado para a cada ${recall} meses.` });
    } catch (err) {
      setMsg({ kind: "err", text: err instanceof Error ? err.message : "Não foi possível ajustar o retorno." });
    }
  };

  const fecharSeguro = () => {
    if (dirty && !readOnly && !window.confirm("Há alterações não salvas. Fechar mesmo assim?")) return;
    onClose();
  };

  const d = summary.diagnostico;
  const ind = summary.indices;
  const num = (v: number | undefined) => (v === undefined ? "" : String(v));

  const setExtra = (k: keyof PeriogramaData, v: unknown) =>
    update((x) => {
      if (v === "" || v === undefined || v === null || v === false) delete (x as unknown as Record<string, unknown>)[k];
      else (x as unknown as Record<string, unknown>)[k] = v;
    });

  const numberField = (k: "perdasPorPeriodontite" | "perdaOsseaPct" | "idade" | "progressaoNic5anos" | "cigarrosDia" | "hba1c", label: string, hint: string, step = "1") => (
    <label className="pg-field">
      <span>{label}</span>
      <input
        className="input"
        type="number"
        step={step}
        min={0}
        value={num(data[k] as number | undefined)}
        disabled={readOnly}
        onChange={(e) => setExtra(k, e.target.value === "" ? undefined : Number(e.target.value))}
      />
      <small>{hint}</small>
    </label>
  );

  return (
    <div className="pg-overlay" role="dialog" aria-modal="true" aria-label={`Periograma de ${patientName}`}>
      <div className="pg-toolbar no-print">
        <div>
          <strong>Periograma · {patientName}</strong>
          <span className="pg-muted">
            {record ? (record.status === "finalized" ? `Finalizado em ${dataBr(record.finalizedAt || record.updatedAt)}` : "Rascunho") : "Novo exame"}
            {record?.professionalName ? ` · ${record.professionalName}${record.professionalRegistry ? ` (${record.professionalRegistry})` : ""}` : ""}
          </span>
        </div>
        <div className="pg-toolbar-btns">
          <label className="pg-inline">
            Data do exame
            <input className="input" type="date" value={examDate} max={hojeSp()} disabled={readOnly} onChange={(e) => { setExamDate(e.target.value); setDirty(true); }} />
          </label>
          {!readOnly && (
            <label className="pg-inline pg-check" title="Depois de digitar 1 algarismo a profundidade pula para o próximo sítio. Desligue para digitar 10 mm ou mais.">
              <input type="checkbox" checked={autoAdvance} onChange={(e) => setAutoAdvance(e.target.checked)} /> Avançar sozinho
            </label>
          )}
          {!readOnly && (
            <label className="pg-inline pg-check">
              <input type="checkbox" checked={Boolean(data.placaAvaliada)} onChange={(e) => setExtra("placaAvaliada", e.target.checked)} /> Registrar placa
            </label>
          )}
          <button type="button" className="btn btn-secondary btn-sm" onClick={() => window.print()}>
            <Printer size={14} /> Imprimir
          </button>
          {!readOnly && record && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={apagar} title="Apagar rascunho">
              <Trash2 size={14} />
            </button>
          )}
          {!readOnly && (
            <>
              <button type="button" className="btn btn-secondary btn-sm" onClick={() => save("draft")} disabled={saving}>
                <Save size={14} /> Salvar rascunho
              </button>
              <button type="button" className="btn btn-primary btn-sm" onClick={() => save("finalized")} disabled={saving || ind.sitiosAvaliados === 0}>
                <CheckCircle2 size={14} /> Finalizar
              </button>
            </>
          )}
          <button type="button" className="btn btn-ghost btn-sm" onClick={fecharSeguro} aria-label="Fechar">
            <X size={16} />
          </button>
        </div>
      </div>
      {msg && <p className={`pg-msg no-print ${msg.kind === "ok" ? "pg-msg-ok" : "pg-msg-err"}`} role="status">{msg.text}</p>}

      <div className="pg-body pg-print" ref={rootRef}>
        <header className="pg-print-head">
          <strong>Periograma</strong> · {patientName} · {dataBr(examDate)}
          {record?.professionalName ? ` · ${record.professionalName}${record.professionalRegistry ? ` · ${record.professionalRegistry}` : ""}` : ""}
        </header>

        <p className="pg-legend no-print">
          <b>PS</b> profundidade de sondagem · <b>Margem</b> distância da junção cemento-esmalte (JCE) à margem: <b>positivo</b> = recessão (raiz exposta), <b>negativo</b> = margem acima da JCE, <b>0</b> = na JCE ·{" "}
          <b>NIC</b> = PS + margem (só calcula com a margem preenchida) · clique no número do dente para marcar ausente → implante → presente.
        </p>

        {(
          [
            { arch: UPPER_ARCH, upper: true, faces: ["V", "L"] as Face[], label: "Arcada superior" },
            { arch: LOWER_ARCH, upper: false, faces: ["L", "V"] as Face[], label: "Arcada inferior" },
          ] as const
        ).map((blk, archIdx) => (
          <div key={blk.label} className="pg-arch">
            <h4>{blk.label}</h4>
            <div className="pg-scroll">
              {blk.faces.map((face, faceIdx) => (
                <ArchFace
                  key={face}
                  arch={blk.arch}
                  upper={blk.upper}
                  face={face}
                  rowKey={`${archIdx}${face}`}
                  showToothRow={faceIdx === 0}
                  showMobility={faceIdx === 0}
                  data={data}
                  summary={summary}
                  readOnly={readOnly}
                  onCycle={cycleTooth}
                  onMeasure={onMeasure}
                  onToggle={(t, s, k) => setSite(t, s, { [k]: !data.teeth[t]?.sites?.[s]?.[k] })}
                  onTooth={setTooth}
                />
              ))}
            </div>
          </div>
        ))}

        <div className="pg-results">
          <section className={`pg-card pg-diag pg-tone-${DIAG_TONE[d.categoria]}`}>
            <span className="pg-kicker">Sugestão diagnóstica</span>
            <h3>{d.titulo}</h3>
            {d.estado && <p className="pg-estado">Situação atual: {ESTADO_LABEL[d.estado]}</p>}
            <ul>
              {d.razoes.map((r, i) => (
                <li key={i}>{r}</li>
              ))}
              {d.grau?.razoes.map((r, i) => (
                <li key={`g${i}`}>{r}</li>
              ))}
            </ul>
            <p className="pg-aviso">{DISCLAIMER}</p>
            {recall && canEdit && (
              <button type="button" className="btn btn-secondary btn-sm no-print" onClick={aplicarRetorno}>
                <CalendarClock size={14} /> Lembrar retorno a cada {recall} meses
              </button>
            )}
          </section>

          <section className="pg-card">
            <span className="pg-kicker">Índices</span>
            <dl className="pg-indices">
              <div><dt>Sangramento à sondagem</dt><dd>{fmtNum(ind.sangramentoPct)}%<small>{ind.sangramentoSitios} de {ind.sitiosAvaliados} sítios</small></dd></div>
              <div><dt>PS média</dt><dd>{fmtNum(ind.psMedia, 2)} mm<small>maior {ind.psMax ?? "—"} mm</small></dd></div>
              <div><dt>NIC média</dt><dd>{fmtNum(ind.nicMedia, 2)} mm<small>{ind.sitiosComNic} sítios com margem</small></dd></div>
              <div><dt>Sítios PS ≥ 4 mm</dt><dd>{ind.ps4Sitios}<small>{fmtNum(ind.ps4Pct)}% · ≥ 5: {ind.ps5Sitios} · ≥ 6: {ind.ps6Sitios}</small></dd></div>
              <div><dt>Bolsas sangrando (≥ 4 mm)</dt><dd>{ind.bolsasSangrantes}</dd></div>
              <div><dt>Supuração</dt><dd>{ind.supuracaoSitios}<small>sítios</small></dd></div>
              <div><dt>Placa</dt><dd>{ind.placaPct === null ? "—" : `${fmtNum(ind.placaPct)}%`}<small>{ind.placaPct === null ? "não avaliada" : `${ind.placaSitios} sítios`}</small></dd></div>
              <div><dt>Dentes</dt><dd>{ind.dentesPresentes}<small>{ind.dentesAusentes} ausentes · {ind.implantes} implantes{ind.completo ? "" : " · exame incompleto"}</small></dd></div>
            </dl>
            {summary.implantes.length > 0 && (
              <p className="pg-muted">
                Implantes (fora dos índices dos dentes):{" "}
                {summary.implantes.map((i) => `${i.dente} PS máx. ${i.psMax ?? "—"} mm${i.sangramento ? `, ${i.sangramento} sangrando` : ""}${i.supuracao ? `, ${i.supuracao} com supuração` : ""}`).join("; ")}
              </p>
            )}
            {delta && anteriorData && (
              <div className="pg-delta">
                <span className="pg-kicker">Evolução desde {dataBr(anteriorData)}</span>
                <DeltaRow label="Sangramento" v={delta.sangramentoPct} unit=" p.p." />
                <DeltaRow label="PS média" v={delta.psMedia} unit=" mm" places={2} />
                <DeltaRow label="NIC média" v={delta.nicMedia} unit=" mm" places={2} />
                <DeltaRow label="Sítios PS ≥ 4" v={delta.ps4Sitios} unit="" />
                <DeltaRow label="Bolsas sangrando" v={delta.bolsasSangrantes} unit="" />
              </div>
            )}
          </section>

          <section className="pg-card pg-fatores">
            <span className="pg-kicker">Para estágio e grau</span>
            <div className="pg-fatores-grid">
              {numberField("perdasPorPeriodontite", "Dentes perdidos por periodontite", "1 a 4: estágio III · 5 ou mais: IV")}
              {numberField("perdaOsseaPct", "% de perda óssea (pior dente, RX)", "usada com a idade para o grau", "0.1")}
              {numberField("idade", "Idade (anos)", "da ficha do paciente")}
              {numberField("progressaoNic5anos", "Perda de inserção em 5 anos (mm)", "se houver exame antigo; tem prioridade", "0.1")}
              {numberField("cigarrosDia", "Cigarros por dia", "0 se não fuma")}
              <label className="pg-field pg-check-field">
                <span>
                  <input type="checkbox" disabled={readOnly} checked={Boolean(data.diabetes)} onChange={(e) => setExtra("diabetes", e.target.checked)} /> Diabetes
                </span>
                {data.diabetes && (
                  <input className="input" type="number" step="0.1" placeholder="HbA1c %" disabled={readOnly} value={num(data.hba1c)} onChange={(e) => setExtra("hba1c", e.target.value === "" ? undefined : Number(e.target.value))} />
                )}
                <small>HbA1c ≥ 7%: grau C</small>
              </label>
              <label className="pg-field pg-check-field">
                <span>
                  <input type="checkbox" disabled={readOnly} checked={Boolean(data.reabilitacaoComplexa)} onChange={(e) => setExtra("reabilitacaoComplexa", e.target.checked)} /> Precisa de reabilitação complexa
                </span>
                <small>disfunção mastigatória, colapso de mordida, migração dentária</small>
              </label>
            </div>
            <label className="pg-field">
              <span>Observações</span>
              <textarea className="input" rows={3} disabled={readOnly} value={data.observacoes || ""} onChange={(e) => setExtra("observacoes", e.target.value)} />
            </label>
          </section>
        </div>
      </div>
    </div>
  );
};

const DeltaRow: React.FC<{ label: string; v: number | null; unit: string; places?: number }> = ({ label, v, unit, places = 1 }) => {
  if (v === null) return null;
  const tone = v < 0 ? "pg-better" : v > 0 ? "pg-worse" : "";
  const sign = v > 0 ? "+" : "";
  return (
    <p className={`pg-delta-row ${tone}`}>
      <span>{label}</span>
      <strong>
        {sign}
        {fmtNum(v, places)}
        {unit}
      </strong>
    </p>
  );
};

// ------------------------------------------------------------------------------------------
// Uma face de uma arcada (vestibular ou lingual/palatina)
// ------------------------------------------------------------------------------------------

const ArchFace: React.FC<{
  arch: string[];
  upper: boolean;
  face: Face;
  rowKey: string;
  showToothRow: boolean;
  showMobility: boolean;
  data: PeriogramaData;
  summary: ReturnType<typeof summarizePeriograma>;
  readOnly: boolean;
  onCycle: (t: string) => void;
  onMeasure: (t: string, s: PerioSiteKey, f: Field, raw: string, el: HTMLInputElement) => void;
  onToggle: (t: string, s: PerioSiteKey, k: "ss" | "sup" | "placa") => void;
  onTooth: (t: string, patch: Partial<PerioTooth>) => void;
}> = ({ arch, upper, face, rowKey, showToothRow, showMobility, data, summary, readOnly, onCycle, onMeasure, onToggle, onTooth }) => {
  const faceLabel = face === "V" ? "Vestibular" : upper ? "Palatina" : "Lingual";
  const state = (t: string) => (data.teeth[t]?.ausente ? "ausente" : data.teeth[t]?.implante ? "implante" : "presente");

  const measureRow = (field: Field, label: string) => (
    <tr className={`pg-row-${field}`}>
      <th scope="row">{label}</th>
      {arch.map((t, ti) => (
        <td key={t} className={`pg-tooth-${state(t)}${ti === 7 ? " pg-mid" : ""}`}>
          <div className="pg-sites">
            {siteOrder(t, face).map((s, si) => {
              const site = data.teeth[t]?.sites?.[s];
              const v = site?.[field];
              const deep = field === "ps" && typeof v === "number" && v >= 4;
              return (
                <input
                  key={s}
                  className={`pg-in${deep ? (v! >= 6 ? " pg-deep6" : v! >= 5 ? " pg-deep5" : " pg-deep4") : ""}${field === "rec" && typeof v === "number" && v > 0 ? " pg-rec" : ""}`}
                  inputMode={field === "ps" ? "numeric" : "text"}
                  aria-label={`${field === "ps" ? "Profundidade" : "Margem"} ${t} ${s}`}
                  data-row={`${rowKey}-${field}`}
                  data-col={ti * 3 + si}
                  value={v === undefined ? "" : String(v)}
                  disabled={readOnly || state(t) === "ausente"}
                  onFocus={(e) => e.currentTarget.select()}
                  onChange={(e) => onMeasure(t, s, field, e.target.value, e.currentTarget)}
                />
              );
            })}
          </div>
        </td>
      ))}
    </tr>
  );

  const toggleRow = (k: "ss" | "sup" | "placa", label: string) => (
    <tr className={`pg-row-${k}`}>
      <th scope="row">{label}</th>
      {arch.map((t, ti) => (
        <td key={t} className={`pg-tooth-${state(t)}${ti === 7 ? " pg-mid" : ""}`}>
          <div className="pg-sites">
            {siteOrder(t, face).map((s) => {
              const on = Boolean(data.teeth[t]?.sites?.[s]?.[k]);
              return (
                <button
                  key={s}
                  type="button"
                  className={`pg-dot pg-dot-${k}${on ? " is-on" : ""}`}
                  aria-pressed={on}
                  aria-label={`${label} ${t} ${s}`}
                  disabled={readOnly || state(t) === "ausente"}
                  onClick={() => onToggle(t, s, k)}
                />
              );
            })}
          </div>
        </td>
      ))}
    </tr>
  );

  return (
    <table className="pg-table">
      <caption>{faceLabel}</caption>
      <tbody>
        {showToothRow && (
          <tr className="pg-row-teeth">
            <th scope="row">Dente</th>
            {arch.map((t, ti) => (
              <td key={t} className={`pg-tooth-${state(t)}${ti === 7 ? " pg-mid" : ""}`}>
                <button type="button" className="pg-tooth-btn" onClick={() => onCycle(t)} disabled={readOnly} title={state(t) === "presente" ? "Presente (clique: ausente)" : state(t) === "ausente" ? "Ausente (clique: implante)" : "Implante (clique: presente)"}>
                  {t}
                  {state(t) === "implante" && <small>imp</small>}
                  {state(t) === "ausente" && <small>aus</small>}
                </button>
              </td>
            ))}
          </tr>
        )}
        {showMobility && (
          <tr className="pg-row-mob">
            <th scope="row">Mobilidade</th>
            {arch.map((t, ti) => (
              <td key={t} className={`pg-tooth-${state(t)}${ti === 7 ? " pg-mid" : ""}`}>
                <select
                  className="pg-sel"
                  aria-label={`Mobilidade ${t}`}
                  disabled={readOnly || state(t) === "ausente"}
                  value={data.teeth[t]?.mobilidade ?? ""}
                  onChange={(e) => onTooth(t, { mobilidade: e.target.value === "" ? undefined : Number(e.target.value) })}
                >
                  <option value="">–</option>
                  <option value="0">0</option>
                  <option value="1">I</option>
                  <option value="2">II</option>
                  <option value="3">III</option>
                </select>
              </td>
            ))}
          </tr>
        )}
        <tr className="pg-row-furca">
          <th scope="row">Furca</th>
          {arch.map((t, ti) => {
            const fs = furcaForFace(t, face);
            return (
              <td key={t} className={`pg-tooth-${state(t)}${ti === 7 ? " pg-mid" : ""}`}>
                <div className="pg-sites">
                  {state(t) === "presente" &&
                    fs.map((f) => (
                      <select
                        key={f}
                        className="pg-sel"
                        title={`Furca ${f === "V" ? "vestibular" : f === "L" ? "lingual" : f === "M" ? "mesial (por palatina)" : "distal (por palatina)"}`}
                        aria-label={`Furca ${t} ${f}`}
                        disabled={readOnly}
                        value={data.teeth[t]?.furca?.[f] ?? ""}
                        onChange={(e) => {
                          const furca = { ...(data.teeth[t]?.furca || {}) };
                          if (e.target.value === "") delete furca[f];
                          else furca[f] = Number(e.target.value);
                          onTooth(t, { furca: Object.keys(furca).length ? furca : undefined });
                        }}
                      >
                        <option value="">–</option>
                        <option value="0">0</option>
                        <option value="1">I</option>
                        <option value="2">II</option>
                        <option value="3">III</option>
                      </select>
                    ))}
                </div>
              </td>
            );
          })}
        </tr>
        {upper ? (
          <>
            <ChartRow arch={arch} face={face} upper={upper} data={data} />
            {measureRow("rec", "Margem")}
            {measureRow("ps", "PS")}
          </>
        ) : (
          <>
            {measureRow("ps", "PS")}
            {measureRow("rec", "Margem")}
          </>
        )}
        <tr className="pg-row-nic">
          <th scope="row">NIC</th>
          {arch.map((t, ti) => (
            <td key={t} className={`pg-tooth-${state(t)}${ti === 7 ? " pg-mid" : ""}`}>
              <div className="pg-sites">
                {siteOrder(t, face).map((s) => {
                  const nic = siteNic(data.teeth[t]?.sites?.[s]);
                  return (
                    <span key={s} className={`pg-nic${nic !== null && nic >= 5 ? " pg-nic-alta" : nic !== null && nic >= 3 ? " pg-nic-media" : ""}`}>
                      {nic ?? ""}
                    </span>
                  );
                })}
              </div>
            </td>
          ))}
        </tr>
        {toggleRow("ss", "Sangra")}
        {toggleRow("sup", "Supura")}
        {data.placaAvaliada && toggleRow("placa", "Placa")}
        {!upper && <ChartRow arch={arch} face={face} upper={upper} data={data} />}
        {showToothRow && (
          <tr className="pg-row-max">
            <th scope="row">Pior</th>
            {arch.map((t, ti) => {
              const ts = summary.dentes[t];
              return (
                <td key={t} className={`pg-tooth-${state(t)}${ti === 7 ? " pg-mid" : ""}`}>
                  {ts && ts.maxPs !== null ? (
                    <span className="pg-max" title={`PS máx. ${ts.maxPs} mm · NIC máx. ${ts.maxNic ?? "—"} mm${ts.furcaMax ? ` · furca ${ROMAN[ts.furcaMax]}` : ""}`}>
                      {ts.maxPs}/{ts.maxNic ?? "–"}
                    </span>
                  ) : (
                    ""
                  )}
                </td>
              );
            })}
          </tr>
        )}
      </tbody>
    </table>
  );
};

/** Desenho da margem gengival (azul) e do fundo da bolsa (vermelho) em relação à JCE (linha cinza). */
const ChartRow: React.FC<{ arch: string[]; face: Face; upper: boolean; data: PeriogramaData }> = ({ arch, face, upper, data }) => {
  const cellW = 22;
  const toothW = cellW * 3;
  const mm = 3.2;
  const h = 64;
  const cej = upper ? 44 : 20;
  // Superior: a raiz (apical) fica para cima; inferior: para baixo.
  const y = (mmFromCej: number) => (upper ? cej - mmFromCej * mm : cej + mmFromCej * mm);
  const margin: string[][] = [[]];
  const bottom: string[][] = [[]];
  arch.forEach((t, ti) => {
    const order = siteOrder(t, face);
    order.forEach((s, si) => {
      const site = data.teeth[t]?.sites?.[s];
      const x = ti * toothW + si * cellW + cellW / 2;
      if (data.teeth[t]?.ausente || !site || typeof site.ps !== "number" || typeof site.rec !== "number") {
        if (margin[margin.length - 1].length) margin.push([]);
        if (bottom[bottom.length - 1].length) bottom.push([]);
        return;
      }
      const clamp = (v: number) => Math.max(2, Math.min(h - 2, v));
      margin[margin.length - 1].push(`${x},${clamp(y(site.rec))}`);
      bottom[bottom.length - 1].push(`${x},${clamp(y(site.rec + site.ps))}`);
    });
  });
  const width = arch.length * toothW;
  return (
    <tr className="pg-row-chart">
      <th scope="row" aria-hidden="true" />
      <td colSpan={arch.length}>
        <svg className="pg-chart" width={width} height={h} viewBox={`0 0 ${width} ${h}`} role="img" aria-label="Gráfico de margem gengival e profundidade">
          {arch.map((t, ti) => (
            <rect key={t} x={ti * toothW + 1} y={0} width={toothW - 2} height={h} className={data.teeth[t]?.ausente ? "pg-chart-gap" : "pg-chart-tooth"} rx={4} />
          ))}
          <line x1={0} x2={width} y1={cej} y2={cej} className="pg-chart-cej" />
          {[3, 6, 9].map((m) => (
            <line key={m} x1={0} x2={width} y1={y(m)} y2={y(m)} className="pg-chart-grid" />
          ))}
          {margin.filter((p) => p.length).map((p, i) => (
            <polyline key={`m${i}`} points={p.join(" ")} className="pg-chart-margin" />
          ))}
          {bottom.filter((p) => p.length).map((p, i) => (
            <polyline key={`b${i}`} points={p.join(" ")} className="pg-chart-bottom" />
          ))}
        </svg>
      </td>
    </tr>
  );
};

export default PeriogramaPanel;

