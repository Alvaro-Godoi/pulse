import express from "express";
import { createActiveClinicMiddleware, createRequireAuth, hasAccess, hasClinicalAccess } from "./auth.mjs";
import { audit } from "./security.mjs";
import { buildBpaIExport, searchCiap2 } from "./interoperabilidade.mjs";
import { CAMPOS_MAPEAVEIS, salvarConfigPrefeitura } from "./prefeituras.mjs";
import { buildClinicSusRadar } from "./sus-clinica.mjs";
import { normalizeCns } from "./cns.mjs";
import {
  arquivoDaRemessa,
  buildProducao,
  ensureBpaSchema,
  isCompetencia,
  marcarEnviada,
  marcarFora,
  resumoProducao,
  salvarRegra,
  salvarRemessa,
  validCns,
  voltarAoLote,
} from "./bpa.mjs";
import {
  GRUPOS_SIGTAP,
  computeCompetenciaDiff,
  getProcedureDetail,
  getSusStatus,
  listLocalPackages,
  listMunicipios,
  listRemotePackages,
  openSusDatabase,
  resolveDatasusDir,
  resolveSusDbPath,
  searchSusCatalog,
  simulateMunicipalityContract,
  syncDatasusPackage,
  validateAntiGlosa,
} from "./datasus.mjs";

