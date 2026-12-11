/**
 * Periograma: cálculos do exame periodontal completo (6 sítios por dente).
 *
 * Usado no navegador (tela do periograma) e no servidor (resumo gravado e testes),
 * então fica em JavaScript puro, sem dependência.
 *
 * Convenções (as mesmas que aparecem na tela):
 * - PS (profundidade de sondagem), em mm, da margem gengival ao fundo da bolsa.
 * - Recessão (REC), em mm, da junção cemento-esmalte (JCE) até a margem gengival.
 *   Positiva quando a margem está abaixo da JCE (raiz exposta).
 *   Negativa quando a margem está acima da JCE (o normal na gengiva saudável, ou aumento gengival).
 *   Zero quando a margem está na JCE.
 *   Em branco quer dizer "não medida": aí o NIC daquele sítio não é calculado. Tratar o vazio
 *   como 0 faria toda gengiva saudável (PS 2 mm, margem acima da JCE) parecer perda de inserção.
 * - NIC (nível de inserção clínica) = PS + REC. Só existe onde há PS e REC.
 * - Sítios: DV, V, MV (vestibular) e DL, L, ML (lingual ou palatina).
 *   M e D são os sítios interproximais; V e L, os sítios livres.
 *
 * Diagnóstico segue a Classificação AAP/EFP de 2017:
 * - Caso de periodontite (Tonetti, Greenwell & Kornman, 2018): NIC interproximal
 *   detectável (>= 1 mm) em >= 2 dentes não adjacentes, ou NIC vestibular/lingual >= 3 mm
 *   com PS > 3 mm em >= 2 dentes.
 * - Estágio: gravidade pela maior NIC interproximal (1–2 mm I, 3–4 mm II, >= 5 mm III/IV),
 *   perda dentária por periodontite e fatores de complexidade.
 * - Grau: perda óssea (%) ÷ idade, ou progressão direta em 5 anos, com tabagismo e diabetes.
 * - Saúde e gengivite (Chapple et al., 2018): sangramento < 10% com PS <= 3 mm é saúde;
 *   >= 10% é gengivite (localizada 10–30%, generalizada > 30%).
 *
 * O resultado é uma sugestão para o cirurgião-dentista: perda de inserção por causa
 * não periodontal (trauma, cárie cervical, fratura, lesão endodôntica, extração de terceiro
 * molar) não entra no critério, e só o exame clínico e radiográfico separa isso.
 */

export const SITE_KEYS = ["DV", "V", "MV", "DL", "L", "ML"];
export const INTERPROXIMAL_SITES = ["DV", "MV", "DL", "ML"];
export const FREE_SITES = ["V", "L"];

/** Arcadas na ordem em que os dentes ficam lado a lado (FDI, dentição permanente). */
export const UPPER_ARCH = ["18", "17", "16", "15", "14", "13", "12", "11", "21", "22", "23", "24", "25", "26", "27", "28"];
export const LOWER_ARCH = ["48", "47", "46", "45", "44", "43", "42", "41", "31", "32", "33", "34", "35", "36", "37", "38"];
export const PERMANENT_TEETH = [...UPPER_ARCH, ...LOWER_ARCH];

const PS_MAX = 20;
const REC_MIN = -10;
const REC_MAX = 20;

export const DISCLAIMER =
  "Sugestão calculada pela Classificação AAP/EFP 2017. Confirme com exame clínico e radiográfico: perda de inserção por causa não periodontal não deve entrar no diagnóstico.";

function round(n, places) {
  const f = 10 ** places;
  return Math.round((n + Number.EPSILON) * f) / f;
}

function pct(part, total) {
  if (!total) return null;
  return round((part / total) * 100, 1);
}

function intOrNull(v, min, max) {
  if (v === "" || v === null || v === undefined || typeof v === "boolean") return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || !Number.isInteger(n) || n < min || n > max) return null;
  return n;
}

function numOrNull(v, min, max) {
  if (v === "" || v === null || v === undefined || typeof v === "boolean") return null;
  const n = Number(String(v).replace(",", "."));
  if (!Number.isFinite(n) || n < min || n > max) return null;
  return n;
}

/** Dente com furca a examinar e por onde se entra: molares superiores (V, M e D por palatina), inferiores (V e L), primeiros pré-molares superiores (M e D). */
export function furcationSitesFor(tooth) {
  const t = String(tooth);
  const q = t[0];
  const n = t[1];
  if ((q === "1" || q === "2") && (n === "6" || n === "7" || n === "8")) return ["V", "M", "D"];
  if ((q === "3" || q === "4") && (n === "6" || n === "7" || n === "8")) return ["V", "L"];
  if ((q === "1" || q === "2") && n === "4") return ["M", "D"];
  return [];
}

