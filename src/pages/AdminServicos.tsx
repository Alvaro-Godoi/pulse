import React, { useCallback, useEffect, useMemo, useState } from "react";
import { AlertCircle, Archive, BookOpen, Clock, Download, Globe, Landmark, Loader2, Pencil, Percent, Plus, Save, Search, Trash2, X } from "lucide-react";
import { api, ApiError, formatCurrency, type AdminContextResponse } from "../lib/api";
import { detectSpecialtyKey } from "../lib/especialidades";
import { odontoApi, UNIDADES_ODONTO } from "../lib/odonto-tabela";
import { formatPrecoBr, parsePrecoBr } from "../lib/preco-br.mjs";
import { CatalogoOdontoModal, ReajusteModal } from "../components/OdontoTabela";
import "../styles/equipes.css";
import "../styles/whatsapp.css";
import "../styles/servicos.css";
import { SigtapPicker, formatSigtap } from "../components/SigtapPicker";

export { formatSigtap };

/** Serviço como o servidor devolve (/api/admin/studio/services). */
interface Servico {
  id: string;
  name: string;
  category: string;
  description: string;
  durationMin: number;
  priceCents: number;
  depositCents: number;
  returnCycleDays: number;
  featured: boolean;
  active: boolean;
  sigtapCode: string;
  sigtapName: string;
  tussCode: string;
  billingUnit: string;
  odontoGroup: string;
  catalogKey: string;
}

interface Form {
  id?: string;
  name: string;
  category: string;
  description: string;
  durationMin: string;
  price: string;
  deposit: string;
  returnCycleDays: string;
  featured: boolean;
  active: boolean;
  sigtapCode: string;
  sigtapName: string;
  tussCode: string;
  billingUnit: string;
  odontoGroup: string;
}

/** Grupos da tabela odontológica (mesma ordem do servidor). */
const ODONTO_GRUPOS = [
  "Consultas e diagnóstico",
  "Radiologia",
  "Prevenção",
  "Dentística",
  "Endodontia",
  "Periodontia",
  "Cirurgia",
  "Prótese",
  "Implantodontia",
  "Ortodontia",
  "Odontopediatria",
  "Estética",
];

const CATEGORIES = ["Consulta", "Retorno", "Exame", "Procedimento", "Terapia", "Vacina", "Outro"];

const reais = (cents: number) => formatPrecoBr(cents);


const empty = (): Form => ({
  name: "",
  category: "Consulta",
  description: "",
  durationMin: "30",
  price: "",
  deposit: "0",
  returnCycleDays: "180",
  featured: true,
  active: true,
  sigtapCode: "",
  sigtapName: "",
  tussCode: "",
  billingUnit: "procedimento",
  odontoGroup: "",
});

const fromService = (s: Servico): Form => ({
  id: s.id,
  name: s.name,
  category: s.category || "Consulta",
  description: s.description || "",
  durationMin: String(s.durationMin),
  price: reais(s.priceCents),
  deposit: reais(s.depositCents),
  returnCycleDays: String(s.returnCycleDays),
  featured: s.featured,
  active: s.active,
  sigtapCode: s.sigtapCode || "",
  sigtapName: s.sigtapName || "",
  tussCode: s.tussCode || "",
  billingUnit: s.billingUnit || "procedimento",
  odontoGroup: s.odontoGroup || "",
});

