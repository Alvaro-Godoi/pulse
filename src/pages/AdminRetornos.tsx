import React, { useCallback, useEffect, useMemo, useState } from "react";
import { CalendarClock, MessageCircle, Phone, RefreshCw, Save, Search, Send, Settings2, UserRound } from "lucide-react";
import { ClinicStat } from "../components/ClinicStat";
import { Paginacao, usePaginacao } from "../components/Paginacao";
import { api, type AdminContextResponse } from "../lib/api";
import { odontoApi, type OdontoConfig, type RetornoItem, type RetornoRow } from "../lib/api-odonto";
import { DEFAULT_RECALL_TEMPLATE, RECALL_INTERVALS, addMonthsToDateStr, formatDateBr, formatMonths, renderRecallMessage } from "../lib/retornos.mjs";
import type { Access } from "../lib/spaces";
import { navigate } from "../lib/router";
import "../styles/retornos.css";

type Filtro = "pendentes" | "vencido" | "a_vencer" | "adiado" | "agendado" | "em_dia" | "todos";

const STATUS_LABEL: Record<string, string> = {
  vencido: "Vencido",
  a_vencer: "A vencer",
  adiado: "Lembrar depois",
  em_dia: "Em dia",
  agendado: "Agendado",
  sem_historico: "Sem visita",
};

const CANAL_LABEL: Record<string, string> = {
  whatsapp: "WhatsApp (Pulso)",
  whatsapp_link: "WhatsApp",
  telefone: "Telefone",
  presencial: "Presencial",
  outro: "Outro",
};

function quando(item: RetornoItem): string {
  if (item.status === "agendado" && item.nextAppointmentDate) return `Consulta em ${formatDateBr(item.nextAppointmentDate)}`;
  if (item.daysUntilDue === null || !item.dueDate) return "—";
  const d = item.daysUntilDue;
  if (d === 0) return `Vence hoje (${formatDateBr(item.dueDate)})`;
  if (d < 0) return `Venceu há ${Math.abs(d)} dia${Math.abs(d) === 1 ? "" : "s"} (${formatDateBr(item.dueDate)})`;
  return `Em ${d} dia${d === 1 ? "" : "s"} (${formatDateBr(item.dueDate)})`;
}

function contatoTexto(item: RetornoItem): string {
  if (!item.lastContactAt) return "Nunca contatado";
  const dt = new Date(item.lastContactAt);
  const dia = dt.toLocaleDateString("pt-BR", { day: "2-digit", month: "2-digit" });
  return `${CANAL_LABEL[item.lastContactChannel] || "Contato"} em ${dia}${item.lastContactBy ? ` por ${item.lastContactBy.split(/\s+/)[0]}` : ""}${item.contactCount > 1 ? ` · ${item.contactCount} contatos` : ""}`;
}