export function isUpper(tooth) {
  return tooth[0] === "1" || tooth[0] === "2";
}

export function isMolar(tooth) {
  return ["6", "7", "8"].includes(String(tooth)[1]);
}

export function isIncisor(tooth) {
  return ["1", "2"].includes(String(tooth)[1]);
}

/** Dentes lado a lado na arcada (11 e 21 também são vizinhos). */
export function areAdjacent(a, b) {
  for (const arch of [UPPER_ARCH, LOWER_ARCH]) {
    const ia = arch.indexOf(String(a));
    const ib = arch.indexOf(String(b));
    if (ia >= 0 && ib >= 0) return Math.abs(ia - ib) === 1;
  }
  return false;
}

/** Há pelo menos dois dentes, nesta lista, que não são vizinhos? */
export function hasNonAdjacentPair(teeth) {
  for (let i = 0; i < teeth.length; i++) {
    for (let j = i + 1; j < teeth.length; j++) {
      if (!areAdjacent(teeth[i], teeth[j])) return true;
    }
  }
  return false;
}

/**
 * Limpa o que veio da tela ou da API: só dentes FDI permanentes, números inteiros em mm
 * dentro de faixas possíveis, mobilidade 0–3 e furca 0–3 nos dentes que têm furca.
 */
export function sanitizePeriograma(raw) {
  const src = raw && typeof raw === "object" ? raw : {};
  const teethIn = src.teeth && typeof src.teeth === "object" ? src.teeth : {};
  const teeth = {};
  for (const tooth of PERMANENT_TEETH) {
    const t = teethIn[tooth];
    if (!t || typeof t !== "object") continue;
    const out = {};
    if (t.ausente === true) out.ausente = true;
    if (t.implante === true && !out.ausente) out.implante = true;
    const mob = intOrNull(t.mobilidade, 0, 3);
    if (mob !== null && !out.ausente) out.mobilidade = mob;
    const furcaSites = furcationSitesFor(tooth);
    if (furcaSites.length && t.furca && typeof t.furca === "object" && !out.ausente && !out.implante) {
      const furca = {};
      for (const s of furcaSites) {
        const g = intOrNull(t.furca[s], 0, 3);
        if (g !== null) furca[s] = g;
      }
      if (Object.keys(furca).length) out.furca = furca;
    }
    if (!out.ausente && t.sites && typeof t.sites === "object") {
      const sites = {};
      for (const k of SITE_KEYS) {
        const s = t.sites[k];
        if (!s || typeof s !== "object") continue;
        const site = {};
        const ps = intOrNull(s.ps, 0, PS_MAX);
        const rec = intOrNull(s.rec, REC_MIN, REC_MAX);
        if (ps !== null) site.ps = ps;
        if (rec !== null) site.rec = rec;
        if (s.ss === true) site.ss = true;
        if (s.sup === true) site.sup = true;
        if (s.placa === true) site.placa = true;
        if (Object.keys(site).length) sites[k] = site;
      }
      if (Object.keys(sites).length) out.sites = sites;
    }
    const nota = typeof t.nota === "string" ? t.nota.trim().slice(0, 200) : "";
    if (nota) out.nota = nota;
    if (Object.keys(out).length) teeth[tooth] = out;
  }
  const out = { teeth };
  if (src.placaAvaliada === true) out.placaAvaliada = true;
  const perdas = intOrNull(src.perdasPorPeriodontite, 0, 32);
  if (perdas !== null) out.perdasPorPeriodontite = perdas;
  const perdaOssea = numOrNull(src.perdaOsseaPct, 0, 100);
  if (perdaOssea !== null) out.perdaOsseaPct = round(perdaOssea, 1);
  const idade = intOrNull(src.idade, 1, 120);
  if (idade !== null) out.idade = idade;
  const progressao = numOrNull(src.progressaoNic5anos, 0, 20);
  if (progressao !== null) out.progressaoNic5anos = round(progressao, 1);
  const cig = intOrNull(src.cigarrosDia, 0, 200);
  if (cig !== null) out.cigarrosDia = cig;
  if (src.diabetes === true) out.diabetes = true;
  const hba1c = numOrNull(src.hba1c, 3, 20);
  if (hba1c !== null && out.diabetes) out.hba1c = round(hba1c, 1);
  if (src.historicoPeriodontite === true) out.historicoPeriodontite = true;
  if (src.reabilitacaoComplexa === true) out.reabilitacaoComplexa = true;
  const obs = typeof src.observacoes === "string" ? src.observacoes.trim().slice(0, 2000) : "";
  if (obs) out.observacoes = obs;
  return out;
}

