import React, { useEffect, useMemo, useRef, useState } from "react";
import {
  Check,
  CheckCircle2,
  ChevronDown,
  ChevronRight,
  CircleDashed,
  Copy,
  Loader2,
  MessageCircle,
  Plus,
  Send,
  Trash2,
  XCircle,
} from "lucide-react";
import { api, formatDateBr } from "../lib/api";
import { reaisToCents } from "../lib/money";
import {
  MAX_INSTALLMENTS,
  buildSchedule,
  formatReais,
  installmentsLabelOf,
  type ItemStatus,
  type PaymentMethod,
  type ScheduleEntry,
} from "../../server/plano-parcelas.mjs";
import "../styles/plano-tratamento.css";

/*
 * Plano de tratamento / orçamento do paciente (aba "Planos" do prontuário).
 * A conta do cronograma usa o mesmo código do servidor (server/plano-parcelas.mjs):
 * o que aparece aqui é exatamente o que vai para o Financeiro ao aprovar.
 */

export interface PlanStage {
  key: string;
  title: string;
}

export interface PlanItemDraft {
  title: string;
  qty: number;
  unitReais: string;
  tooth?: string;
  faces?: string[];
  stage?: string;
}

export interface PlanPrefill {
  title: string;
  stages: PlanStage[];
  items: PlanItemDraft[];
  /** Muda a cada envio do odontograma, para o formulário recarregar. */
  nonce: number;
}

export interface PlanProposal {
  id: string;
  token: string;
  title: string;
  status: string;
  totalCents: number;
  discountCents?: number;
  finalCents?: number;
  depositCents?: number;
  installmentsLabel?: string;
  installmentsCount?: number;
  paymentMethod?: string;
  paymentSchedule?: ScheduleEntry[];
  stages?: PlanStage[];
  items?: Array<{
    name?: string;
    title?: string;
    qty?: number;
    unitCents?: number;
    stage?: string;
    tooth?: string;
    faces?: string[];
    status?: ItemStatus;
    doneAt?: string | null;
  }>;
  treatmentStatus?: string;
  validUntil?: string | null;
  createdAt: string;
  acceptedAt?: string | null;
  publicUrl?: string;
  whatsappShareUrl?: string;
}

const STATUS_LABEL: Record<string, { label: string; tone: string }> = {
  draft: { label: "Rascunho", tone: "neutral" },
  sent: { label: "Enviado", tone: "info" },
  viewed: { label: "Visto pelo paciente", tone: "info" },
  accepted: { label: "Aprovado", tone: "ok" },
  declined: { label: "Recusado", tone: "err" },
  expired: { label: "Expirado", tone: "warn" },
};

const TREATMENT_LABEL: Record<string, string> = {
  not_started: "Tratamento não iniciado",
  in_progress: "Tratamento em andamento",
  completed: "Tratamento concluído",
};

const ITEM_LABEL: Record<ItemStatus, string> = {
  pending: "Pendente",
  in_progress: "Em andamento",
  done: "Concluído",
};

const METHOD_LABEL: Record<PaymentMethod, string> = {
  pix: "Pix",
  cartao_credito: "Cartão de crédito",
  cartao_debito: "Cartão de débito",
  boleto: "Boleto",
  dinheiro: "Dinheiro",
  transferencia: "Transferência",
};

const DEFAULT_STAGES: PlanStage[] = [{ key: "s1", title: "Plano de tratamento" }];
const emptyItem = (stage: string): PlanItemDraft => ({ title: "", qty: 1, unitReais: "", tooth: "", stage });

/** Hoje em São Paulo, AAAA-MM-DD. */
function todaySp(): string {
  return new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo" }).format(new Date());
}

/** Data de um instante ISO no fuso de São Paulo (o ISO vem em UTC). */
function instantBr(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? formatDateBr(iso) : d.toLocaleDateString("pt-BR", { timeZone: "America/Sao_Paulo" });
}

function dateBr(iso: string): string {
  const [y, m, d] = iso.split("-");
  return `${d}/${m}/${y}`;
}

