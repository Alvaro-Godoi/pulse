import React, { useEffect, useMemo, useState } from "react";
import { AlertCircle, Check, ChevronDown, ChevronRight, Info, Loader2, Percent, Plus, Search, X } from "lucide-react";
import { ApiError, formatCurrency } from "../lib/api";
import { odontoApi, type OdontoCatalogo, type OdontoCatalogoItem, type ReajusteResumo } from "../lib/odonto-tabela";
import { formatPrecoBr, parsePrecoBr } from "../lib/preco-br.mjs";

const norm = (s: string) =>
  s
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase();

function useEscape(onClose: () => void) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
}

/**
 * Escolher procedimentos da tabela odontológica e dar o preço da clínica a cada um.
 * Nada vem com preço: quem define é a clínica.
 */
export const CatalogoOdontoModal: React.FC<{ onClose: () => void; onDone: (msg: string) => void }> = ({ onClose, onDone }) => {
  const [cat, setCat] = useState<OdontoCatalogo | null>(null);
  const [loadErr, setLoadErr] = useState("");
  const [q, setQ] = useState("");
  const [open, setOpen] = useState<Record<string, boolean>>({});
  const [sel, setSel] = useState<Record<string, string>>({}); // key -> preço digitado
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEscape(onClose);

  useEffect(() => {
    odontoApi
      .catalogo()
      .then((c) => {
        setCat(c);
        setOpen(Object.fromEntries(c.grupos.slice(0, 1).map((g) => [g, true])));
      })
      .catch((e) => setLoadErr(e instanceof ApiError ? e.message : "Não foi possível carregar a tabela."));
  }, []);

  const busca = norm(q.trim());
  const grupos = useMemo(() => {
    if (!cat) return [];
    return cat.grupos
      .map((g) => ({
        grupo: g,
        itens: cat.itens.filter((i) => i.grupo === g && (!busca || norm(`${i.nome} ${i.tuss} ${i.grupo}`).includes(busca))),
      }))
      .filter((g) => g.itens.length > 0);
  }, [cat, busca]);

  const chosen = Object.keys(sel);
  const invalid = chosen.filter((k) => {
    const c = parsePrecoBr(sel[k]);
    return c === null || c <= 0;
  });

  const toggle = (i: OdontoCatalogoItem) => {
    if (i.serviceId) return;
    setSel((s) => {
      const n = { ...s };
      if (k(i) in n) delete n[k(i)];
      else n[k(i)] = "";
      return n;
    });
  };
  const k = (i: OdontoCatalogoItem) => i.key;

  async function submit() {
    setErr("");
    if (chosen.length === 0) return setErr("Marque pelo menos um procedimento.");
    if (invalid.length > 0) {
      const nomes = invalid
        .map((key) => cat?.itens.find((i) => i.key === key)?.nome || key)
        .slice(0, 3)
        .join(", ");
      return setErr(`Falta o preço de ${invalid.length === 1 ? "1 procedimento" : `${invalid.length} procedimentos`}: ${nomes}${invalid.length > 3 ? "…" : ""}.`);
    }
    setBusy(true);
    try {
      const r = await odontoApi.importar(chosen.map((key) => ({ key, priceCents: parsePrecoBr(sel[key]) as number })));
      onDone(
        r.criados === 1
          ? "1 procedimento entrou na tabela da clínica."
          : `${r.criados} procedimentos entraram na tabela da clínica.`,
      );
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Não foi possível adicionar.");
    } finally {
      setBusy(false);
    }
  }

  return (
    <div className="at-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="at-modal is-wide od-modal" role="dialog" aria-modal="true" aria-label="Tabela odontológica">
        <header className="at-modal-head">
          <div>
            <h2>Adicionar da tabela odontológica</h2>
            <p>Marque o que a clínica faz e digite o seu preço. Duração e retorno vêm sugeridos e você ajusta depois.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </header>
        <div className="at-modal-body">
          {loadErr ? (
            <p className="sv-err" role="alert">
              <AlertCircle size={14} /> {loadErr}
            </p>
          ) : !cat ? (
            <p className="wa-wait">
              <Loader2 size={16} className="wa-spin" /> Carregando a tabela…
            </p>
          ) : (
            <>
              <div className="at-search">
                <Search size={16} aria-hidden="true" />
                <input
                  className="input"
                  placeholder="Buscar por nome ou código TUSS (ex.: canal, 85200166)"
                  value={q}
                  onChange={(e) => setQ(e.target.value)}
                  aria-label="Buscar procedimento"
                  autoFocus
                />
              </div>
              <p className="od-aviso">
                <Info size={14} aria-hidden="true" /> {cat.aviso}
              </p>
              <div className="od-grupos">
                {grupos.length === 0 && <p className="sv-sus-none">Nada encontrado para “{q}”.</p>}
                {grupos.map(({ grupo, itens }) => {
                  const isOpen = Boolean(busca) || open[grupo];
                  const marcados = itens.filter((i) => i.key in sel).length;
                  return (
                    <section key={grupo} className="od-grupo">
                      <button
                        type="button"
                        className="od-grupo-head"
                        aria-expanded={isOpen}
                        onClick={() => setOpen((o) => ({ ...o, [grupo]: !o[grupo] }))}
                      >
                        {isOpen ? <ChevronDown size={16} /> : <ChevronRight size={16} />}
                        <strong>{grupo}</strong>
                        <span className="od-count">
                          {itens.length} {itens.length === 1 ? "item" : "itens"}
                          {marcados > 0 && ` · ${marcados} marcado${marcados > 1 ? "s" : ""}`}
                        </span>
                      </button>
                      {isOpen && (
                        <ul className="od-itens">
                          {itens.map((i) => {
                            const on = i.key in sel;
                            const price = sel[i.key] ?? "";
                            const bad = on && price !== "" && (parsePrecoBr(price) === null || (parsePrecoBr(price) as number) <= 0);
                            return (
                              <li key={i.key} className={`od-item ${on ? "is-on" : ""} ${i.serviceId ? "is-done" : ""}`}>
                                <label className="od-item-main">
                                  <input type="checkbox" checked={on || Boolean(i.serviceId)} disabled={Boolean(i.serviceId)} onChange={() => toggle(i)} />
                                  <span>
                                    <strong>{i.nome}</strong>
                                    <span className="od-item-meta">
                                      {i.tuss ? (
                                        <span className="mono" title={`Conferido em: ${i.fontes.split("").map((f) => cat.fontes[f]).join("; ")}`}>
                                          TUSS {i.tuss}
                                        </span>
                                      ) : (
                                        <span title="As tabelas públicas consultadas não confirmam um código para este procedimento.">sem TUSS confirmado</span>
                                      )}
                                      <span>{i.unidadeLabel}</span>
                                      <span>{i.duracaoMin} min</span>
                                      {i.serviceId && (
                                        <span className="od-ja">
                                          <Check size={12} /> {i.serviceActive ? "já na tabela" : "já na tabela (desativado)"}
                                        </span>
                                      )}
                                    </span>
                                  </span>
                                </label>
                                {on && (
                                  <div className="od-price">
                                    <span aria-hidden="true">R$</span>
                                    <input
                                      className={`input mono ${bad ? "is-bad" : ""}`}
                                      inputMode="decimal"
                                      placeholder="0,00"
                                      aria-label={`Preço de ${i.nome}`}
                                      aria-invalid={bad}
                                      value={price}
                                      onChange={(e) => setSel((s) => ({ ...s, [i.key]: e.target.value }))}
                                      onBlur={() => {
                                        const c = parsePrecoBr(price);
                                        if (c !== null) setSel((s) => ({ ...s, [i.key]: formatPrecoBr(c) }));
                                      }}
                                    />
                                  </div>
                                )}
                              </li>
                            );
                          })}
                        </ul>
                      )}
                    </section>
                  );
                })}
              </div>
            </>
          )}

          {err && (
            <p className="sv-err" role="alert">
              <AlertCircle size={14} /> {err}
            </p>
          )}
          <footer className="at-modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancelar
            </button>
            <button type="button" className="btn btn-primary" disabled={busy || chosen.length === 0} onClick={() => void submit()}>
              <Plus size={16} />{" "}
              {chosen.length === 0 ? "Adicionar" : chosen.length === 1 ? "Adicionar 1 procedimento" : `Adicionar ${chosen.length} procedimentos`}
            </button>
          </footer>
        </div>
      </div>
    </div>
  );
};