/** NIC do sítio = PS + recessão. Sem PS ou sem recessão medida, não há NIC. */
export function siteNic(site) {
  if (!site || typeof site.ps !== "number" || typeof site.rec !== "number") return null;
  return site.ps + site.rec;
}

/** Resumo de um dente: maiores medidas, sangramento e furca. */
export function toothSummary(toothData) {
  const t = toothData || {};
  const sites = t.sites || {};
  let maxPs = null;
  let maxNic = null;
  let maxNicInter = null;
  let avaliados = 0;
  let ss = 0;
  let sup = 0;
  let placa = 0;
  const livreNic3Ps4 = [];
  for (const k of SITE_KEYS) {
    const s = sites[k];
    if (!s) continue;
    if (s.placa) placa++;
    if (typeof s.ps !== "number") continue;
    avaliados++;
    if (s.ss) ss++;
    if (s.sup) sup++;
    const nic = siteNic(s);
    maxPs = maxPs === null ? s.ps : Math.max(maxPs, s.ps);
    if (nic === null) continue;
    maxNic = maxNic === null ? nic : Math.max(maxNic, nic);
    if (INTERPROXIMAL_SITES.includes(k)) maxNicInter = maxNicInter === null ? nic : Math.max(maxNicInter, nic);
    if (FREE_SITES.includes(k) && nic >= 3 && s.ps > 3) livreNic3Ps4.push(k);
  }
  const furcaValues = Object.values(t.furca || {});
  return {
    avaliados,
    maxPs,
    maxNic,
    maxNicInter,
    ss,
    sup,
    placa,
    furcaMax: furcaValues.length ? Math.max(...furcaValues) : null,
    mobilidade: typeof t.mobilidade === "number" ? t.mobilidade : null,
    livreNic3Ps4: livreNic3Ps4.length > 0,
  };
}

const ROMAN = ["", "I", "II", "III", "IV"];

/**
 * Calcula todos os índices e a sugestão diagnóstica.
 * Entrada: periograma (passa por sanitizePeriograma).
 */
export function summarizePeriograma(raw) {
  const data = sanitizePeriograma(raw);
  const teeth = data.teeth;
  const presentes = [];
  const ausentes = [];
  const implantes = [];
  const perTooth = {};
  for (const tooth of PERMANENT_TEETH) {
    const t = teeth[tooth];
    if (t?.ausente) {
      ausentes.push(tooth);
      continue;
    }
    if (t?.implante) {
      implantes.push(tooth);
      perTooth[tooth] = toothSummary(t);
      continue;
    }
    presentes.push(tooth);
    perTooth[tooth] = toothSummary(t);
  }

  // Índices por sítio, só dentes naturais (implante fica à parte).
  let sitios = 0;
  let somaPs = 0;
  let somaNic = 0;
  let sitiosNic = 0;
  let semRec = 0;
  let ps4SemRec = 0;
  let ss = 0;
  let sup = 0;
  let ps4 = 0;
  let ps5 = 0;
  let ps6 = 0;
  let bolsasSangrantes = 0; // PS >= 4 com sangramento
  let placa = 0;
  let maxPs = null;
  for (const tooth of presentes) {
    const sites = teeth[tooth]?.sites || {};
    for (const k of SITE_KEYS) {
      const s = sites[k];
      if (s?.placa) placa++;
      if (!s || typeof s.ps !== "number") continue;
      sitios++;
      somaPs += s.ps;
      const nic = siteNic(s);
      if (nic === null) {
        semRec++;
        if (s.ps >= 4) ps4SemRec++;
      } else {
        sitiosNic++;
        somaNic += nic;
      }
      if (s.ss) ss++;
      if (s.sup) sup++;
      if (s.ps >= 4) ps4++;
      if (s.ps >= 5) ps5++;
      if (s.ps >= 6) ps6++;
      if (s.ps >= 4 && s.ss) bolsasSangrantes++;
      maxPs = maxPs === null ? s.ps : Math.max(maxPs, s.ps);
    }
  }
  const dentesAvaliados = presentes.filter((t) => perTooth[t].avaliados > 0);
  const completo = presentes.length > 0 && presentes.every((t) => perTooth[t].avaliados === SITE_KEYS.length);

  const indices = {
    dentesPresentes: presentes.length,
    dentesAusentes: ausentes.length,
    implantes: implantes.length,
    dentesAvaliados: dentesAvaliados.length,
    sitiosAvaliados: sitios,
    completo,
    psMedia: sitios ? round(somaPs / sitios, 2) : null,
    nicMedia: sitiosNic ? round(somaNic / sitiosNic, 2) : null,
    sitiosComNic: sitiosNic,
    sitiosSemRecessao: semRec,
    ps4SemRecessao: ps4SemRec,
    psMax: maxPs,
    sangramentoSitios: ss,
    sangramentoPct: pct(ss, sitios),
    supuracaoSitios: sup,
    ps4Sitios: ps4,
    ps4Pct: pct(ps4, sitios),
    ps5Sitios: ps5,
    ps6Sitios: ps6,
    bolsasSangrantes,
    // Placa: sobre todos os sítios dos dentes presentes, e só se a placa foi avaliada.
    placaSitios: data.placaAvaliada ? placa : null,
    placaPct: data.placaAvaliada ? pct(placa, presentes.length * SITE_KEYS.length) : null,
  };

  const diagnostico = diagnose(data, presentes, perTooth, indices);

  const implantesResumo = implantes.map((tooth) => ({
    dente: tooth,
    psMax: perTooth[tooth].maxPs,
    sangramento: perTooth[tooth].ss,
    supuracao: perTooth[tooth].sup,
  }));

  return { indices, diagnostico, dentes: perTooth, implantes: implantesResumo, aviso: DISCLAIMER };
}