function newStageKey(stages: PlanStage[]): string {
  let n = stages.length + 1;
  while (stages.some((s) => s.key === `s${n}`)) n++;
  return `s${n}`;
}

const ScheduleTable: React.FC<{ schedule: ScheduleEntry[]; finalCents: number }> = ({ schedule, finalCents }) => {
  const soma = schedule.reduce((n, p) => n + p.amountCents, 0);
  return (
    <div className="plano-schedule">
      <table>
        <thead>
          <tr>
            <th>Cobrança</th>
            <th>Vencimento</th>
            <th className="num">Valor</th>
          </tr>
        </thead>
        <tbody>
          {schedule.map((p, i) => (
            <tr key={i}>
              <td>{p.kind === "entrada" ? "Entrada" : p.of && p.of > 1 ? `Parcela ${p.number}/${p.of}` : schedule.length > 1 ? "Saldo" : "Pagamento"}</td>
              <td className="mono">{dateBr(p.dueDate)}</td>
              <td className="num mono">{formatReais(p.amountCents)}</td>
            </tr>
          ))}
        </tbody>
        <tfoot>
          <tr>
            <td colSpan={2}>Soma das cobranças</td>
            <td className={`num mono ${soma === finalCents ? "plano-ok" : "plano-err"}`}>
              {formatReais(soma)} {soma === finalCents ? <Check size={12} aria-label="confere com o valor final" /> : null}
            </td>
          </tr>
        </tfoot>
      </table>
    </div>
  );
};