const ARRED: Array<[string, string]> = [
  ["centavo", "Ao centavo"],
  ["real", "Ao real mais próximo"],
  ["cinco", "Aos R$ 5 mais próximos"],
  ["dez", "Aos R$ 10 mais próximos"],
];

/** Reajuste percentual com prévia: o que se vê na prévia é exatamente o que é gravado. */
export const ReajusteModal: React.FC<{ grupos: string[]; onClose: () => void; onDone: (msg: string) => void }> = ({ grupos, onClose, onDone }) => {
  const [percent, setPercent] = useState("");
  const [arredondar, setArredondar] = useState("centavo");
  const [grupo, setGrupo] = useState("");
  const [prev, setPrev] = useState<ReajusteResumo | null>(null);
  const [err, setErr] = useState("");
  const [busy, setBusy] = useState(false);
  useEscape(onClose);

  // Qualquer mudança invalida a prévia: não dá para aplicar algo diferente do que se viu.
  useEffect(() => setPrev(null), [percent, arredondar, grupo]);

  async function preview() {
    setErr("");
    setBusy(true);
    try {
      setPrev(await odontoApi.reajuste({ percent: percent.trim(), arredondar, odontoGroup: grupo || undefined }));
    } catch (e) {
      setErr(e instanceof ApiError ? e.message : "Não foi possível calcular.");
    } finally {
      setBusy(false);
    }
  }

  async function apply() {
    if (!prev) return;
    setErr("");
    setBusy(true);
    try {
      const r = await odontoApi.reajuste({ percent: percent.trim(), arredondar, odontoGroup: grupo || undefined,
        aplicar: true,
        esperado: { quantidade: prev.quantidade, totalAntesCents: prev.totalAntesCents, totalDepoisCents: prev.totalDepoisCents },
      });
      onDone(r.alterados === 1 ? "Preço de 1 serviço reajustado." : `Preços de ${r.alterados} serviços reajustados.`);
    } catch (e) {
      if (e instanceof ApiError && e.code === "PREVIEW_STALE") setPrev(null);
      setErr(e instanceof ApiError ? e.message : "Não foi possível aplicar.");
    } finally {
      setBusy(false);
    }
  }

  const diff = prev ? prev.totalDepoisCents - prev.totalAntesCents : 0;

  return (
    <div className="at-modal-backdrop" onMouseDown={(e) => e.target === e.currentTarget && onClose()}>
      <div className="at-modal is-wide" role="dialog" aria-modal="true" aria-label="Reajustar preços">
        <header className="at-modal-head">
          <div>
            <h2>Reajustar preços</h2>
            <p>Aumente ou baixe os preços dos serviços ativos por um percentual. Confira a prévia antes de aplicar.</p>
          </div>
          <button type="button" className="btn btn-ghost btn-sm" onClick={onClose} aria-label="Fechar">
            <X size={18} />
          </button>
        </header>
        <div className="at-modal-body">
          <div className="od-reajuste-campos">
            <div>
              <label className="field-label" htmlFor="rj-pct">Percentual (%)</label>
              <input
                id="rj-pct"
                className="input mono"
                inputMode="decimal"
                placeholder="ex.: 5,5 ou -10"
                value={percent}
                onChange={(e) => setPercent(e.target.value.replace(/[^\d,.-]/g, ""))}
                autoFocus
              />
            </div>
            <div>
              <label className="field-label" htmlFor="rj-grp">Quais serviços</label>
              <select id="rj-grp" className="select" value={grupo} onChange={(e) => setGrupo(e.target.value)}>
                <option value="">Todos os ativos</option>
                {grupos.map((g) => (
                  <option key={g} value={g}>
                    Só {g}
                  </option>
                ))}
              </select>
            </div>
            <div>
              <label className="field-label" htmlFor="rj-arr">Arredondar</label>
              <select id="rj-arr" className="select" value={arredondar} onChange={(e) => setArredondar(e.target.value)}>
                {ARRED.map(([v, l]) => (
                  <option key={v} value={v}>
                    {l}
                  </option>
                ))}
              </select>
            </div>
          </div>
          <span className="field-hint">
            Conta: preço × (1 + percentual), arredondado ao centavo e depois ao passo escolhido (metade para cima). O sinal do
            agendamento não muda, a não ser que fique maior que o novo preço: aí ele vira o novo preço.
          </span>

          {prev && (
            <div className="od-prev">
              <p className="od-prev-resumo">
                <strong>{prev.alterados}</strong> de {prev.quantidade} {prev.quantidade === 1 ? "serviço muda" : "serviços mudam"}. Soma da tabela:{" "}
                <span className="mono">{formatCurrency(prev.totalAntesCents)}</span> →{" "}
                <span className="mono">{formatCurrency(prev.totalDepoisCents)}</span>{" "}
                <span className={`mono ${diff >= 0 ? "od-up" : "od-down"}`}>
                  ({diff >= 0 ? "+" : "−"}
                  {formatCurrency(Math.abs(diff))})
                </span>
              </p>
              <div className="od-prev-tabela" role="region" aria-label="Prévia do reajuste" tabIndex={0}>
                <table>
                  <thead>
                    <tr>
                      <th>Serviço</th>
                      <th>Hoje</th>
                      <th>Novo</th>
                    </tr>
                  </thead>
                  <tbody>
                    {prev.itens.map((i) => (
                      <tr key={i.id} className={i.antesCents === i.depoisCents ? "is-same" : ""}>
                        <td>
                          {i.name}
                          {i.sinalDepoisCents !== i.sinalAntesCents && (
                            <span className="od-sinal">sinal {formatCurrency(i.sinalAntesCents)} → {formatCurrency(i.sinalDepoisCents)}</span>
                          )}
                        </td>
                        <td className="mono">{formatCurrency(i.antesCents)}</td>
                        <td className="mono">{formatCurrency(i.depoisCents)}</td>
                      </tr>
                    ))}
                  </tbody>
                </table>
              </div>
            </div>
          )}

          {err && (
            <p className="sv-err" role="alert">
              <AlertCircle size={14} /> {err}
            </p>
          )}
          <footer className="at-modal-foot">
            <button type="button" className="btn btn-ghost" onClick={onClose}>
              Cancelar
            </button>
            {prev ? (
              <button type="button" className="btn btn-primary" disabled={busy || prev.alterados === 0} onClick={() => void apply()}>
                <Check size={16} /> Aplicar reajuste
              </button>
            ) : (
              <button type="button" className="btn btn-primary" disabled={busy || !percent.trim()} onClick={() => void preview()}>
                <Percent size={16} /> Ver prévia
              </button>
            )}
          </footer>
        </div>
      </div>
    </div>
  );
};