function diagnose(data, presentes, perTooth, indices) {
  const razoes = [];
  if (indices.sitiosAvaliados === 0) {
    return { categoria: "incompleto", titulo: "Sem medidas", razoes: ["Registre a profundidade de sondagem para calcular."], estagio: null, grau: null, extensao: null, estado: null };
  }

  if (!indices.completo) {
    const faltam = presentes.length - indices.dentesAvaliados;
    razoes.push(
      `Exame incompleto: ${indices.sitiosAvaliados} de ${presentes.length * SITE_KEYS.length} sítios medidos${faltam > 0 ? ` (${faltam} dente${faltam === 1 ? "" : "s"} sem medida)` : ""}. Os percentuais valem só para o que foi medido.`,
    );
  }

  const comNicInter = presentes.filter((t) => (perTooth[t].maxNicInter ?? 0) >= 1);
  const comLivre = presentes.filter((t) => perTooth[t].livreNic3Ps4);
  const criterioInter = comNicInter.length >= 2 && hasNonAdjacentPair(comNicInter);
  const criterioLivre = comLivre.length >= 2;
  const caso = criterioInter || criterioLivre;

  const bop = indices.sangramentoPct ?? 0;
  const psMax = indices.psMax ?? 0;

  if (!caso) {
    if (indices.ps4SemRecessao > 0) {
      razoes.push(
        `${indices.ps4SemRecessao} sítio(s) com bolsa de 4 mm ou mais estão sem margem gengival registrada: sem ela não dá para medir a perda de inserção nem fechar o diagnóstico de periodontite.`,
      );
    }
    if (comNicInter.length === 1 || comNicInter.length >= 2) {
      razoes.push(
        comNicInter.length === 1
          ? `Perda de inserção interproximal só no dente ${comNicInter[0]}: o critério de periodontite pede 2 ou mais dentes não vizinhos.`
          : `Perda de inserção interproximal só em dentes vizinhos (${comNicInter.join(", ")}): o critério pede dentes não vizinhos.`,
      );
      razoes.push("Avalie causa local (trauma, cárie cervical, extração de terceiro molar, lesão endodôntica).");
    }
    if (psMax >= 4 && indices.ps4SemRecessao === 0) {
      razoes.push(`Há bolsa de ${psMax} mm sem perda de inserção que feche o critério: pode ser pseudobolsa por aumento gengival.`);
    }
    if (bop >= 10) {
      const extensao = bop > 30 ? "generalizada" : "localizada";
      razoes.unshift(`${String(bop).replace(".", ",")}% dos sítios sangram à sondagem (gengivite a partir de 10%; generalizada acima de 30%).`);
      return {
        categoria: "gengivite",
        titulo: `Gengivite ${extensao}`,
        razoes,
        estagio: null,
        grau: null,
        extensao,
        estado: null,
      };
    }
    razoes.unshift(`${String(bop).replace(".", ",")}% dos sítios sangram (abaixo de 10%).`);
    const saude = psMax <= 3 && comNicInter.length === 0;
    return {
      categoria: saude ? "saude" : "observar",
      titulo: saude ? "Saúde periodontal" : "Sem critério de periodontite",
      razoes,
      estagio: null,
      grau: null,
      extensao: null,
      estado: null,
    };
  }

  // ------------------------------------------------------------------ Periodontite: estágio
  if (criterioInter) razoes.push(`Perda de inserção interproximal em ${comNicInter.length} dentes não todos vizinhos.`);
  if (criterioLivre) razoes.push(`Perda de inserção vestibular/lingual de 3 mm ou mais, com bolsa acima de 3 mm, em ${comLivre.length} dentes.`);

  const nicInterMax = Math.max(0, ...presentes.map((t) => perTooth[t].maxNicInter ?? 0));
  let porGravidade = nicInterMax >= 5 ? 3 : nicInterMax >= 3 ? 2 : 1;
  razoes.push(`Maior perda de inserção interproximal: ${nicInterMax} mm (estágio ${ROMAN[porGravidade]} pela gravidade).`);
  let estagio = porGravidade;

  const perdas = data.perdasPorPeriodontite ?? 0;
  if (perdas >= 5) {
    estagio = 4;
    razoes.push(`${perdas} dentes perdidos por periodontite (5 ou mais: estágio IV).`);
  } else if (perdas >= 1 && estagio < 3) {
    estagio = 3;
    razoes.push(`${perdas} dente(s) perdido(s) por periodontite: estágio III no mínimo.`);
  }

  const furcaMax = Math.max(0, ...presentes.map((t) => perTooth[t].furcaMax ?? 0));
  const complexIII = [];
  if (psMax >= 6) complexIII.push(`bolsa de ${psMax} mm`);
  if (furcaMax >= 2) complexIII.push(`furca grau ${ROMAN[furcaMax]}`);
  if (complexIII.length && estagio < 3) {
    estagio = 3;
    razoes.push(`Complexidade (${complexIII.join(" e ")}) eleva para estágio III.`);
  }

  // Estágio IV por complexidade só quando a gravidade já é de III/IV (NIC interproximal >= 5 mm).
  const mobMax = Math.max(0, ...presentes.map((t) => perTooth[t].mobilidade ?? 0));
  const complexIV = [];
  if (mobMax >= 2) complexIV.push(`mobilidade grau ${mobMax}`);
  if (presentes.length < 20) complexIV.push(`${presentes.length} dentes naturais (menos de 20)`);
  if (data.reabilitacaoComplexa) complexIV.push("necessidade de reabilitação complexa");
  if (complexIV.length && porGravidade >= 3 && estagio < 4) {
    estagio = 4;
    razoes.push(`Complexidade de estágio IV: ${complexIV.join(", ")}.`);
  }

  // ------------------------------------------------------------------ Extensão
  const limiar = porGravidade >= 3 ? 5 : porGravidade === 2 ? 3 : 1;
  // Extensão sobre os dentes medidos (num exame parcial, dente sem medida não conta como saudável).
  const medidos = presentes.filter((t) => perTooth[t].avaliados > 0);
  const envolvidos = medidos.filter((t) => (perTooth[t].maxNicInter ?? 0) >= limiar);
  const envolvidosPct = pct(envolvidos.length, medidos.length) ?? 0;
  let extensao = envolvidosPct < 30 ? "localizada" : "generalizada";
  // Padrão molar-incisivo: só primeiros molares e incisivos envolvidos (com os dois tipos presentes).
  const primeiroMolar = (t) => String(t)[1] === "6";
  if (envolvidos.length && envolvidos.every((t) => primeiroMolar(t) || isIncisor(t)) && envolvidos.some(primeiroMolar) && envolvidos.some(isIncisor)) {
    extensao = "padrão molar-incisivo";
  }
  razoes.push(
    `${envolvidos.length} de ${medidos.length} dentes medidos (${String(envolvidosPct).replace(".", ",")}%) com perda interproximal de ${limiar} mm ou mais: ${extensao} (localizada abaixo de 30%).`,
  );

  const grau = gradePeriodontitis(data);

  // ------------------------------------------------------------------ Estado atual (estável x instável)
  let estado;
  if (psMax >= 5 || indices.bolsasSangrantes > 0) estado = "instavel";
  else if (bop >= 10) estado = "inflamacao_gengival";
  else estado = "estavel";

  return {
    categoria: "periodontite",
    titulo: `Periodontite estágio ${ROMAN[estagio]}${grau ? `, grau ${grau.grau}` : ""}, ${extensao}`,
    razoes,
    estagio,
    estagioRomano: ROMAN[estagio],
    grau,
    extensao,
    dentesEnvolvidos: envolvidos,
    estado,
  };
}