export const PlanoTratamento: React.FC<{
  patientId: string;
  patientName: string;
  proposals: PlanProposal[];
  prefill?: PlanPrefill | null;
  onReload: () => Promise<void> | void;
  onFeedback: (f: { kind: "ok" | "err"; msg: string }) => void;
}> = ({ patientId, patientName, proposals, prefill, onReload, onFeedback }) => {
  // ---------- Formulário do novo plano ----------
  const [title, setTitle] = useState("");
  const [stages, setStages] = useState<PlanStage[]>(DEFAULT_STAGES);
  const [items, setItems] = useState<PlanItemDraft[]>([emptyItem("s1")]);
  const [discountMode, setDiscountMode] = useState<"reais" | "pct">("reais");
  const [discountInput, setDiscountInput] = useState("");
  const [depositInput, setDepositInput] = useState("");
  const [installments, setInstallments] = useState(1);
  const [firstDueDate, setFirstDueDate] = useState("");
  const [method, setMethod] = useState<PaymentMethod>("pix");
  const [validDays, setValidDays] = useState(15);
  const [summary, setSummary] = useState("");
  const [guarantee, setGuarantee] = useState("");
  const [busy, setBusy] = useState<"" | "draft" | "sent">("");

  useEffect(() => {
    if (!prefill) return;
    setTitle(prefill.title);
    const st = prefill.stages.length ? prefill.stages : DEFAULT_STAGES;
    setStages(st);
    setItems(prefill.items.length ? prefill.items.map((it) => ({ ...it, stage: it.stage || st[0].key })) : [emptyItem(st[0].key)]);
    // Item sem preço: usa o preço da tabela de procedimentos quando o nome é igual ao de um
    // procedimento ativo. Sem acesso à tabela (ex.: perfil só de consultório), fica como veio.
    if (!prefill.items.some((it) => !String(it.unitReais || "").trim())) return;
    const nonce = prefill.nonce;
    const norm = (s: string) => s.trim().toLocaleLowerCase("pt-BR").replace(/\s+/g, " ");
    api.growth
      .listServices()
      .then((res: Record<string, unknown>) => {
        const list = Array.isArray((res as { services?: unknown }).services)
          ? ((res as { services: Array<{ name?: string; priceCents?: number; active?: boolean }> }).services)
          : [];
        const price = new Map<string, number>();
        for (const s of list) {
          if (s.active && s.name && Number(s.priceCents) > 0 && !price.has(norm(s.name))) price.set(norm(s.name), Number(s.priceCents));
        }
        if (price.size === 0) return;
        setItems((cur) => {
          if (prefillNonceRef.current !== nonce) return cur;
          return cur.map((it) => {
            if (String(it.unitReais || "").trim()) return it;
            const cents = price.get(norm(it.title));
            return cents ? { ...it, unitReais: (cents / 100).toFixed(2).replace(".", ",") } : it;
          });
        });
      })
      .catch(() => {});
  }, [prefill?.nonce]);
  const prefillNonceRef = useRef<number | undefined>(undefined);
  prefillNonceRef.current = prefill?.nonce;

  const subtotalCents = useMemo(
    () => items.reduce((n, it) => n + (it.title.trim() ? Math.max(1, Math.round(Number(it.qty) || 1)) * reaisToCents(it.unitReais) : 0), 0),
    [items],
  );
  const discountCents = useMemo(() => {
    if (discountMode === "pct") {
      const pct = Math.min(100, Math.max(0, parseFloat(discountInput.replace(",", ".")) || 0));
      return Math.round((subtotalCents * pct) / 100);
    }
    return Math.min(subtotalCents, reaisToCents(discountInput));
  }, [discountMode, discountInput, subtotalCents]);
  const finalCents = subtotalCents - discountCents;
  const depositCents = Math.min(finalCents, reaisToCents(depositInput));
  const startDate = todaySp();
  const firstDueInvalid = Boolean(firstDueDate) && firstDueDate < startDate;
  const schedule = useMemo(
    () => (finalCents > 0 ? buildSchedule({ finalCents, depositCents, installments, firstDueDate: firstDueDate || null, startDate }) : []),
    [finalCents, depositCents, installments, firstDueDate, startDate],
  );

  const resetForm = () => {
    setTitle("");
    setStages(DEFAULT_STAGES);
    setItems([emptyItem("s1")]);
    setDiscountInput("");
    setDepositInput("");
    setInstallments(1);
    setFirstDueDate("");
    setMethod("pix");
    setSummary("");
    setGuarantee("");
  };

  const updateItem = (idx: number, patch: Partial<PlanItemDraft>) => {
    setItems((list) => list.map((it, i) => (i === idx ? { ...it, ...patch } : it)));
  };

  const removeStage = (key: string) => {
    if (stages.length <= 1) return;
    const rest = stages.filter((s) => s.key !== key);
    setStages(rest);
    setItems((list) => list.map((it) => (it.stage === key ? { ...it, stage: rest[0].key } : it)));
  };

  const submit = async (status: "draft" | "sent") => {
    const valid = items.filter((it) => it.title.trim());
    if (title.trim().length < 3) return onFeedback({ kind: "err", msg: "Dê um título ao plano (ex.: Plano odontológico completo)." });
    if (!valid.length) return onFeedback({ kind: "err", msg: "Coloque ao menos um procedimento no plano." });
    if (valid.some((it) => reaisToCents(it.unitReais) <= 0)) return onFeedback({ kind: "err", msg: "Todo procedimento precisa de valor. Confira os itens sem preço." });
    if (finalCents <= 0) return onFeedback({ kind: "err", msg: "O valor final precisa ser maior que R$ 0,00." });
    if (firstDueInvalid) return onFeedback({ kind: "err", msg: "A 1ª parcela não pode vencer antes de hoje." });
    setBusy(status);
    try {
      const usedStages = stages.filter((s) => valid.some((it) => it.stage === s.key));
      await api.admin.createProposal(patientId, {
        title: title.trim(),
        summary: summary.trim(),
        guaranteeText: guarantee.trim(),
        status,
        stages: usedStages.length ? usedStages : stages,
        items: valid.map((it) => ({
          name: it.title.trim(),
          qty: Math.max(1, Math.round(Number(it.qty) || 1)),
          unitCents: reaisToCents(it.unitReais),
          tooth: (it.tooth || "").trim(),
          faces: it.faces || [],
          stage: it.stage,
        })),
        discountCents,
        depositCents,
        installments,
        firstDueDate: firstDueDate || undefined,
        paymentMethod: method,
        validDays,
      });
      resetForm();
      onFeedback({ kind: "ok", msg: status === "draft" ? "Rascunho do plano salvo." : "Plano criado. Copie o link ou envie pelo WhatsApp para o paciente aprovar." });
      await onReload();
    } catch (err) {
      onFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não foi possível criar o plano." });
    } finally {
      setBusy("");
    }
  };

  // ---------- Lista de planos ----------
  const [openId, setOpenId] = useState<string | null>(null);
  const [copied, setCopied] = useState<string | null>(null);
  const [confirming, setConfirming] = useState<{ id: string; action: "accepted" | "declined" } | null>(null);
  const [rowBusy, setRowBusy] = useState<string | null>(null);

  const copyLink = (p: PlanProposal) => {
    const url = p.publicUrl?.startsWith("http") ? p.publicUrl : `${window.location.origin}/p/${p.token}`;
    navigator.clipboard?.writeText(url).catch(() => {});
    setCopied(p.token);
    window.setTimeout(() => setCopied(null), 2000);
  };

  const setStatus = async (p: PlanProposal, status: string) => {
    setRowBusy(p.id);
    try {
      await api.admin.updateProposal(p.id, { status });
      setConfirming(null);
      const msg: Record<string, string> = {
        sent: "Plano marcado como enviado.",
        accepted: "Plano aprovado. Entrada e parcelas foram lançadas no Financeiro.",
        declined: p.status === "accepted" ? "Plano cancelado. Cobranças ainda não pagas foram canceladas no Financeiro." : "Plano marcado como recusado.",
      };
      onFeedback({ kind: "ok", msg: msg[status] || "Plano atualizado." });
      await onReload();
    } catch (err) {
      onFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não foi possível atualizar o plano." });
    } finally {
      setRowBusy(null);
    }
  };

  const setItemStatus = async (p: PlanProposal, index: number, status: ItemStatus) => {
    setRowBusy(`${p.id}:${index}`);
    try {
      await api.admin.setProposalItemStatus(p.id, index, status);
      await onReload();
    } catch (err) {
      onFeedback({ kind: "err", msg: err instanceof Error ? err.message : "Não foi possível marcar o procedimento." });
    } finally {
      setRowBusy(null);
    }
  };

  return (
    <div className="p360-section plano">
      <form
        className="p360-section plano-form"
        onSubmit={(e) => {
          e.preventDefault();
          void submit("sent");
        }}
      >
        <div className="p360-section-head">
          <h3 className="p360-section-title">Novo plano de tratamento / orçamento</h3>
        </div>

        <div className="p360-form-grid">
          <div className="p360-span-2">
            <label className="field-label" htmlFor="plano-titulo">Título do plano</label>
            <input
              id="plano-titulo"
              className="input"
              placeholder="Ex.: Plano odontológico completo"
              value={title}
              onChange={(e) => setTitle(e.target.value)}
            />
          </div>
        </div>

        <div className="plano-stages">
          <span className="field-label">Etapas</span>
          <div className="plano-stage-chips">
            {stages.map((s, i) => (
              <span key={s.key} className="plano-stage-chip">
                <span className="plano-stage-num">{i + 1}</span>
                <input
                  className="input plano-stage-input"
                  value={s.title}
                  aria-label={`Nome da etapa ${i + 1}`}
                  onChange={(e) => setStages((list) => list.map((x) => (x.key === s.key ? { ...x, title: e.target.value } : x)))}
                />
                {stages.length > 1 && (
                  <button type="button" className="pulso-icon-btn" aria-label={`Remover etapa ${i + 1}`} onClick={() => removeStage(s.key)}>
                    <Trash2 size={13} />
                  </button>
                )}
              </span>
            ))}
            {stages.length < 12 && (
              <button
                type="button"
                className="btn btn-secondary btn-sm"
                onClick={() => setStages((list) => [...list, { key: newStageKey(list), title: `Etapa ${list.length + 1}` }])}
              >
                <Plus size={13} /> Etapa
              </button>
            )}
          </div>
        </div>

        <div className="plano-items">
          <div className="plano-item-row plano-item-head" aria-hidden="true">
            <span>Etapa</span>
            <span>Dente</span>
            <span>Procedimento</span>
            <span>Qtd</span>
            <span>Valor unit.</span>
            <span className="num">Subtotal</span>
            <span />
          </div>
          {items.map((it, idx) => {
            const sub = it.title.trim() ? Math.max(1, Math.round(Number(it.qty) || 1)) * reaisToCents(it.unitReais) : 0;
            return (
              <div key={idx} className="plano-item-row">
                <select
                  className="input"
                  aria-label="Etapa"
                  value={it.stage || stages[0].key}
                  onChange={(e) => updateItem(idx, { stage: e.target.value })}
                >
                  {stages.map((s, i) => (
                    <option key={s.key} value={s.key}>
                      {i + 1}. {s.title}
                    </option>
                  ))}
                </select>
                <input
                  className="input mono"
                  aria-label="Dente"
                  placeholder="—"
                  inputMode="numeric"
                  maxLength={2}
                  value={it.tooth || ""}
                  onChange={(e) => updateItem(idx, { tooth: e.target.value.replace(/\D/g, "") })}
                />
                <input
                  className="input"
                  aria-label="Procedimento"
                  placeholder="Ex.: Restauração em resina"
                  value={it.title}
                  onChange={(e) => updateItem(idx, { title: e.target.value })}
                />
                <input
                  type="number"
                  min={1}
                  className="input mono"
                  aria-label="Quantidade"
                  value={it.qty}
                  onChange={(e) => updateItem(idx, { qty: Number(e.target.value) || 1 })}
                />
                <input
                  className="input mono"
                  aria-label="Valor unitário em reais"
                  placeholder="0,00"
                  inputMode="decimal"
                  value={it.unitReais}
                  onChange={(e) => updateItem(idx, { unitReais: e.target.value })}
                />
                <span className="num mono plano-sub">{formatReais(sub)}</span>
                <button
                  type="button"
                  className="pulso-icon-btn"
                  aria-label="Remover procedimento"
                  disabled={items.length <= 1}
                  onClick={() => setItems((list) => list.filter((_, i) => i !== idx))}
                >
                  <Trash2 size={14} />
                </button>
              </div>
            );
          })}
          <button
            type="button"
            className="btn btn-secondary btn-sm"
            style={{ alignSelf: "flex-start" }}
            onClick={() => setItems((list) => [...list, emptyItem(list[list.length - 1]?.stage || stages[0].key)])}
          >
            <Plus size={13} /> Procedimento
          </button>
        </div>

        <div className="plano-money">
          <div className="plano-money-fields">
            <div>
              <label className="field-label" htmlFor="plano-desc">Desconto</label>
              <div className="plano-inline">
                <input
                  id="plano-desc"
                  className="input mono"
                  placeholder={discountMode === "pct" ? "0" : "0,00"}
                  inputMode="decimal"
                  value={discountInput}
                  onChange={(e) => setDiscountInput(e.target.value)}
                />
                <div className="plano-toggle" role="group" aria-label="Tipo de desconto">
                  <button type="button" className={discountMode === "reais" ? "on" : ""} onClick={() => setDiscountMode("reais")}>R$</button>
                  <button type="button" className={discountMode === "pct" ? "on" : ""} onClick={() => setDiscountMode("pct")}>%</button>
                </div>
              </div>
            </div>
            <div>
              <label className="field-label" htmlFor="plano-entrada">Entrada (R$)</label>
              <input
                id="plano-entrada"
                className="input mono"
                placeholder="0,00"
                inputMode="decimal"
                value={depositInput}
                onChange={(e) => setDepositInput(e.target.value)}
              />
            </div>
            <div>
              <label className="field-label" htmlFor="plano-parcelas">Parcelas do restante</label>
              <select id="plano-parcelas" className="input" value={installments} onChange={(e) => setInstallments(Number(e.target.value))}>
                {Array.from({ length: MAX_INSTALLMENTS }, (_, i) => i + 1).map((n) => (
                  <option key={n} value={n}>
                    {n === 1 ? "À vista" : `${n}x`}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="plano-venc">1ª parcela vence em</label>
              <input
                id="plano-venc"
                type="date"
                className="input mono"
                min={startDate}
                value={firstDueDate}
                onChange={(e) => setFirstDueDate(e.target.value)}
              />
              <span className="p360-hint">{firstDueDate ? "" : depositCents > 0 ? "Sem data: 1 mês após a aprovação" : "Sem data: no dia da aprovação"}</span>
            </div>
            <div>
              <label className="field-label" htmlFor="plano-forma">Forma das parcelas</label>
              <select id="plano-forma" className="input" value={method} onChange={(e) => setMethod(e.target.value as PaymentMethod)}>
                {(Object.keys(METHOD_LABEL) as PaymentMethod[]).map((m) => (
                  <option key={m} value={m}>
                    {METHOD_LABEL[m]}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="plano-validade">Validade do orçamento</label>
              <select id="plano-validade" className="input" value={validDays} onChange={(e) => setValidDays(Number(e.target.value))}>
                {[7, 15, 30, 60, 90].map((d) => (
                  <option key={d} value={d}>
                    {d} dias
                  </option>
                ))}
              </select>
            </div>
            <div className="plano-span-all">
              <label className="field-label" htmlFor="plano-obs">Observações para o paciente (opcional)</label>
              <textarea
                id="plano-obs"
                className="input"
                rows={2}
                maxLength={1000}
                placeholder="Ex.: Valores válidos para pagamento nas condições abaixo."
                value={summary}
                onChange={(e) => setSummary(e.target.value)}
              />
            </div>
            <div className="plano-span-all">
              <label className="field-label" htmlFor="plano-garantia">Garantia ou retorno incluso (opcional)</label>
              <input
                id="plano-garantia"
                className="input"
                maxLength={400}
                placeholder="Deixe em branco se a clínica não oferece garantia neste plano"
                value={guarantee}
                onChange={(e) => setGuarantee(e.target.value)}
              />
            </div>
          </div>

          <aside className="plano-resumo" aria-live="polite">
            <div className="plano-resumo-line">
              <span>Subtotal</span>
              <span className="mono">{formatReais(subtotalCents)}</span>
            </div>
            <div className="plano-resumo-line">
              <span>Desconto</span>
              <span className="mono">− {formatReais(discountCents)}</span>
            </div>
            <div className="plano-resumo-line plano-resumo-total">
              <span>Valor final</span>
              <span className="mono">{formatReais(finalCents)}</span>
            </div>
            {finalCents > 0 && (
              <div className="plano-resumo-label">{installmentsLabelOf({ finalCents, depositCents, installments })}</div>
            )}
            {schedule.length > 0 && <ScheduleTable schedule={schedule} finalCents={finalCents} />}
            {firstDueInvalid && <div className="plano-err">A 1ª parcela não pode vencer antes de hoje.</div>}
            <div className="plano-resumo-actions">
              <button type="button" className="btn btn-secondary btn-sm" disabled={!!busy} onClick={() => void submit("draft")}>
                {busy === "draft" ? <Loader2 size={13} className="spin" /> : null} Salvar rascunho
              </button>
              <button type="submit" className="btn btn-primary btn-sm" disabled={!!busy}>
                {busy === "sent" ? <Loader2 size={13} className="spin" /> : <Send size={13} />} Gerar orçamento
              </button>
            </div>
          </aside>
        </div>
      </form>

      <h3 className="p360-section-title" style={{ marginTop: 20 }}>
        Planos de {patientName.split(/\s+/)[0] || "paciente"} ({proposals.length})
      </h3>
      <div className="p360-list">
        {proposals.length === 0 ? (
          <div style={{ color: "var(--tinta-2)", padding: 12 }}>Nenhum plano ou orçamento para este paciente.</div>
        ) : (
          proposals.map((p) => {
            const st = STATUS_LABEL[p.status] || { label: p.status, tone: "neutral" };
            const list = p.items || [];
            const done = list.filter((i) => i.status === "done").length;
            const open = openId === p.id;
            const pStages = p.stages?.length ? p.stages : DEFAULT_STAGES;
            const final = p.finalCents ?? p.totalCents;
            const isConfirming = confirming?.id === p.id;
            return (
              <div key={p.id} className="p360-list-row plano-card">
                <div className="p360-row-top">
                  <button type="button" className="plano-card-toggle" aria-expanded={open} onClick={() => setOpenId(open ? null : p.id)}>
                    {open ? <ChevronDown size={14} /> : <ChevronRight size={14} />}
                    <span>
                      <strong>{p.title}</strong>
                      <span className="plano-card-sub">
                        {instantBr(p.createdAt)} · <span className="mono">{formatReais(final)}</span>
                        {p.installmentsLabel ? ` · ${p.installmentsLabel}` : ""}
                      </span>
                    </span>
                  </button>
                  <div className="p360-inline-actions">
                    <span className={`badge badge-${st.tone}`}>{st.label}</span>
                    {p.status === "accepted" && p.treatmentStatus && (
                      <span className={`badge badge-${p.treatmentStatus === "completed" ? "ok" : p.treatmentStatus === "in_progress" ? "warn" : "neutral"}`}>
                        {TREATMENT_LABEL[p.treatmentStatus] || p.treatmentStatus} · {done}/{list.length}
                      </span>
                    )}
                  </div>
                </div>

                {p.status === "accepted" && list.length > 0 && (
                  <div className="plano-progress" aria-label={`${done} de ${list.length} procedimentos concluídos`}>
                    <span style={{ width: `${(done / list.length) * 100}%` }} />
                  </div>
                )}

                <div className="p360-inline-actions plano-card-actions">
                  {p.status !== "declined" && p.status !== "draft" && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => copyLink(p)}>
                      {copied === p.token ? <Check size={13} /> : <Copy size={13} />}
                      {copied === p.token ? "Copiado" : "Copiar link"}
                    </button>
                  )}
                  {p.whatsappShareUrl && p.status !== "declined" && p.status !== "accepted" && p.status !== "draft" && (
                    <a className="btn btn-secondary btn-sm" href={p.whatsappShareUrl} target="_blank" rel="noreferrer">
                      <MessageCircle size={13} /> WhatsApp
                    </a>
                  )}
                  {p.status === "draft" && (
                    <button type="button" className="btn btn-secondary btn-sm" disabled={rowBusy === p.id} onClick={() => void setStatus(p, "sent")}>
                      <Send size={13} /> Liberar para o paciente
                    </button>
                  )}
                  {["draft", "sent", "viewed", "expired"].includes(p.status) && !isConfirming && (
                    <>
                      <button type="button" className="btn btn-primary btn-sm" onClick={() => setConfirming({ id: p.id, action: "accepted" })}>
                        <CheckCircle2 size={13} /> Aprovar na clínica
                      </button>
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirming({ id: p.id, action: "declined" })}>
                        <XCircle size={13} /> Recusado
                      </button>
                    </>
                  )}
                  {p.status === "accepted" && !isConfirming && (
                    <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirming({ id: p.id, action: "declined" })}>
                      <XCircle size={13} /> Cancelar plano
                    </button>
                  )}
                </div>

                {isConfirming && confirming && (
                  <div className="plano-confirm" role="alert">
                    <span>
                      {confirming.action === "accepted"
                        ? `Aprovar este plano? Serão lançadas ${p.paymentSchedule?.length || 1} cobrança(s) no Financeiro, somando ${formatReais(final)}. Depois disso os valores ficam travados.`
                        : p.status === "accepted"
                          ? "Cancelar este plano? As cobranças ainda não pagas serão canceladas. O que já foi pago continua no Financeiro."
                          : "Marcar este orçamento como recusado pelo paciente?"}
                    </span>
                    <div className="p360-inline-actions">
                      <button type="button" className="btn btn-secondary btn-sm" onClick={() => setConfirming(null)}>
                        Voltar
                      </button>
                      <button
                        type="button"
                        className={`btn btn-sm ${confirming.action === "accepted" ? "btn-primary" : "btn-danger"}`}
                        disabled={rowBusy === p.id}
                        onClick={() => void setStatus(p, confirming.action)}
                      >
                        {rowBusy === p.id ? <Loader2 size={13} className="spin" /> : null}
                        {confirming.action === "accepted" ? "Sim, aprovar" : p.status === "accepted" ? "Sim, cancelar plano" : "Sim, recusado"}
                      </button>
                    </div>
                  </div>
                )}

                {open && (
                  <div className="plano-detail">
                    {pStages.map((s, si) => {
                      const inStage = list.map((it, index) => ({ it, index })).filter(({ it }) => (it.stage || pStages[0].key) === s.key);
                      if (!inStage.length) return null;
                      const stageSum = inStage.reduce((n, { it }) => n + (it.qty || 1) * (it.unitCents || 0), 0);
                      return (
                        <div key={s.key} className="plano-detail-stage">
                          <div className="plano-detail-stage-head">
                            <span>
                              <span className="plano-stage-num">{si + 1}</span> {s.title}
                            </span>
                            <span className="mono">{formatReais(stageSum)}</span>
                          </div>
                          {inStage.map(({ it, index }) => {
                            const status: ItemStatus = it.status || "pending";
                            return (
                              <div key={index} className={`plano-detail-item plano-item-${status}`}>
                                <span className="plano-detail-icon" aria-hidden="true">
                                  {status === "done" ? <CheckCircle2 size={14} /> : status === "in_progress" ? <Loader2 size={14} /> : <CircleDashed size={14} />}
                                </span>
                                <span className="plano-detail-name">
                                  {it.tooth ? <span className="plano-tooth mono">{it.tooth}</span> : null}
                                  {it.name || it.title}
                                  {it.faces?.length ? <span className="plano-faces"> · faces {it.faces.join("")}</span> : null}
                                  {(it.qty || 1) > 1 ? <span className="plano-faces"> · {it.qty}x</span> : null}
                                </span>
                                <span className="mono">{formatReais((it.qty || 1) * (it.unitCents || 0))}</span>
                                {p.status === "accepted" ? (
                                  <div className="plano-toggle plano-toggle-sm" role="group" aria-label="Andamento do procedimento">
                                    {(Object.keys(ITEM_LABEL) as ItemStatus[]).map((k) => (
                                      <button
                                        key={k}
                                        type="button"
                                        className={status === k ? "on" : ""}
                                        disabled={rowBusy === `${p.id}:${index}`}
                                        onClick={() => status !== k && void setItemStatus(p, index, k)}
                                      >
                                        {ITEM_LABEL[k]}
                                      </button>
                                    ))}
                                  </div>
                                ) : (
                                  <span />
                                )}
                              </div>
                            );
                          })}
                        </div>
                      );
                    })}
                    <div className="plano-detail-totals">
                      <span>Subtotal {formatReais(p.totalCents)}</span>
                      {(p.discountCents || 0) > 0 && <span>Desconto − {formatReais(p.discountCents || 0)}</span>}
                      <strong>Valor final {formatReais(final)}</strong>
                      {p.paymentMethod && <span>Parcelas no {METHOD_LABEL[p.paymentMethod as PaymentMethod] || p.paymentMethod}</span>}
                      {p.validUntil && p.status !== "accepted" && <span>Válido até {dateBr(p.validUntil)}</span>}
                    </div>
                    {p.paymentSchedule && p.paymentSchedule.length > 0 && (
                      <>
                        <span className="field-label">{p.status === "accepted" ? "Cronograma aprovado" : "Como fica o pagamento se aprovado hoje"}</span>
                        <ScheduleTable schedule={p.paymentSchedule} finalCents={final} />
                      </>
                    )}
                  </div>
                )}
              </div>
            );
          })
        )}
      </div>
    </div>
  );
};