/** Busca de procedimento na tabela SUS (SIGTAP). */
const ServicoModal: React.FC<{
  initial: Form;
  odonto: boolean;
  onClose: () => void;
  onSaved: (msg: string) => void;
}> = ({ initial, odonto, onClose, onSaved }) => {
  const [f, setF] = useState<Form>(initial);
  const [busy, setBusy] = useState(false);
  const [err, setErr] = useState("");
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setF((x) => ({ ...x, [k]: v }));

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);

  async function submit(e: React.FormEvent) {
    e.preventDefault();
    if (!f.name.trim()) return setErr(odonto ? "Dê um nome ao procedimento." : "Dê um nome ao serviço.");
    const priceCents = f.price.trim() === "" ? 0 : parsePrecoBr(f.price);
    const depositCents = f.deposit.trim() === "" ? 0 : parsePrecoBr(f.deposit);
    if (priceCents === null) return setErr("Preço inválido. Use o formato 1.250,00.");
    if (depositCents === null) return setErr("Sinal inválido. Use o formato 50,00.");
    if (depositCents > priceCents) return setErr("O sinal não pode ser maior que o preço.");
    const tuss = f.tussCode.replace(/\D/g, "");
    if (tuss && tuss.length !== 8) return setErr("O código TUSS tem 8 dígitos.");
    const body = {
      name: f.name.trim(),
      category: f.category,
      description: f.description,
      durationMin: Number(f.durationMin) || 30,
      priceCents,
      depositCents,
      returnCycleDays: Number(f.returnCycleDays) || 180,
      featured: f.featured,
      active: f.active,
      sigtapCode: f.sigtapCode,
      sigtapName: f.sigtapName,
      tussCode: tuss,
      billingUnit: f.billingUnit,
      odontoGroup: f.odontoGroup,
    };
    setBusy(true);
    try {
      if (f.id) await api.growth.updateService(f.id, body);
      else await api.growth.createService(body);
      onSaved(f.id ? "Serviço salvo." : "Serviço criado. Já dá para marcar na agenda.");
    } catch (e2) {
      setErr(e2 instanceof ApiError ? e2.message : "Não foi possível salvar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="at-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="at-modal is-wide" role="dialog" aria-modal="true" aria-label={f.id ? (odonto ? "Editar procedimento" : "Editar serviço") : odonto ? "Novo procedimento" : "Novo serviço"}>
        <header className="at-modal-head">
          <div>
            <h2>{f.id ? (odonto ? "Editar procedimento" : "Editar serviço") : odonto ? "Novo procedimento" : "Novo serviço"}</h2>
            <p>O que a clínica faz, quanto custa e quanto tempo ocupa na agenda.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </header>
        <form className="at-modal-body" onSubmit={submit}>
          <label className="field-label" htmlFor="sv-name">Nome</label>
          <input id="sv-name" className="input" value={f.name} onChange={(e) => set("name", e.target.value)} maxLength={120} autoFocus />

          <div className="at-two">
            <div>
              <label className="field-label" htmlFor="sv-cat">Tipo</label>
              <select id="sv-cat" className="select" value={f.category} onChange={(e) => set("category", e.target.value)}>
                {[...new Set([...CATEGORIES, f.category])].map((c) => (
                  <option key={c}>{c}</option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="sv-dur">Duração (min)</label>
              <input id="sv-dur" className="input mono" inputMode="numeric" value={f.durationMin} onChange={(e) => set("durationMin", e.target.value.replace(/\D/g, ""))} />
            </div>
          </div>

          {odonto && (
            <div className="at-two">
              <div>
                <label className="field-label" htmlFor="sv-grp">Especialidade</label>
                <select id="sv-grp" className="select" value={f.odontoGroup} onChange={(e) => set("odontoGroup", e.target.value)}>
                  <option value="">Sem grupo</option>
                  {ODONTO_GRUPOS.map((g) => (
                    <option key={g}>{g}</option>
                  ))}
                </select>
              </div>
              <div>
                <label className="field-label" htmlFor="sv-unit">Cobrança</label>
                <select id="sv-unit" className="select" value={f.billingUnit} onChange={(e) => set("billingUnit", e.target.value)}>
                  {Object.entries(UNIDADES_ODONTO).map(([v, l]) => (
                    <option key={v} value={v}>
                      {l}
                    </option>
                  ))}
                </select>
              </div>
            </div>
          )}

          <div className="at-two">
            <div>
              <label className="field-label" htmlFor="sv-price">Preço particular (R$)</label>
              <input id="sv-price" className="input mono" inputMode="decimal" placeholder="0,00" value={f.price} onChange={(e) => set("price", e.target.value)} />
            </div>
            <div>
              <label className="field-label" htmlFor="sv-dep">Sinal no agendamento (R$)</label>
              <input id="sv-dep" className="input mono" inputMode="decimal" placeholder="0,00" value={f.deposit} onChange={(e) => set("deposit", e.target.value)} />
            </div>
          </div>

          <label className="field-label" htmlFor="sv-ret">Chamar de volta para retorno depois de (dias)</label>
          <input id="sv-ret" className="input mono" inputMode="numeric" value={f.returnCycleDays} onChange={(e) => set("returnCycleDays", e.target.value.replace(/\D/g, ""))} />

          {odonto && (
            <>
              <label className="field-label" htmlFor="sv-tuss">Código TUSS (convênios)</label>
              <input
                id="sv-tuss"
                className="input mono"
                inputMode="numeric"
                placeholder="8 dígitos, opcional"
                maxLength={8}
                value={f.tussCode}
                onChange={(e) => set("tussCode", e.target.value.replace(/\D/g, "").slice(0, 8))}
              />
              <span className="field-hint">Opcional. É o código que convênios odontológicos pedem na guia. Confira na tabela TUSS vigente da ANS ou do seu convênio.</span>
            </>
          )}

          {odonto ? (
            <details className="sv-sus-opt" open={Boolean(f.sigtapCode)}>
              <summary>Atende pelo SUS? Ligar ao código SIGTAP (opcional)</summary>
              <SigtapPicker code={f.sigtapCode} name={f.sigtapName} onPick={(code, name) => setF((x) => ({ ...x, sigtapCode: code, sigtapName: name }))} />
              <span className="field-hint">Só para quem fatura SUS ou prefeitura. Para particular e convênio, o preço da clínica e o TUSS bastam.</span>
            </details>
          ) : (
            <>
              <span className="field-label">Procedimento na tabela SUS (SIGTAP)</span>
              <SigtapPicker code={f.sigtapCode} name={f.sigtapName} onPick={(code, name) => setF((x) => ({ ...x, sigtapCode: code, sigtapName: name }))} />
              <span className="field-hint">
                Opcional. Liga o serviço ao código oficial: o prontuário já sugere esse procedimento e o Radar SUS usa para convênio e prefeitura.
              </span>
            </>
          )}

          <label className="field-label" htmlFor="sv-desc">Descrição no site</label>
          <textarea id="sv-desc" className="input" rows={2} maxLength={400} value={f.description} onChange={(e) => set("description", e.target.value)} />

          <div className="sv-checks">
            <label className="wa-check">
              <input type="checkbox" checked={f.featured} onChange={(e) => set("featured", e.target.checked)} /> Mostrar no site da clínica
            </label>
            <label className="wa-check">
              <input type="checkbox" checked={f.active} onChange={(e) => set("active", e.target.checked)} /> Ativo (aparece na agenda)
            </label>
          </div>

          {err && (
            <p className="sv-err" role="alert">
              <AlertCircle size={14} /> {err}
            </p>
          )}

          <footer className="at-modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="submit" className="btn btn-primary" disabled={busy}>
              <Save size={16} /> {f.id ? "Salvar" : "Criar serviço"}
            </button>
          </footer>
        </form>
      </div>
    </div>
  );
};

/** Serviços e procedimentos da clínica: um lugar só. A agenda, o site e o prontuário leem daqui. */
export const AdminServicos: React.FC<{ context: AdminContextResponse }> = ({ context }) => {
  const [list, setList] = useState<Servico[] | null>(null);
  const [editing, setEditing] = useState<Form | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string } | null>(null);
  const [showInactive, setShowInactive] = useState(false);
  const [catalogo, setCatalogo] = useState(false);
  const [reajuste, setReajuste] = useState(false);
  const [q, setQ] = useState("");
  const odonto = detectSpecialtyKey(null, null, context.clinic?.specialty) === "odontologia";

  const flash = useCallback((tone: "ok" | "err", text: string) => {
    setNotice({ tone, text });
    window.setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 4000);
  }, []);

  const load = useCallback(async () => {
    try {
      const res = (await api.growth.listServices()) as unknown as { services: Servico[] };
      setList(res.services);
    } catch (e) {
      flash("err", e instanceof ApiError ? e.message : "Não foi possível carregar os serviços.");
      setList([]);
    }
  }, [flash]);

  useEffect(() => {
    void load();
  }, [load, context.clinic?.id]);

  const busca = q
    .trim()
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();
  const match = useCallback(
    (s: Servico) =>
      !busca ||
      `${s.name} ${s.tussCode || ""} ${s.odontoGroup || ""} ${s.category}`
        .normalize("NFD")
        .replace(/[̀-ͯ]/g, "")
        .toLowerCase()
        .includes(busca),
    [busca],
  );
  const active = useMemo(() => (list || []).filter((s) => s.active), [list]);
  const inactive = useMemo(() => (list || []).filter((s) => !s.active), [list]);
  const shown = useMemo(() => active.filter(match), [active, match]);
  const semSus = active.filter((s) => !s.sigtapCode).length;
  const semPreco = active.filter((s) => s.priceCents <= 0).length;

  /** Odonto: lista agrupada por especialidade, na ordem da tabela; o que não tem grupo vai por último. */
  const grupos = useMemo(() => {
    if (!odonto) return [];
    const by = new Map<string, Servico[]>();
    for (const s of shown) {
      const g = s.odontoGroup || "Outros serviços";
      by.set(g, [...(by.get(g) || []), s]);
    }
    const order = [...ODONTO_GRUPOS, "Outros serviços"];
    return [...by.entries()].sort((x, y) => order.indexOf(x[0]) - order.indexOf(y[0]));
  }, [odonto, shown]);
  const gruposAtivos = useMemo(() => ODONTO_GRUPOS.filter((g) => active.some((s) => s.odontoGroup === g)), [active]);

  async function remove(s: Servico) {
    if (!window.confirm(`Apagar "${s.name}"? Se já tiver consulta na agenda, ele só é desativado.`)) return;
    try {
      const res = (await api.growth.deleteService(s.id)) as { archived?: boolean };
      flash("ok", res.archived ? "Já tinha consulta com esse serviço: ele foi desativado e o histórico fica." : "Serviço apagado.");
      void load();
    } catch (e) {
      flash("err", e instanceof ApiError ? e.message : "Não foi possível apagar.");
    }
  }

  async function reactivate(s: Servico) {
    try {
      await api.growth.updateService(s.id, { active: true });
      flash("ok", "Serviço ativo de novo.");
      void load();
    } catch (e) {
      flash("err", e instanceof ApiError ? e.message : "Não deu certo.");
    }
  }

  async function planilha() {
    try {
      await odontoApi.baixarPlanilha(`tabela-de-precos-${context.clinic?.slug || "clinica"}.csv`);
    } catch (e) {
      flash("err", e instanceof ApiError ? e.message : "Não foi possível baixar a planilha.");
    }
  }

  const row = (s: Servico) => (
    <li key={s.id} className={`sv-row ${s.active ? "" : "is-off"}`}>
      <div className="sv-main">
        <strong>{s.name}</strong>
        <span className="sv-meta">
          {!odonto && <span className="sv-cat">{s.category}</span>}
          <span>
            <Clock size={12} aria-hidden="true" /> {s.durationMin} min
          </span>
          {s.featured && s.active && (
            <span title="Aparece no site da clínica">
              <Globe size={12} aria-hidden="true" /> no site
            </span>
          )}
        </span>
      </div>
      <div className="sv-sus">
        {odonto ? (
          s.tussCode ? (
            <span className="sv-sus-chip" title="Código TUSS (convênios)">
              <span className="mono">TUSS {s.tussCode}</span>
            </span>
          ) : s.sigtapCode ? (
            <span className="sv-sus-chip" title={s.sigtapName}>
              <Landmark size={12} aria-hidden="true" /> <span className="mono">{formatSigtap(s.sigtapCode)}</span>
            </span>
          ) : (
            <span className="sv-sus-none">sem TUSS</span>
          )
        ) : s.sigtapCode ? (
          <span className="sv-sus-chip" title={s.sigtapName}>
            <Landmark size={12} aria-hidden="true" /> <span className="mono">{formatSigtap(s.sigtapCode)}</span>
          </span>
        ) : (
          <span className="sv-sus-none">sem código SUS</span>
        )}
      </div>
      <div className="sv-money">
        {s.priceCents > 0 ? <strong className="mono">{formatCurrency(s.priceCents)}</strong> : <strong className="sv-sem-preco">sem preço</strong>}
        {odonto && s.billingUnit && s.billingUnit !== "procedimento" && <span>{UNIDADES_ODONTO[s.billingUnit] || ""}</span>}
        {s.depositCents > 0 && <span className="mono">sinal {formatCurrency(s.depositCents)}</span>}
      </div>
      <div className="sv-actions">
        {s.active ? (
          <>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => setEditing(fromService(s))} aria-label={`Editar ${s.name}`}>
              <Pencil size={15} /> <span className="sv-hide-sm">Editar</span>
            </button>
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => void remove(s)} aria-label={`Apagar ${s.name}`}>
              <Trash2 size={15} />
            </button>
          </>
        ) : (
          <button type="button" className="btn btn-ghost btn-sm" onClick={() => void reactivate(s)}>
            Reativar
          </button>
        )}
      </div>
    </li>
  );

  return (
    <div className="sv-page">
      <div className="page-head">
        <div>
          <span className="page-eyebrow">Gestão</span>
          <h1 className="page-title">{odonto ? "Tabela de procedimentos" : "Serviços"}</h1>
          <p className="page-sub">
            {odonto
              ? "Os procedimentos que a clínica faz, com o seu preço. A agenda, o site e os contratos de pacote usam esta tabela."
              : "Consultas, exames e procedimentos da clínica. A agenda, o site e o prontuário usam esta lista."}
          </p>
        </div>
        <div className="page-actions">
          {odonto && (
            <>
              <button type="button" className="btn btn-ghost" onClick={() => void planilha()} disabled={active.length === 0}>
                <Download size={16} /> Planilha
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setReajuste(true)} disabled={active.length === 0}>
                <Percent size={16} /> Reajustar preços
              </button>
              <button type="button" className="btn btn-ghost" onClick={() => setEditing(empty())}>
                <Plus size={16} /> Procedimento próprio
              </button>
              <button type="button" className="btn btn-primary" onClick={() => setCatalogo(true)}>
                <BookOpen size={16} /> Adicionar da tabela odontológica
              </button>
            </>
          )}
          {!odonto && (
            <button type="button" className="btn btn-primary" onClick={() => setEditing(empty())}>
              <Plus size={16} /> Novo serviço
            </button>
          )}
        </div>
      </div>

      {notice && (
        <div className={`wa-notice wa-notice-${notice.tone} wa-toast`} role={notice.tone === "err" ? "alert" : "status"}>
          {notice.text}
        </div>
      )}

      {list === null ? (
        <div className="panel">
          <p className="wa-wait">
            <Loader2 size={16} className="wa-spin" /> Carregando…
          </p>
        </div>
      ) : (
        <div className="panel sv-panel">
          {semPreco > 0 && (
            <p className="sv-tip is-warn">
              <AlertCircle size={15} aria-hidden="true" />
              {semPreco === 1 ? "1 item ainda está" : `${semPreco} itens ainda estão`} sem preço. Edite e coloque o valor da clínica para o orçamento sair certo.
            </p>
          )}
          {!odonto && semSus > 0 && (
            <p className="sv-tip">
              <Landmark size={15} aria-hidden="true" />
              {semSus === 1 ? "1 serviço ainda está" : `${semSus} serviços ainda estão`} sem código SUS. Ligar o código ajuda no prontuário e no
              faturamento com convênio e prefeitura.
            </p>
          )}
          {active.length > 6 && (
            <div className="at-search sv-busca">
              <Search size={16} aria-hidden="true" />
              <input className="input" placeholder={odonto ? "Buscar procedimento ou código TUSS" : "Buscar serviço"} value={q} onChange={(e) => setQ(e.target.value)} aria-label="Buscar" />
            </div>
          )}
          {active.length === 0 ? (
            odonto ? (
              <div className="sv-empty sv-empty-odonto">
                <div>
                  <strong>Monte a tabela da clínica em poucos minutos.</strong>
                  <p>Escolha na tabela odontológica (restaurações, canal, extrações, prótese, implante e mais), digite o seu preço e pronto.</p>
                </div>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setCatalogo(true)}>
                  <BookOpen size={15} /> Abrir a tabela odontológica
                </button>
              </div>
            ) : (
              <div className="sv-empty">
                <p>Nenhum serviço ainda. Comece pela consulta da clínica.</p>
                <button type="button" className="btn btn-primary btn-sm" onClick={() => setEditing(empty())}>
                  <Plus size={15} /> Criar o primeiro
                </button>
              </div>
            )
          ) : shown.length === 0 ? (
            <p className="sv-sus-none">Nada encontrado para “{q}”.</p>
          ) : odonto ? (
            grupos.map(([g, itens]) => (
              <section key={g} className="sv-grupo">
                <h2 className="sv-grupo-title">
                  {g} <span>{itens.length}</span>
                </h2>
                <ul className="sv-list">{itens.map(row)}</ul>
              </section>
            ))
          ) : (
            <ul className="sv-list">{shown.map(row)}</ul>
          )}
          {inactive.length > 0 && (
            <>
              <button type="button" className="btn btn-ghost btn-sm sv-toggle" onClick={() => setShowInactive((v) => !v)}>
                <Archive size={14} /> {showInactive ? "Esconder" : "Ver"} desativados ({inactive.length})
              </button>
              {showInactive && <ul className="sv-list">{inactive.map(row)}</ul>}
            </>
          )}
        </div>
      )}

      {editing && (
        <ServicoModal
          initial={editing}
          odonto={odonto}
          onClose={() => setEditing(null)}
          onSaved={(msg) => {
            setEditing(null);
            flash("ok", msg);
            void load();
          }}
        />
      )}
      {catalogo && (
        <CatalogoOdontoModal
          onClose={() => setCatalogo(false)}
          onDone={(msg) => {
            setCatalogo(false);
            flash("ok", msg);
            void load();
          }}
        />
      )}
      {reajuste && (
        <ReajusteModal
          grupos={gruposAtivos}
          onClose={() => setReajuste(false)}
          onDone={(msg) => {
            setReajuste(false);
            flash("ok", msg);
            void load();
          }}
        />
      )}
    </div>
  );
};