/**
 * Grau da periodontite (A, B ou C).
 * Base: progressão direta da NIC em 5 anos (sem perda A, < 2 mm B, >= 2 mm C) ou, sem ela,
 * perda óssea % ÷ idade (< 0,25 A; 0,25 a 1,0 B; > 1,0 C). Sem nenhum dos dois, B por padrão.
 * Fatores de risco só sobem o grau: fumo (< 10 cigarros/dia B, >= 10 C), diabetes (HbA1c < 7% B, >= 7% C).
 */
export function gradePeriodontitis(raw) {
  const d = raw || {};
  const letras = ["A", "B", "C"];
  const razoes = [];
  let base = 1;
  let fonte = "padrao";
  if (typeof d.progressaoNic5anos === "number") {
    base = d.progressaoNic5anos === 0 ? 0 : d.progressaoNic5anos < 2 ? 1 : 2;
    fonte = "progressao";
    razoes.push(`Progressão de ${String(d.progressaoNic5anos).replace(".", ",")} mm em 5 anos (grau ${letras[base]}).`);
  } else if (typeof d.perdaOsseaPct === "number" && typeof d.idade === "number" && d.idade > 0) {
    const exata = d.perdaOsseaPct / d.idade;
    const razao = round(exata, 2);
    base = exata < 0.25 ? 0 : exata <= 1 ? 1 : 2;
    fonte = "perda_ossea_idade";
    razoes.push(`Perda óssea ${String(d.perdaOsseaPct).replace(".", ",")}% ÷ ${d.idade} anos = ${String(razao).replace(".", ",")} (grau ${letras[base]}).`);
  } else {
    razoes.push("Sem radiografia (% de perda óssea) nem progressão medida: grau B por padrão.");
  }
  let grau = base;
  if (typeof d.cigarrosDia === "number" && d.cigarrosDia > 0) {
    const g = d.cigarrosDia >= 10 ? 2 : 1;
    if (g > grau) razoes.push(`Fuma ${d.cigarrosDia} cigarros/dia: sobe para grau ${letras[g]}.`);
    grau = Math.max(grau, g);
  }
  if (d.diabetes) {
    const g = typeof d.hba1c === "number" && d.hba1c >= 7 ? 2 : 1;
    if (g > grau) razoes.push(`Diabetes${typeof d.hba1c === "number" ? ` com HbA1c ${String(d.hba1c).replace(".", ",")}%` : ""}: sobe para grau ${letras[g]}.`);
    grau = Math.max(grau, g);
  }
  return { grau: letras[grau], fonte, razoes };
}