export const AdminRetornos: React.FC<{ context: AdminContextResponse; accesses: Access[] }> = ({ context, accesses }) => {
  const isGestao = accesses.includes("gestao");
  const canSend = isGestao || accesses.includes("recepcao");
  const canInterval = isGestao || accesses.includes("profissional");

  const [items, setItems] = useState<RetornoItem[]>([]);
  const [counts, setCounts] = useState<Record<string, number>>({});
  const [today, setToday] = useState("");
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");
  const [filtro, setFiltro] = useState<Filtro>("pendentes");
  const [busca, setBusca] = useState("");
  const [busy, setBusy] = useState<string | null>(null);
  const [notice, setNotice] = useState<{ tone: "ok" | "err"; text: string; conversationId?: string } | null>(null);
  const [waOnline, setWaOnline] = useState<boolean | null>(null);
  const [config, setConfig] = useState<OdontoConfig | null>(null);
  const [cfgOpen, setCfgOpen] = useState(false);

  const load = useCallback(async () => {
    setLoading(true);
    setError("");
    try {
      const res = await odontoApi.retornos();
      setItems(res.items);
      setCounts(res.counts);
      setToday(res.today);
    } catch (err) {
      setError(err instanceof Error ? err.message : "Não foi possível carregar os retornos.");
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    void load();
    odontoApi.config().then((r) => setConfig(r.config)).catch(() => setConfig(null));
    if (canSend) {
      api.whatsapp
        .status()
        .then((st) => setWaOnline(st.status === "connected"))
        .catch(() => setWaOnline(null));
    }
  }, [load, canSend, context?.clinic?.id]);

  const flash = (tone: "ok" | "err", text: string, conversationId?: string) => {
    setNotice({ tone, text, conversationId });
    window.setTimeout(() => setNotice((n) => (n?.text === text ? null : n)), 7000);
  };

  const filtrados = useMemo(() => {
    const q = busca
      .normalize("NFD")
      .replace(/[̀-ͯ]/g, "")
      .toLowerCase()
      .trim();
    return items.filter((i) => {
      if (filtro === "pendentes" && i.status !== "vencido" && i.status !== "a_vencer") return false;
      if (filtro !== "pendentes" && filtro !== "todos" && i.status !== filtro) return false;
      if (!q) return true;
      const nome = i.name.normalize("NFD").replace(/[̀-ͯ]/g, "").toLowerCase();
      return nome.includes(q) || i.phone.replace(/\D/g, "").includes(q.replace(/\D/g, "") || "§");
    });
  }, [items, filtro, busca]);

  const pag = usePaginacao(filtrados, `${filtro}|${busca}`, 25);

  /** Depois de um contato, atualiza só os campos de contato (o intervalo efetivo vem da lista). */
  const patchItem = (patientId: string, r: RetornoRow) =>
    setItems((prev) =>
      prev.map((i) =>
        i.patientId === patientId ? { ...i, lastContactAt: r.lastContactAt, lastContactChannel: r.lastContactChannel, lastContactBy: r.lastContactBy, contactCount: r.contactCount } : i,
      ),
    );

  const abrirWhatsApp = async (item: RetornoItem) => {
    if (!item.whatsappUrl) return;
    window.open(item.whatsappUrl, "_blank", "noopener,noreferrer");
    try {
      const r = await odontoApi.registrarContato(item.patientId, "whatsapp_link");
      patchItem(item.patientId, r.retorno);
    } catch {
      /* o WhatsApp abriu; o registro do contato pode ser feito depois */
    }
  };

  const enviarPeloPulso = async (item: RetornoItem) => {
    setBusy(item.patientId);
    try {
      const r = await odontoApi.enviarRetorno(item.patientId, item.message);
      patchItem(item.patientId, r.retorno);
      flash("ok", `Lembrete enviado para ${item.name.split(/\s+/)[0]}. A resposta chega em Conversas.`, r.conversationId);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Não foi possível enviar.");
    } finally {
      setBusy(null);
    }
  };

  const registrar = async (item: RetornoItem, channel: "telefone" | "presencial") => {
    setBusy(item.patientId);
    try {
      const r = await odontoApi.registrarContato(item.patientId, channel);
      patchItem(item.patientId, r.retorno);
      flash("ok", `Contato com ${item.name.split(/\s+/)[0]} registrado.`);
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Não foi possível registrar.");
    } finally {
      setBusy(null);
    }
  };

  const adiar = async (item: RetornoItem, dias: number | null) => {
    setBusy(item.patientId);
    try {
      let snoozeUntil: string | null = null;
      if (dias) {
        const [y, m, d] = today.split("-").map(Number);
        const dt = new Date(Date.UTC(y, m - 1, d + dias, 12));
        snoozeUntil = dt.toISOString().slice(0, 10);
      }
      await odontoApi.ajustarRetorno(item.patientId, { snoozeUntil });
      await load();
      flash("ok", dias ? `${item.name.split(/\s+/)[0]} volta para a lista em ${dias} dias.` : "Lembrete reativado.");
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Não foi possível adiar.");
    } finally {
      setBusy(null);
    }
  };

  const mudarIntervalo = async (item: RetornoItem, value: string) => {
    setBusy(item.patientId);
    try {
      await odontoApi.ajustarRetorno(item.patientId, { intervalMonths: value === "" ? null : Number(value) });
      await load();
    } catch (err) {
      flash("err", err instanceof Error ? err.message : "Não foi possível mudar o intervalo.");
    } finally {
      setBusy(null);
    }
  };

  const chips: { id: Filtro; label: string; n?: number }[] = [
    { id: "pendentes", label: "Para chamar", n: (counts.vencido || 0) + (counts.a_vencer || 0) },
    { id: "vencido", label: "Vencidos", n: counts.vencido },
    { id: "a_vencer", label: "A vencer", n: counts.a_vencer },
    { id: "adiado", label: "Lembrar depois", n: counts.adiado },
    { id: "agendado", label: "Agendados", n: counts.agendado },
    { id: "em_dia", label: "Em dia", n: counts.em_dia },
    { id: "todos", label: "Todos", n: items.length },
  ];

  return (
    <div className="rt-page">
      <div className="page-head">
        <div>
          <span className="page-eyebrow">Revisão e profilaxia</span>
          <h1 className="page-title">Retornos</h1>
          <p className="page-sub">
            Quem precisa voltar para a revisão, contado a partir da última consulta concluída. O padrão da clínica é {formatMonths(config?.recallMonths || 6)}; cada paciente pode ter o seu intervalo.
          </p>
        </div>
        <div className="page-actions">
          {isGestao && (
            <button type="button" className="btn btn-secondary" onClick={() => setCfgOpen((v) => !v)}>
              <Settings2 size={15} /> Ajustes
            </button>
          )}
          <button type="button" className="btn btn-secondary" onClick={() => void load()}>
            <RefreshCw size={15} /> Atualizar
          </button>
        </div>
      </div>

      {cfgOpen && isGestao && config && <RetornoConfig config={config} clinicName={context?.clinic?.name || ""} onSaved={(c) => { setConfig(c); setCfgOpen(false); void load(); }} />}

      {notice && (
        <div className={`rt-notice rt-notice-${notice.tone}`} role={notice.tone === "err" ? "alert" : "status"}>
          <span>{notice.text}</span>
          {notice.conversationId && (
            <button type="button" className="btn btn-ghost btn-sm" onClick={() => navigate(`/admin/conversas?c=${encodeURIComponent(notice.conversationId || "")}`)}>
              Abrir conversa
            </button>
          )}
        </div>
      )}
      {canSend && waOnline === false && (
        <div className="rt-notice rt-notice-warn" role="status">
          <span>O WhatsApp da clínica não está conectado. “Enviar pelo Pulso” fica indisponível; o botão “WhatsApp” abre a conversa no seu celular ou computador.</span>
        </div>
      )}

      <div className="rt-stats">
        <ClinicStat icon="calendarX" tone="rosa" label="Vencidos" value={counts.vencido || 0} sub="passaram da data do retorno" active={filtro === "vencido"} onClick={() => setFiltro("vencido")} />
        <ClinicStat icon="hourglass" tone="ambar" label="A vencer" value={counts.a_vencer || 0} sub={`nos próximos ${config?.recallWindowDays ?? 30} dias`} active={filtro === "a_vencer"} onClick={() => setFiltro("a_vencer")} />
        <ClinicStat icon="calendarCheck" tone="menta" label="Já agendados" value={counts.agendado || 0} sub="têm consulta marcada" active={filtro === "agendado"} onClick={() => setFiltro("agendado")} />
        <ClinicStat icon="bell" tone="lilas" label="Lembrar depois" value={counts.adiado || 0} sub="adiados pela equipe" active={filtro === "adiado"} onClick={() => setFiltro("adiado")} />
      </div>

      <div className="rt-filters">
        <div className="rt-chips" role="tablist">
          {chips.map((c) => (
            <button key={c.id} type="button" role="tab" aria-selected={filtro === c.id} className={`rt-chip${filtro === c.id ? " is-on" : ""}`} onClick={() => setFiltro(c.id)}>
              {c.label}
              {c.n !== undefined && <span>{c.n}</span>}
            </button>
          ))}
        </div>
        <label className="rt-search">
          <Search size={15} />
          <input className="input" placeholder="Buscar paciente ou telefone" value={busca} onChange={(e) => setBusca(e.target.value)} />
        </label>
      </div>

      {error && <p className="rt-notice rt-notice-err">{error}</p>}
      {loading ? (
        <p className="rt-muted">Calculando retornos...</p>
      ) : filtrados.length === 0 ? (
        <div className="rt-empty">
          <CalendarClock size={28} />
          <p>{filtro === "pendentes" ? "Ninguém para chamar agora. Todos os pacientes estão em dia ou agendados." : "Nenhum paciente nesta lista."}</p>
        </div>
      ) : (
        <>
          <ul className="rt-list">
            {pag.itens.map((item) => (
              <li key={item.patientId} className={`rt-item rt-${item.status}`}>
                <div className="rt-who">
                  <button type="button" className="rt-name" onClick={() => navigate(`/admin/pacientes?id=${encodeURIComponent(item.patientId)}`)}>
                    <UserRound size={15} /> {item.name}
                  </button>
                  <span className={`rt-status rt-status-${item.status}`}>{STATUS_LABEL[item.status]}</span>
                  <span className="rt-muted">
                    Última visita {item.lastVisitDate ? formatDateBr(item.lastVisitDate) : "—"}
                    {item.monthsSinceVisit !== null ? ` · há ${formatMonths(item.monthsSinceVisit)}` : ""}
                  </span>
                </div>
                <div className="rt-when">
                  <strong>{quando(item)}</strong>
                  <span className="rt-muted">
                    {item.status === "adiado" && item.snoozeUntil ? `Lembrar em ${formatDateBr(item.snoozeUntil)} · ` : ""}
                    {contatoTexto(item)}
                  </span>
                </div>
                <div className="rt-interval">
                  <label>
                    <span className="rt-muted">Retorno a cada</span>
                    <select className="input" value={item.intervalIsCustom ? String(item.intervalMonths) : ""} disabled={!canInterval || busy === item.patientId} onChange={(e) => void mudarIntervalo(item, e.target.value)}>
                      <option value="">{formatMonths(config?.recallMonths || item.intervalMonths)} (padrão)</option>
                      {RECALL_INTERVALS.map((m) => (
                        <option key={m} value={m}>
                          {formatMonths(m)}
                        </option>
                      ))}
                    </select>
                  </label>
                  {item.suggestedMonths && item.suggestedMonths !== item.intervalMonths && (
                    <span className="rt-sugestao" title="Pelo último periograma finalizado">
                      Periograma sugere {formatMonths(item.suggestedMonths)}
                    </span>
                  )}
                </div>
                <div className="rt-actions">
                  {item.status !== "agendado" && (
                    <>
                      {item.whatsappUrl ? (
                        <button type="button" className="btn btn-secondary btn-sm" onClick={() => void abrirWhatsApp(item)} disabled={busy === item.patientId} title={item.message}>
                          <MessageCircle size={14} /> WhatsApp
                        </button>
                      ) : (
                        <span className="rt-muted" title="Cadastre o celular na ficha">Sem celular</span>
                      )}
                      {canSend && item.hasPhone && waOnline && (
                        <button type="button" className="btn btn-primary btn-sm" onClick={() => void enviarPeloPulso(item)} disabled={busy === item.patientId} title={item.message}>
                          <Send size={14} /> Enviar pelo Pulso
                        </button>
                      )}
                      <button type="button" className="btn btn-ghost btn-sm" onClick={() => void registrar(item, "telefone")} disabled={busy === item.patientId} title="Registrar que ligou para o paciente">
                        <Phone size={14} /> Liguei
                      </button>
                      {item.status === "adiado" ? (
                        <button type="button" className="btn btn-ghost btn-sm" onClick={() => void adiar(item, null)} disabled={busy === item.patientId}>
                          Reativar
                        </button>
                      ) : (
                        <select className="input rt-snooze" aria-label="Lembrar depois" value="" disabled={busy === item.patientId} onChange={(e) => e.target.value && void adiar(item, Number(e.target.value))}>
                          <option value="">Lembrar depois…</option>
                          <option value="7">em 7 dias</option>
                          <option value="15">em 15 dias</option>
                          <option value="30">em 30 dias</option>
                          <option value="90">em 3 meses</option>
                        </select>
                      )}
                    </>
                  )}
                </div>
              </li>
            ))}
          </ul>
          <Paginacao pagina={pag.pagina} paginas={pag.paginas} total={pag.total} porPagina={pag.porPagina} onPagina={pag.setPagina} onPorPagina={pag.setPorPagina} rotulo="pacientes" />
        </>
      )}
    </div>
  );
};

const RetornoConfig: React.FC<{ config: OdontoConfig; clinicName: string; onSaved: (c: OdontoConfig) => void }> = ({ config, clinicName, onSaved }) => {
  const [months, setMonths] = useState(config.recallMonths);
  const [windowDays, setWindowDays] = useState(config.recallWindowDays);
  const [template, setTemplate] = useState(config.recallTemplate);
  const [saving, setSaving] = useState(false);
  const [err, setErr] = useState("");
  const hoje = new Intl.DateTimeFormat("en-CA", { timeZone: "America/Sao_Paulo", year: "numeric", month: "2-digit", day: "2-digit" }).format(new Date());
  const preview = renderRecallMessage(template, { nome: "Maria Souza", clinica: clinicName, meses: 7, link: `${window.location.origin}/c/...`, dataRetorno: addMonthsToDateStr(hoje, -1) });

  const salvar = async (e: React.FormEvent) => {
    e.preventDefault();
    setSaving(true);
    setErr("");
    try {
      const r = await odontoApi.salvarConfig({ recallMonths: months, recallWindowDays: windowDays, recallTemplate: template });
      onSaved(r.config);
    } catch (error) {
      setErr(error instanceof Error ? error.message : "Não foi possível salvar.");
    } finally {
      setSaving(false);
    }
  };

  return (
    <form className="rt-config panel" onSubmit={salvar}>
      <div className="rt-config-grid">
        <label>
          <span className="field-label">Intervalo padrão de retorno</span>
          <select className="input" value={months} onChange={(e) => setMonths(Number(e.target.value))}>
            {RECALL_INTERVALS.map((m) => (
              <option key={m} value={m}>
                {formatMonths(m)}
              </option>
            ))}
          </select>
        </label>
        <label>
          <span className="field-label">Avisar com antecedência de</span>
          <select className="input" value={windowDays} onChange={(e) => setWindowDays(Number(e.target.value))}>
            {[0, 7, 15, 30, 45, 60].map((d) => (
              <option key={d} value={d}>
                {d === 0 ? "só depois de vencer" : `${d} dias`}
              </option>
            ))}
          </select>
        </label>
      </div>
      <label>
        <span className="field-label">Mensagem do lembrete</span>
        <textarea className="input" rows={3} value={template} maxLength={1000} onChange={(e) => setTemplate(e.target.value)} />
        <small className="rt-muted">
          Marcadores: {"{primeiroNome}"}, {"{nome}"}, {"{clinica}"}, {"{meses}"} (tempo desde a última visita), {"{dataRetorno}"}, {"{link}"} (agenda online da clínica).{" "}
          <button type="button" className="rt-linkbtn" onClick={() => setTemplate(DEFAULT_RECALL_TEMPLATE)}>
            Voltar ao texto padrão
          </button>
        </small>
      </label>
      <div className="rt-preview">
        <span className="field-label">Como o paciente recebe</span>
        <p>{preview}</p>
      </div>
      {err && <p className="rt-notice rt-notice-err">{err}</p>}
      <div>
        <button type="submit" className="btn btn-primary" disabled={saving}>
          <Save size={15} /> Salvar ajustes
        </button>
      </div>
    </form>
  );
};

export default AdminRetornos;