export function createSusAdminRouter(
  db,
  { susDbPath = resolveSusDbPath(), packagesDir = resolveDatasusDir() } = {},
) {
  const router = express.Router();
  const requireAuth = createRequireAuth(db);

  router.use(requireAuth);
  router.use(createActiveClinicMiddleware(db));

  const getSus = () => openSusDatabase(susDbPath);

  // GET /api/admin/sus/clinica — os serviços e contratos desta clínica na tabela SUS.
  router.get("/clinica", (req, res) => {
    try {
      res.json(buildClinicSusRadar(db, getSus(), req.clinic.id));
    } catch (err) {
      res.status(500).json({ error: err.message || "Não foi possível ler a tabela SUS.", code: "SUS_CLINIC_ERROR" });
    }
  });

  // GET /api/admin/sus/status
  router.get("/status", (_req, res) => {
    try {
      const susDb = getSus();
      const status = getSusStatus(susDb, packagesDir);
      res.json({
        ...status,
        grupos: Object.entries(GRUPOS_SIGTAP).map(([code, label]) => ({ code, label })),
      });
    } catch (err) {
      res.status(500).json({
        error: err.message || "Falha ao ler status da base DATASUS.",
        code: "SUS_STATUS_ERROR",
      });
    }
  });

  // GET /api/admin/sus/packages?remote=1
  router.get("/packages", async (req, res) => {
    const susDb = getSus();
    const localPackages = listLocalPackages(packagesDir);
    const importedRows = susDb
      .prepare("SELECT filename, competencia, revision, source, imported_at, competencias_json, stats_json FROM sus_packages ORDER BY imported_at DESC")
      .all();
    const importedMap = new Map(importedRows.map((r) => [r.filename.toLowerCase(), r]));

    const checkRemote = req.query.remote !== "0" && req.query.remote !== "false";
    let remotePackages = [];
    let ftpAvailable = false;
    let ftpError = null;

    if (checkRemote) {
      try {
        remotePackages = await listRemotePackages({ timeoutMs: 6500 });
        ftpAvailable = true;
      } catch (err) {
        ftpError = err.message || "Não foi possível consultar o FTP oficial do DATASUS.";
      }
    }

    const localSet = new Set(localPackages.map((p) => p.filename.toLowerCase()));

    res.json({
      ftpAvailable,
      ftpError,
      localPackages: localPackages.map((p) => {
        const imp = importedMap.get(p.filename.toLowerCase());
        return {
          ...p,
          indexed: Boolean(imp),
          importedAt: imp?.imported_at || null,
          competencias: imp ? JSON.parse(imp.competencias_json || "[]") : [],
        };
      }),
      remotePackages: remotePackages.slice(0, 24).map((p) => {
        const imp = importedMap.get(p.filename.toLowerCase());
        return {
          ...p,
          downloaded: localSet.has(p.filename.toLowerCase()),
          indexed: Boolean(imp),
          importedAt: imp?.imported_at || null,
        };
      }),
      remoteTotalCount: remotePackages.length,
    });
  });

  // POST /api/admin/sus/sync
  router.post("/sync", async (req, res) => {
    try {
      const body = req.body || {};
      const filename = body.filename ? String(body.filename).trim() : null;
      const source = ["auto", "local", "ftp"].includes(String(body.source || "auto"))
        ? String(body.source || "auto")
        : "auto";
      const force = Boolean(body.force);

      const result = await syncDatasusPackage({
        filename,
        source,
        force,
        susDbPath,
        packagesDir,
      });

      const status = getSusStatus(getSus(), packagesDir);
      res.json({
        ok: true,
        sync: result,
        status,
      });
    } catch (err) {
      res.status(400).json({
        error: err.message || "Falha ao sincronizar pacote DATASUS.",
        code: "SUS_SYNC_ERROR",
      });
    }
  });

  // GET /api/admin/sus/diff?from=202610&to=202611&q=&group=&limit=120
  router.get("/diff", (req, res) => {
    try {
      const susDb = getSus();
      const diff = computeCompetenciaDiff(susDb, {
        from: req.query.from ? String(req.query.from).trim() : null,
        to: req.query.to ? String(req.query.to).trim() : null,
        search: req.query.q ? String(req.query.q) : "",
        group: req.query.group ? String(req.query.group) : "",
        limit: req.query.limit ? Number(req.query.limit) : 120,
      });
      res.json(diff);
    } catch (err) {
      res.status(400).json({
        error: err.message || "Falha ao calcular diff de competências.",
        code: "SUS_DIFF_ERROR",
      });
    }
  });

  // GET /api/admin/sus/search?q=...&type=all|sigtap|cid|cbo&competencia=...&onlyPriced=1&limit=25
  router.get("/search", (req, res) => {
    try {
      const susDb = getSus();
      const result = searchSusCatalog(susDb, {
        q: req.query.q ? String(req.query.q) : "",
        type: req.query.type ? String(req.query.type).toLowerCase() : "all",
        competencia: req.query.competencia ? String(req.query.competencia).trim() : null,
        group: req.query.group ? String(req.query.group) : "",
        financiamento: req.query.financiamento ? String(req.query.financiamento) : "",
        complexidade: req.query.complexidade ? String(req.query.complexidade) : "",
        onlyPriced: req.query.onlyPriced === "1" || req.query.onlyPriced === "true",
        limit: req.query.limit ? Number(req.query.limit) : 25,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err.message || "Falha na busca do catálogo SUS.",
        code: "SUS_SEARCH_ERROR",
      });
    }
  });

  // GET /api/admin/sus/cids/:codigo — o CID e os procedimentos que o SUS aceita com ele.
  router.get("/cids/:codigo", (req, res) => {
    try {
      const susDb = getSus();
      const code = String(req.params.codigo || "").toUpperCase().replace(/[^A-Z0-9]/g, "").slice(0, 6);
      const cid = susDb.prepare("SELECT codigo, descricao, restr_sexo, estadio FROM sus_cids WHERE codigo = ? ORDER BY is_current DESC LIMIT 1").get(code);
      if (!cid) return res.status(404).json({ error: "CID não encontrado.", code: "SUS_CID_NOT_FOUND" });
      const cmp = susDb.prepare("SELECT MAX(competencia) AS c FROM sus_procedimentos").get()?.c || null;
      const rows = cmp
        ? susDb
            .prepare(`SELECT p.codigo, p.descricao, p.valor_amb_cents, p.valor_total_cents, pc.principal
                      FROM sus_pacid pc JOIN sus_procedimentos p ON p.competencia = pc.competencia AND p.codigo9 = pc.codigo9
                      WHERE pc.competencia = ? AND pc.cid = ? ORDER BY pc.principal DESC, p.codigo LIMIT 80`)
            .all(cmp, code)
        : [];
      const total = cmp ? susDb.prepare("SELECT COUNT(*) AS n FROM sus_pacid WHERE competencia = ? AND cid = ?").get(cmp, code).n : 0;
      const sexo = { M: "Só masculino", F: "Só feminino" }[cid.restr_sexo] || "Ambos os sexos";
      return res.json({
        codigo: cid.codigo,
        descricao: cid.descricao,
        sexoLabel: sexo,
        competencia: cmp,
        total,
        procedures: rows.map((r) => ({
          codigo: r.codigo,
          codigoFormatado: r.codigo.replace(/^(\d{2})(\d{2})(\d{2})(\d{3})(\d)$/, "$1.$2.$3.$4-$5"),
          descricao: r.descricao,
          cents: r.valor_amb_cents > 0 ? r.valor_amb_cents : r.valor_total_cents,
          principal: r.principal === "S",
        })),
      });
    } catch (err) {
      return res.status(400).json({ error: err.message || "Falha ao carregar o CID.", code: "SUS_CID_ERROR" });
    }
  });

  // GET /api/admin/sus/procedures/:codigo?competencia=202611
  router.get("/procedures/:codigo", (req, res) => {
    try {
      const susDb = getSus();
      const detail = getProcedureDetail(susDb, req.params.codigo, {
        competencia: req.query.competencia ? String(req.query.competencia).trim() : null,
      });
      if (!detail) {
        return res.status(404).json({
          error: "Procedimento SIGTAP não encontrado na competência solicitada.",
          code: "SUS_PROCEDURE_NOT_FOUND",
        });
      }
      return res.json(detail);
    } catch (err) {
      return res.status(400).json({
        error: err.message || "Falha ao carregar detalhe do procedimento.",
        code: "SUS_PROCEDURE_ERROR",
      });
    }
  });

  // POST /api/admin/sus/validate
  router.post("/validate", (req, res) => {
    try {
      const susDb = getSus();
      const report = validateAntiGlosa(susDb, req.body || {});
      res.json(report);
    } catch (err) {
      res.status(400).json({
        error: err.message || "Falha ao validar regras anti-glosa.",
        code: "SUS_VALIDATE_ERROR",
      });
    }
  });

  // POST /api/admin/sus/simulate
  router.post("/simulate", (req, res) => {
    try {
      const susDb = getSus();
      const simulation = simulateMunicipalityContract(susDb, req.body || {});
      res.json(simulation);
    } catch (err) {
      res.status(400).json({
        error: err.message || "Falha ao simular credenciamento municipal.",
        code: "SUS_SIMULATE_ERROR",
      });
    }
  });

  // GET /api/admin/sus/municipios?q=&uf=&condicao=&sort=teto_desc&limit=40&offset=0
  router.get("/municipios", (req, res) => {
    try {
      const susDb = getSus();
      const result = listMunicipios(susDb, {
        q: req.query.q ? String(req.query.q) : "",
        uf: req.query.uf ? String(req.query.uf) : "",
        condicao: req.query.condicao ? String(req.query.condicao) : "",
        sort: req.query.sort ? String(req.query.sort) : "teto_desc",
        limit: req.query.limit ? Number(req.query.limit) : 40,
        offset: req.query.offset ? Number(req.query.offset) : 0,
      });
      res.json(result);
    } catch (err) {
      res.status(400).json({
        error: err.message || "Falha ao consultar municípios IBGE.",
        code: "SUS_MUNICIPIOS_ERROR",
      });
    }
  });

  // GET /api/admin/sus/ciap2?q=&limit=20 — tabela CIAP-2 (PEC/e-SUS APS)
  router.get("/ciap2", (req, res) => {
    try {
      const items = searchCiap2(req.query.q ? String(req.query.q) : "", req.query.limit ? Number(req.query.limit) : 20);
      res.json({ items });
    } catch (err) {
      res.status(400).json({ error: err.message || "Falha ao buscar CIAP-2.", code: "SUS_CIAP2_ERROR" });
    }
  });

  router.get("/bpa-professionals", (req, res) => {
    res.set("Cache-Control", "no-store");
    if (!hasAccess(req, "gestao")) return res.status(403).json({ code: "FORBIDDEN" });
    const professionals = db.prepare(`
      SELECT id, name, cns, cbo_code AS cboCode FROM professionals
      WHERE clinic_id = ? ORDER BY active DESC, name, id
    `).all(req.clinic.id);
    return res.json({ professionals });
  });

  router.patch("/bpa-professionals/:id", (req, res) => {
    if (!hasAccess(req, "gestao")) return res.status(403).json({ code: "FORBIDDEN" });
    const input = req.body?.cns;
    const cns = normalizeCns(input);
    if (cns === null || (cns && !validCns(cns))) {
      return res.status(400).json({ error: "Informe um CNS com 15 dígitos ou deixe o campo vazio.", code: "INVALID_CNS" });
    }
    const updated = db.prepare("UPDATE professionals SET cns = ? WHERE clinic_id = ? AND id = ?")
      .run(cns, req.clinic.id, req.params.id);
    if (!updated.changes) return res.status(404).json({ error: "Profissional não encontrado.", code: "NOT_FOUND" });
    audit(db, req, "sus.professional.cns_updated", {
      userId: req.user?.id, clinicId: req.clinic.id, status: 200,
      meta: { professionalId: req.params.id, changedFields: ["cns"] },
    });
    res.set("Cache-Control", "no-store");
    return res.json({ cns });
  });

  router.get("/bpa-settings", (req, res) => {
    if (!hasAccess(req, "gestao")) return res.status(403).json({ code: "FORBIDDEN" });
    const settings = db.prepare(`
      SELECT bpa_responsible_name AS responsibleName,
             bpa_responsible_acronym AS responsibleAcronym,
             bpa_responsible_document AS responsibleDocument,
             bpa_destination_name AS destinationName,
             bpa_destination_indicator AS destinationIndicator,
             bpa_system_version AS systemVersion
        FROM clinics WHERE id = ?
    `).get(req.clinic.id);
    res.set("Cache-Control", "no-store");
    return res.json({ settings });
  });

  router.put("/bpa-settings", (req, res) => {
    if (!hasAccess(req, "gestao")) return res.status(403).json({ code: "FORBIDDEN" });
    const textField = (value, max) => {
      const text = String(value || "").trim();
      return text.length > 0 && text.length <= max && Array.from(text).every((char) => {
        const code = char.codePointAt(0) || 0;
        return code >= 32 && code <= 255;
      }) ? text : null;
    };
    const responsibleName = textField(req.body?.responsibleName, 30);
    const responsibleAcronym = textField(req.body?.responsibleAcronym, 6);
    const responsibleDocument = String(req.body?.responsibleDocument || "").replace(/\D/g, "");
    const destinationName = textField(req.body?.destinationName, 40);
    const destinationIndicator = String(req.body?.destinationIndicator || "").trim().toUpperCase();
    const systemVersion = textField(req.body?.systemVersion, 10);
    if (!responsibleName || !responsibleAcronym || ![11, 14].includes(responsibleDocument.length)
      || !destinationName || !["M", "E"].includes(destinationIndicator)
      || !systemVersion || !/^[A-Za-z0-9]+$/.test(systemVersion)) {
      return res.status(400).json({
        error: "Revise os dados do órgão responsável, documento, destino, tipo de gestão e versão do sistema.",
        code: "INVALID_BPA_SETTINGS",
      });
    }
    db.prepare(`
      UPDATE clinics SET bpa_responsible_name = ?, bpa_responsible_acronym = ?,
        bpa_responsible_document = ?, bpa_destination_name = ?,
        bpa_destination_indicator = ?, bpa_system_version = ?, updated_at = ?
      WHERE id = ?
    `).run(responsibleName, responsibleAcronym, responsibleDocument, destinationName,
      destinationIndicator, systemVersion, new Date().toISOString(), req.clinic.id);
    audit(db, req, "sus.bpa.settings_updated", {
      userId: req.user?.id, clinicId: req.clinic.id, status: 200,
      meta: { changedFields: ["responsibleName", "responsibleAcronym", "responsibleDocument", "destinationName", "destinationIndicator", "systemVersion"] },
    });
    res.set("Cache-Control", "no-store");
    return res.json({ ok: true });
  });

  // GET /api/admin/sus/export/bpa-i?competencia=AAAAMM&format=json|txt — exportação BPA-I (SIA/SUS)
  router.get("/export/bpa-i", (req, res) => {
    if (!hasAccess(req, "gestao", "profissional")) {
      return res.status(403).json({ error: "Exportação BPA-I restrita à gestão ou profissional de saúde.", code: "FORBIDDEN" });
    }
    try {
      const result = buildBpaIExport(db, req.clinic.id, {
        competencia: req.query.competencia ? String(req.query.competencia).trim() : undefined,
      });
      audit(db, req, "sus.export.bpa_i", {
        userId: req.user?.id,
        clinicId: req.clinic.id,
        status: 200,
        meta: { competencia: result.competencia, readyCount: result.summary.readyCount, pendingCount: result.summary.pendingCount },
      });
      if (String(req.query.format || "").toLowerCase() === "txt") {
        res.setHeader("Content-Type", "text/plain; charset=iso-8859-1");
        res.setHeader("Content-Disposition", `attachment; filename="BPA-I-${result.competencia}.txt"`);
        return res.send(Buffer.from(result.txt, "latin1"));
      }
      return res.json(result);
    } catch (err) {
      return res.status(400).json({ error: err.message || "Falha ao gerar BPA-I.", code: "SUS_BPAI_ERROR" });
    }
  });

  /* ---------- BPA automático (faturamento SUS para prefeitura) — só a gestão ---------- */
  ensureBpaSchema(db);
  const susOrNull = () => {
    try {
      return getSus();
    } catch {
      return null;
    }
  };
  const onlyGestao = (req, res) => {
    if (hasAccess(req, "gestao")) return true;
    res.status(403).json({ error: "O faturamento SUS é só da gestão.", code: "FORBIDDEN" });
    return false;
  };

  // GET /api/admin/sus/bpa?competencia=AAAAMM — produção do mês montada das evoluções
  router.get("/bpa", (req, res) => {
    if (!onlyGestao(req, res)) return;
    res.set("Cache-Control", "no-store");
    try {
      const comp = isCompetencia(req.query.competencia) ? String(req.query.competencia) : undefined;
      const contractId = req.query.contrato ? String(req.query.contrato) : undefined;
      const producao = buildProducao(db, req.clinic.id, comp, { susDb: susOrNull(), contractId });
      return res.json({ ...resumoProducao(db, producao), campos: CAMPOS_MAPEAVEIS });
    } catch (err) {
      return res.status(400).json({ error: err.message || "Falha ao montar a produção.", code: "BPA_ERROR" });
    }
  });

  // PUT /api/admin/sus/bpa/cnes { cnes } — CNES da clínica (7 dígitos), direto do BPA
  router.put("/bpa/cnes", (req, res) => {
    if (!onlyGestao(req, res)) return;
    const cnes = String(req.body?.cnes || "").replace(/\D/g, "");
    if (!/^\d{7}$/.test(cnes)) return res.status(400).json({ error: "O CNES tem 7 dígitos.", code: "INVALID_CNES" });
    db.prepare("UPDATE clinics SET cnes = ?, updated_at = ? WHERE id = ?").run(cnes, new Date().toISOString(), req.clinic.id);
    audit(db, req, "sus.bpa.cnes_updated", { userId: req.user?.id, clinicId: req.clinic.id, status: 200, meta: { changedFields: ["cnes"] } });
    return res.json({ cnes });
  });

  // PUT /api/admin/sus/bpa/regras/:sigtap — caráter, serviço/classificação e quantidade fixos do procedimento
  router.put("/bpa/regras/:sigtap", (req, res) => {
    if (!onlyGestao(req, res)) return;
    const out = salvarRegra(db, req.clinic.id, req.params.sigtap, req.body || {});
    if (out.error) return res.status(400).json({ error: out.error, code: "INVALID_BPA_RULE" });
    audit(db, req, "sus.bpa.rule_saved", { userId: req.user?.id, clinicId: req.clinic.id, status: 200, meta: { sigtap: req.params.sigtap } });
    return res.json(out);
  });

  // PUT /api/admin/sus/bpa/prefeituras/:id — destino do arquivo e mapeamento dos campos deste contrato
  router.put("/bpa/prefeituras/:id", (req, res) => {
    if (!onlyGestao(req, res)) return;
    const out = salvarConfigPrefeitura(db, req.clinic.id, req.params.id, req.body || {});
    if (out.error) return res.status(out.status || 400).json({ error: out.error, code: out.status === 404 ? "NOT_FOUND" : "INVALID_BPA_PREFEITURA" });
    audit(db, req, "sus.bpa.prefeitura_saved", { userId: req.user?.id, clinicId: req.clinic.id, status: 200, meta: { contractId: req.params.id } });
    return res.json(out);
  });

  // POST /api/admin/sus/bpa/fora/:noteId — tira o atendimento do lote (com motivo)
  router.post("/bpa/fora/:noteId", (req, res) => {
    if (!onlyGestao(req, res)) return;
    if (!marcarFora(db, req.clinic.id, req.params.noteId, req.body?.reason, req.user?.id)) {
      return res.status(404).json({ error: "Atendimento não encontrado.", code: "NOT_FOUND" });
    }
    audit(db, req, "sus.bpa.note_excluded", { userId: req.user?.id, clinicId: req.clinic.id, status: 200, meta: { noteId: req.params.noteId } });
    return res.json({ ok: true });
  });

  // DELETE /api/admin/sus/bpa/fora/:noteId — volta para o lote
  router.delete("/bpa/fora/:noteId", (req, res) => {
    if (!onlyGestao(req, res)) return;
    voltarAoLote(db, req.clinic.id, req.params.noteId);
    audit(db, req, "sus.bpa.note_included", { userId: req.user?.id, clinicId: req.clinic.id, status: 200, meta: { noteId: req.params.noteId } });
    return res.json({ ok: true });
  });

  // POST /api/admin/sus/bpa/remessas { competencia } — gera e guarda o arquivo (nova versão)
  router.post("/bpa/remessas", (req, res) => {
    if (!onlyGestao(req, res)) return;
    const comp = String(req.body?.competencia || "");
    if (!isCompetencia(comp)) return res.status(400).json({ error: "Competência inválida (AAAAMM).", code: "INVALID_COMPETENCIA" });
    try {
      const contractId = req.body?.contrato ? String(req.body.contrato) : undefined;
      const producao = buildProducao(db, req.clinic.id, comp, { susDb: susOrNull(), contractId });
      if (contractId && producao.prefeitura?.id !== contractId) {
        return res.status(404).json({ error: "Contrato com prefeitura não encontrado.", code: "NOT_FOUND" });
      }
      const remessa = salvarRemessa(db, req.clinic.id, producao, req.user?.id);
      audit(db, req, "sus.export.bpa_i", {
        userId: req.user?.id, clinicId: req.clinic.id, status: 201,
        meta: { competencia: comp, versao: remessa.versao, records: remessa.recordCount, contractId: producao.prefeitura?.id || null },
      });
      return res.status(201).json({ remessa });
    } catch (err) {
      return res.status(400).json({ error: err.message || "Falha ao gerar o arquivo BPA.", code: "SUS_BPAI_ERROR" });
    }
  });

  // GET /api/admin/sus/bpa/remessas/:id/arquivo — o arquivo exatamente como foi gerado (Latin-1)
  router.get("/bpa/remessas/:id/arquivo", (req, res) => {
    if (!onlyGestao(req, res)) return;
    const file = arquivoDaRemessa(db, req.clinic.id, req.params.id);
    if (!file) return res.status(404).json({ error: "Remessa não encontrada.", code: "NOT_FOUND" });
    audit(db, req, "sus.bpa.file_downloaded", { userId: req.user?.id, clinicId: req.clinic.id, status: 200, meta: { remessaId: req.params.id } });
    res.set("Cache-Control", "no-store");
    res.setHeader("Content-Type", "text/plain; charset=iso-8859-1");
    res.setHeader("Content-Disposition", `attachment; filename="${file.file_name}"`);
    return res.send(Buffer.from(file.content));
  });

  // POST /api/admin/sus/bpa/remessas/:id/enviada — marca que foi entregue à prefeitura
  router.post("/bpa/remessas/:id/enviada", (req, res) => {
    if (!onlyGestao(req, res)) return;
    if (!marcarEnviada(db, req.clinic.id, req.params.id, req.user?.id)) {
      return res.status(404).json({ error: "Remessa não encontrada ou já marcada.", code: "NOT_FOUND" });
    }
    audit(db, req, "sus.bpa.sent", { userId: req.user?.id, clinicId: req.clinic.id, status: 200, meta: { remessaId: req.params.id } });
    return res.json({ ok: true });
  });

  return router;
}