/** Diferença entre dois exames (o anterior e o atual), para a evolução do tratamento. */
export function comparePeriogramas(anteriorRaw, atualRaw) {
  const a = summarizePeriograma(anteriorRaw).indices;
  const b = summarizePeriograma(atualRaw).indices;
  const delta = (x, y, places) => (x === null || y === null ? null : round(y - x, places));
  return {
    psMedia: delta(a.psMedia, b.psMedia, 2),
    nicMedia: delta(a.nicMedia, b.nicMedia, 2),
    sangramentoPct: delta(a.sangramentoPct, b.sangramentoPct, 1),
    ps4Sitios: delta(a.ps4Sitios, b.ps4Sitios, 0),
    bolsasSangrantes: delta(a.bolsasSangrantes, b.bolsasSangrantes, 0),
    placaPct: delta(a.placaPct, b.placaPct, 1),
  };
}

/** Intervalo de manutenção sugerido (meses) para os lembretes de retorno. */
export function suggestedRecallMonths(summary) {
  const d = summary?.diagnostico;
  if (!d) return null;
  // Terapia periodontal de suporte costuma ser a cada 3 meses; os demais ficam no padrão de 6.
  if (d.categoria === "periodontite") return 3;
  if (d.categoria === "incompleto") return null;
  return 6;
}
