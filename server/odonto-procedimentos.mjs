/**
 * Tabela de procedimentos odontológicos do Pulso.
 *
 * O catálogo é uma lista de partida: a clínica escolhe o que faz, define o PRÓPRIO preço
 * e tudo vira serviço da clínica (tabela `services`). O catálogo não traz preço nenhum,
 * de propósito: preço de referência inventado ou copiado de operadora engana a clínica.
 *
 * Código TUSS (Terminologia Unificada da Saúde Suplementar, ANS, tabela 22):
 * só preenchemos o código quando ele aparece com a MESMA descrição em pelo menos duas
 * destas tabelas públicas, conferidas em 11/12/2026:
 *   M = Plan-Assiste MPU, lista de procedimentos odontológicos 2025
 *   U = Uniodonto, tabela sem coparticipação 2026-2027 (convênio Senac SC)
 *   C = Conab, tabela referencial de odontologia 2025 (MG)
 *   S = Senado Federal (SIS), tabela de odontologia v3 (só as consultas, que o documento confirma)
 * Quando as fontes discordam ou só uma traz o código, o campo fica VAZIO e a clínica
 * pode preencher com o código que o convênio dela usa. Isso não substitui a tabela
 * oficial da ANS: antes de faturar convênio, confira na tabela TUSS vigente.
 */

/** Grupos na ordem em que aparecem na tela. */
export const ODONTO_GRUPOS = [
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

/** Unidade de cobrança: como o preço se multiplica no orçamento. */
export const ODONTO_UNIDADES = {
  procedimento: "por procedimento",
  dente: "por dente",
  sextante: "por sextante",
  arcada: "por arcada",
  boca: "boca toda",
  sessao: "por sessão",
  segmento: "por segmento",
  raiz: "por raiz",
  peca: "por peça",
  unidade: "por unidade",
};

const g = ODONTO_GRUPOS;

/**
 * key: identificador estável (não muda entre versões; é o que liga o serviço da clínica ao catálogo).
 * tuss: "" quando não há confirmação em duas fontes. fontes: siglas das tabelas acima.
 * min: sugestão de tempo na agenda (a clínica ajusta). retorno: dias até chamar de volta.
 */
export const ODONTO_CATALOGO = Object.freeze([
  // Consultas e diagnóstico
  { key: "consulta-inicial", nome: "Consulta odontológica inicial (avaliação)", grupo: g[0], unidade: "procedimento", tuss: "81000065", fontes: "MUC", min: 40, retorno: 180 },
  { key: "consulta", nome: "Consulta odontológica", grupo: g[0], unidade: "procedimento", tuss: "81000030", fontes: "US", min: 30, retorno: 180 },
  { key: "consulta-urgencia", nome: "Consulta odontológica de urgência", grupo: g[0], unidade: "procedimento", tuss: "81000049", fontes: "MUC", min: 30, retorno: 30 },
  { key: "diagnostico-planejamento", nome: "Diagnóstico e planejamento do tratamento", grupo: g[0], unidade: "procedimento", tuss: "81000189", fontes: "US", min: 40, retorno: 180 },
  { key: "condicionamento", nome: "Condicionamento em odontologia (adaptação do paciente)", grupo: g[0], unidade: "sessao", tuss: "81000014", fontes: "MUC", min: 30, retorno: 30 },

  // Radiologia
  { key: "rx-periapical", nome: "Radiografia periapical", grupo: g[1], unidade: "unidade", tuss: "81000421", fontes: "MUC", min: 10, retorno: 365 },
  { key: "rx-interproximal", nome: "Radiografia interproximal (bite-wing)", grupo: g[1], unidade: "unidade", tuss: "81000375", fontes: "MUC", min: 10, retorno: 365 },
  { key: "rx-oclusal", nome: "Radiografia oclusal", grupo: g[1], unidade: "unidade", tuss: "81000383", fontes: "MC", min: 10, retorno: 365 },
  { key: "rx-panoramica", nome: "Radiografia panorâmica (ortopantomografia)", grupo: g[1], unidade: "procedimento", tuss: "81000405", fontes: "MUC", min: 15, retorno: 365 },
  { key: "rx-atm", nome: "Radiografia da ATM", grupo: g[1], unidade: "procedimento", tuss: "81000340", fontes: "MC", min: 15, retorno: 365 },
  { key: "rx-mao-punho", nome: "Radiografia de mão e punho (carpal)", grupo: g[1], unidade: "procedimento", tuss: "81000367", fontes: "MC", min: 15, retorno: 365 },
  { key: "telerradiografia", nome: "Telerradiografia", grupo: g[1], unidade: "procedimento", tuss: "81000472", fontes: "MC", min: 15, retorno: 365 },
  { key: "telerradiografia-tracado", nome: "Telerradiografia com traçado cefalométrico", grupo: g[1], unidade: "procedimento", tuss: "81000480", fontes: "MC", min: 15, retorno: 365 },
  { key: "modelos-ortodonticos", nome: "Modelos ortodônticos (par)", grupo: g[1], unidade: "procedimento", tuss: "81000308", fontes: "MC", min: 20, retorno: 365 },
  { key: "fotografia", nome: "Fotografia intraoral/extraoral", grupo: g[1], unidade: "unidade", tuss: "81000278", fontes: "MC", min: 10, retorno: 365 },
  { key: "tomografia-cone-beam", nome: "Tomografia computadorizada de feixe cônico", grupo: g[1], unidade: "procedimento", tuss: "", fontes: "", min: 20, retorno: 365 },
  { key: "escaneamento-intraoral", nome: "Escaneamento intraoral digital", grupo: g[1], unidade: "procedimento", tuss: "", fontes: "", min: 20, retorno: 365 },

  // Prevenção
  { key: "profilaxia", nome: "Profilaxia e polimento coronário (limpeza)", grupo: g[2], unidade: "boca", tuss: "84000198", fontes: "UC", min: 40, retorno: 180 },
  { key: "fluor-topico", nome: "Aplicação tópica de flúor", grupo: g[2], unidade: "arcada", tuss: "84000090", fontes: "UC", min: 15, retorno: 180 },
  { key: "verniz-fluoretado", nome: "Aplicação tópica de verniz fluoretado", grupo: g[2], unidade: "boca", tuss: "84000112", fontes: "MU", min: 15, retorno: 180 },
  { key: "selante", nome: "Selante de fóssulas e fissuras", grupo: g[2], unidade: "dente", tuss: "84000074", fontes: "MUC", min: 15, retorno: 365 },
  { key: "selante-invasivo", nome: "Selante, técnica invasiva", grupo: g[2], unidade: "dente", tuss: "84000058", fontes: "MUC", min: 20, retorno: 365 },
  { key: "cariostatico", nome: "Aplicação de cariostático", grupo: g[2], unidade: "boca", tuss: "84000031", fontes: "MUC", min: 15, retorno: 90 },
  { key: "controle-biofilme", nome: "Controle de biofilme (placa bacteriana)", grupo: g[2], unidade: "sessao", tuss: "84000163", fontes: "MUC", min: 30, retorno: 180 },
  { key: "remineralizacao", nome: "Remineralização (fluorterapia)", grupo: g[2], unidade: "procedimento", tuss: "84000201", fontes: "MUC", min: 20, retorno: 180 },
  { key: "atividade-educativa", nome: "Orientação de higiene e saúde bucal", grupo: g[2], unidade: "sessao", tuss: "84000139", fontes: "UC", min: 20, retorno: 180 },

  // Dentística
  { key: "resina-1f", nome: "Restauração em resina composta, 1 face", grupo: g[3], unidade: "dente", tuss: "85100196", fontes: "MUC", min: 40, retorno: 365 },
  { key: "resina-2f", nome: "Restauração em resina composta, 2 faces", grupo: g[3], unidade: "dente", tuss: "85100200", fontes: "MUC", min: 50, retorno: 365 },
  { key: "resina-3f", nome: "Restauração em resina composta, 3 faces", grupo: g[3], unidade: "dente", tuss: "85100218", fontes: "MUC", min: 60, retorno: 365 },
  { key: "resina-4f", nome: "Restauração em resina composta, 4 faces ou ângulo", grupo: g[3], unidade: "dente", tuss: "85100226", fontes: "MU", min: 60, retorno: 365 },
  { key: "amalgama-1f", nome: "Restauração em amálgama, 1 face", grupo: g[3], unidade: "dente", tuss: "85100099", fontes: "MUC", min: 30, retorno: 365 },
  { key: "amalgama-2f", nome: "Restauração em amálgama, 2 faces", grupo: g[3], unidade: "dente", tuss: "85100102", fontes: "MUC", min: 40, retorno: 365 },
  { key: "amalgama-3f", nome: "Restauração em amálgama, 3 faces", grupo: g[3], unidade: "dente", tuss: "85100110", fontes: "MUC", min: 45, retorno: 365 },
  { key: "amalgama-4f", nome: "Restauração em amálgama, 4 faces", grupo: g[3], unidade: "dente", tuss: "85100129", fontes: "MUC", min: 50, retorno: 365 },
  { key: "ionomero-1f", nome: "Restauração em ionômero de vidro, 1 face", grupo: g[3], unidade: "dente", tuss: "85100137", fontes: "UC", min: 30, retorno: 365 },
  { key: "ionomero-4f", nome: "Restauração em ionômero de vidro, até 4 faces", grupo: g[3], unidade: "dente", tuss: "85100161", fontes: "MU", min: 40, retorno: 365 },
  { key: "restauracao-temporaria", nome: "Restauração temporária / tratamento expectante", grupo: g[3], unidade: "dente", tuss: "85200085", fontes: "MU", min: 20, retorno: 30 },
  { key: "faceta-direta-resina", nome: "Faceta direta em resina composta", grupo: g[3], unidade: "dente", tuss: "85100064", fontes: "MUC", min: 60, retorno: 365 },
  { key: "nucleo-preenchimento", nome: "Núcleo de preenchimento (ionômero ou resina)", grupo: g[3], unidade: "dente", tuss: "85400211", fontes: "MUC", min: 30, retorno: 365 },
  { key: "colagem-fragmento", nome: "Colagem de fragmento dentário", grupo: g[3], unidade: "dente", tuss: "85100048", fontes: "MU", min: 40, retorno: 180 },
  { key: "dessensibilizacao", nome: "Dessensibilização dentária", grupo: g[3], unidade: "segmento", tuss: "85300012", fontes: "MUC", min: 20, retorno: 180 },
  { key: "ajuste-oclusal", nome: "Ajuste oclusal por desgaste seletivo", grupo: g[3], unidade: "sessao", tuss: "85400025", fontes: "MU", min: 30, retorno: 180 },
  { key: "microabrasao", nome: "Microabrasão do esmalte (fluorose)", grupo: g[3], unidade: "dente", tuss: "", fontes: "", min: 30, retorno: 365 },

  // Endodontia
  { key: "capeamento-pulpar", nome: "Capeamento pulpar direto", grupo: g[4], unidade: "dente", tuss: "85100013", fontes: "MUC", min: 30, retorno: 90 },
  { key: "pulpotomia", nome: "Pulpotomia", grupo: g[4], unidade: "dente", tuss: "85200042", fontes: "MUC", min: 40, retorno: 90 },
  { key: "pulpectomia", nome: "Pulpectomia", grupo: g[4], unidade: "dente", tuss: "", fontes: "", min: 40, retorno: 30 },
  { key: "endo-uni", nome: "Tratamento de canal, unirradicular", grupo: g[4], unidade: "dente", tuss: "85200166", fontes: "MUC", min: 60, retorno: 180 },
  { key: "endo-bi", nome: "Tratamento de canal, birradicular", grupo: g[4], unidade: "dente", tuss: "85200140", fontes: "MUC", min: 90, retorno: 180 },
  { key: "endo-multi", nome: "Tratamento de canal, multirradicular (molar)", grupo: g[4], unidade: "dente", tuss: "85200158", fontes: "MUC", min: 120, retorno: 180 },
  { key: "retratamento-uni", nome: "Retratamento de canal, unirradicular", grupo: g[4], unidade: "dente", tuss: "85200115", fontes: "MUC", min: 90, retorno: 180 },
  { key: "retratamento-bi", nome: "Retratamento de canal, birradicular", grupo: g[4], unidade: "dente", tuss: "85200093", fontes: "MUC", min: 90, retorno: 180 },
  { key: "retratamento-multi", nome: "Retratamento de canal, multirradicular", grupo: g[4], unidade: "dente", tuss: "85200107", fontes: "MUC", min: 120, retorno: 180 },
  { key: "endo-rizogenese", nome: "Tratamento de canal com rizogênese incompleta", grupo: g[4], unidade: "sessao", tuss: "85200131", fontes: "MU", min: 60, retorno: 90 },
  { key: "perfuracao-endodontica", nome: "Tratamento de perfuração endodôntica", grupo: g[4], unidade: "dente", tuss: "85200123", fontes: "MUC", min: 60, retorno: 180 },
  { key: "curativo-demora", nome: "Curativo de demora em endodontia", grupo: g[4], unidade: "sessao", tuss: "85100056", fontes: "MU", min: 30, retorno: 15 },
  { key: "remocao-corpo-estranho-canal", nome: "Remoção de corpo estranho do canal", grupo: g[4], unidade: "dente", tuss: "85200050", fontes: "MU", min: 60, retorno: 180 },
  { key: "remocao-nucleo", nome: "Remoção de núcleo intrarradicular", grupo: g[4], unidade: "dente", tuss: "85200077", fontes: "MUC", min: 45, retorno: 180 },
  { key: "preparo-nucleo", nome: "Preparo para núcleo intrarradicular", grupo: g[4], unidade: "dente", tuss: "85200026", fontes: "MC", min: 30, retorno: 180 },
  { key: "clareamento-desvitalizado", nome: "Clareamento de dente desvitalizado", grupo: g[4], unidade: "dente", tuss: "85200018", fontes: "MC", min: 40, retorno: 365 },

  // Periodontia
  { key: "raspagem-supra", nome: "Raspagem supragengival", grupo: g[5], unidade: "sextante", tuss: "85300047", fontes: "UC", min: 20, retorno: 180 },
  { key: "raspagem-sub", nome: "Raspagem subgengival e alisamento radicular", grupo: g[5], unidade: "sextante", tuss: "85300039", fontes: "UC", min: 30, retorno: 90 },
  { key: "manutencao-periodontal", nome: "Manutenção periodontal", grupo: g[5], unidade: "sessao", tuss: "", fontes: "", min: 45, retorno: 90 },
  { key: "abscesso-periodontal", nome: "Tratamento de abscesso periodontal agudo", grupo: g[5], unidade: "dente", tuss: "85300063", fontes: "MUC", min: 30, retorno: 30 },
  { key: "gengivite-necrosante", nome: "Tratamento de gengivite necrosante aguda (GNA)", grupo: g[5], unidade: "boca", tuss: "85300071", fontes: "MUC", min: 40, retorno: 30 },
  { key: "imobilizacao-permanente", nome: "Imobilização dentária (contenção) em dentes permanentes", grupo: g[5], unidade: "segmento", tuss: "85300020", fontes: "MUC", min: 40, retorno: 90 },
  { key: "gengivectomia", nome: "Gengivectomia", grupo: g[5], unidade: "segmento", tuss: "82000921", fontes: "MUC", min: 45, retorno: 90 },
  { key: "gengivoplastia", nome: "Gengivoplastia", grupo: g[5], unidade: "segmento", tuss: "", fontes: "", min: 45, retorno: 90 },
  { key: "cirurgia-periodontal-retalho", nome: "Cirurgia periodontal a retalho", grupo: g[5], unidade: "segmento", tuss: "82000417", fontes: "UC", min: 60, retorno: 90 },
  { key: "aumento-coroa-clinica", nome: "Aumento de coroa clínica", grupo: g[5], unidade: "dente", tuss: "82000212", fontes: "MUC", min: 60, retorno: 90 },
  { key: "cunha-proximal", nome: "Cunha proximal", grupo: g[5], unidade: "dente", tuss: "82000557", fontes: "MUC", min: 45, retorno: 90 },
  { key: "enxerto-gengival-livre", nome: "Enxerto gengival livre", grupo: g[5], unidade: "dente", tuss: "82000662", fontes: "MU", min: 90, retorno: 90 },
  { key: "enxerto-conjuntivo", nome: "Enxerto de tecido conjuntivo subepitelial", grupo: g[5], unidade: "dente", tuss: "82000646", fontes: "MC", min: 90, retorno: 90 },

  // Cirurgia
  { key: "exodontia-simples", nome: "Extração simples de dente permanente", grupo: g[6], unidade: "dente", tuss: "82000875", fontes: "MU", min: 40, retorno: 30 },
  { key: "exodontia-retalho", nome: "Extração a retalho", grupo: g[6], unidade: "dente", tuss: "82000816", fontes: "MUC", min: 60, retorno: 30 },
  { key: "exodontia-raiz-residual", nome: "Extração de raiz residual", grupo: g[6], unidade: "raiz", tuss: "82000859", fontes: "MUC", min: 40, retorno: 30 },
  { key: "exodontia-incluso", nome: "Remoção de dente incluso/impactado (ex.: siso)", grupo: g[6], unidade: "dente", tuss: "82001286", fontes: "MUC", min: 90, retorno: 30 },
  { key: "exodontia-semi-incluso", nome: "Remoção de dente semi-incluso/impactado", grupo: g[6], unidade: "dente", tuss: "", fontes: "", min: 75, retorno: 30 },
  { key: "exodontia-indicacao-orto", nome: "Extração por indicação ortodôntica/protética", grupo: g[6], unidade: "dente", tuss: "82000832", fontes: "UC", min: 40, retorno: 30 },
  { key: "alveoloplastia", nome: "Alveoloplastia", grupo: g[6], unidade: "segmento", tuss: "82000034", fontes: "MUC", min: 45, retorno: 30 },
  { key: "apicetomia-uni", nome: "Apicetomia unirradicular com obturação retrógrada", grupo: g[6], unidade: "dente", tuss: "82000174", fontes: "MUC", min: 60, retorno: 90 },
  { key: "apicetomia-bi", nome: "Apicetomia birradicular com obturação retrógrada", grupo: g[6], unidade: "dente", tuss: "82000077", fontes: "MUC", min: 75, retorno: 90 },
  { key: "apicetomia-multi", nome: "Apicetomia multirradicular com obturação retrógrada", grupo: g[6], unidade: "dente", tuss: "82000158", fontes: "MUC", min: 90, retorno: 90 },
  { key: "frenulectomia-labial", nome: "Frenectomia labial", grupo: g[6], unidade: "procedimento", tuss: "82000883", fontes: "MUC", min: 40, retorno: 30 },
  { key: "frenulectomia-lingual", nome: "Frenectomia lingual", grupo: g[6], unidade: "procedimento", tuss: "82000891", fontes: "MU", min: 40, retorno: 30 },
  { key: "bridectomia", nome: "Bridectomia", grupo: g[6], unidade: "arcada", tuss: "82000298", fontes: "MUC", min: 40, retorno: 30 },
  { key: "ulotomia", nome: "Ulotomia", grupo: g[6], unidade: "dente", tuss: "82001715", fontes: "MUC", min: 30, retorno: 30 },
  { key: "ulectomia", nome: "Ulectomia", grupo: g[6], unidade: "dente", tuss: "82001707", fontes: "MU", min: 30, retorno: 30 },
  { key: "biopsia-boca", nome: "Biópsia de boca", grupo: g[6], unidade: "procedimento", tuss: "82000239", fontes: "MC", min: 40, retorno: 15 },
  { key: "drenagem-abscesso-intraoral", nome: "Incisão e drenagem intraoral de abscesso", grupo: g[6], unidade: "procedimento", tuss: "82001030", fontes: "MUC", min: 30, retorno: 7 },
  { key: "exerese-cisto", nome: "Remoção (exérese) de cisto odontológico", grupo: g[6], unidade: "procedimento", tuss: "82000786", fontes: "MUC", min: 60, retorno: 30 },
  { key: "exerese-mucocele", nome: "Remoção (exérese) de mucocele", grupo: g[6], unidade: "procedimento", tuss: "82000794", fontes: "MU", min: 40, retorno: 30 },
  { key: "reimplante", nome: "Reimplante dentário com contenção", grupo: g[6], unidade: "dente", tuss: "82001251", fontes: "MUC", min: 60, retorno: 15 },
  { key: "tracionamento-cirurgico", nome: "Tracionamento cirúrgico com finalidade ortodôntica", grupo: g[6], unidade: "dente", tuss: "82001502", fontes: "MC", min: 60, retorno: 30 },
  { key: "controle-pos-operatorio", nome: "Controle pós-operatório", grupo: g[6], unidade: "sessao", tuss: "82000506", fontes: "UC", min: 20, retorno: 180 },
  { key: "tratamento-alveolite", nome: "Tratamento de alveolite", grupo: g[6], unidade: "procedimento", tuss: "", fontes: "", min: 30, retorno: 7 },

  // Prótese
  { key: "planejamento-protese", nome: "Planejamento em prótese (modelos de estudo)", grupo: g[7], unidade: "procedimento", tuss: "85400599", fontes: "MU", min: 40, retorno: 180 },
  { key: "enceramento-diagnostico", nome: "Enceramento diagnóstico", grupo: g[7], unidade: "dente", tuss: "81000243", fontes: "MU", min: 30, retorno: 180 },
  { key: "coroa-provisoria-pino", nome: "Coroa provisória com pino", grupo: g[7], unidade: "dente", tuss: "85400076", fontes: "UC", min: 45, retorno: 90 },
  { key: "coroa-provisoria", nome: "Coroa provisória sem pino", grupo: g[7], unidade: "dente", tuss: "85400084", fontes: "UC", min: 40, retorno: 90 },
  { key: "reembasamento-coroa-provisoria", nome: "Reembasamento de coroa provisória", grupo: g[7], unidade: "dente", tuss: "85400475", fontes: "MUC", min: 30, retorno: 90 },
  { key: "coroa-metalica", nome: "Coroa total metálica", grupo: g[7], unidade: "dente", tuss: "85400149", fontes: "MUC", min: 60, retorno: 365 },
  { key: "coroa-metaloceramica", nome: "Coroa metalocerâmica", grupo: g[7], unidade: "dente", tuss: "", fontes: "", min: 60, retorno: 365 },
  { key: "coroa-ceramica-pura", nome: "Coroa total em cerâmica pura (metal free)", grupo: g[7], unidade: "dente", tuss: "", fontes: "", min: 60, retorno: 365 },
  { key: "faceta-ceramica", nome: "Faceta em cerâmica (laminado)", grupo: g[7], unidade: "dente", tuss: "85400181", fontes: "MC", min: 60, retorno: 365 },
  { key: "inlay-ceramica", nome: "Restauração indireta em cerâmica pura (inlay)", grupo: g[7], unidade: "dente", tuss: "85400513", fontes: "MC", min: 60, retorno: 365 },
  { key: "onlay-ceramica", nome: "Restauração indireta em cerâmica pura (onlay)", grupo: g[7], unidade: "dente", tuss: "", fontes: "", min: 60, retorno: 365 },
  { key: "restauracao-metalica-fundida", nome: "Restauração metálica fundida (RMF)", grupo: g[7], unidade: "dente", tuss: "85400556", fontes: "MUC", min: 60, retorno: 365 },
  { key: "nucleo-metalico-fundido", nome: "Núcleo metálico fundido", grupo: g[7], unidade: "dente", tuss: "85400220", fontes: "MUC", min: 45, retorno: 365 },
  { key: "pino-pre-fabricado", nome: "Pino pré-fabricado (fibra de vidro ou metálico)", grupo: g[7], unidade: "dente", tuss: "85400262", fontes: "MUC", min: 45, retorno: 365 },
  { key: "ppr-provisoria", nome: "Prótese parcial removível provisória (acrílico)", grupo: g[7], unidade: "arcada", tuss: "85400394", fontes: "MC", min: 60, retorno: 180 },
  { key: "ppr-grampos", nome: "Prótese parcial removível com grampos (PPR)", grupo: g[7], unidade: "arcada", tuss: "85400386", fontes: "MC", min: 60, retorno: 180 },
  { key: "protese-total", nome: "Prótese total (dentadura)", grupo: g[7], unidade: "arcada", tuss: "85400408", fontes: "MC", min: 60, retorno: 180 },
  { key: "protese-total-imediata", nome: "Prótese total imediata", grupo: g[7], unidade: "arcada", tuss: "85400416", fontes: "MC", min: 60, retorno: 90 },
  { key: "reembasamento-protese-imediato", nome: "Reembasamento de prótese total ou parcial (em consultório)", grupo: g[7], unidade: "arcada", tuss: "85400483", fontes: "MC", min: 40, retorno: 180 },
  { key: "recimentacao", nome: "Recimentação de trabalho protético", grupo: g[7], unidade: "dente", tuss: "85400467", fontes: "MUC", min: 30, retorno: 365 },
  { key: "remocao-trabalho-protetico", nome: "Remoção de trabalho protético", grupo: g[7], unidade: "dente", tuss: "85400505", fontes: "MUC", min: 30, retorno: 90 },
  { key: "placa-oclusal", nome: "Placa oclusal (miorrelaxante / bruxismo)", grupo: g[7], unidade: "arcada", tuss: "", fontes: "", min: 40, retorno: 180 },

  // Implantodontia (operadoras de plano odontológico em geral não cobrem; sem TUSS confirmado)
  { key: "implante", nome: "Implante dentário osseointegrado (cirurgia)", grupo: g[8], unidade: "peca", tuss: "", fontes: "", min: 90, retorno: 90 },
  { key: "coroa-sobre-implante", nome: "Coroa sobre implante", grupo: g[8], unidade: "peca", tuss: "", fontes: "", min: 60, retorno: 365 },
  { key: "protocolo-implantes", nome: "Prótese protocolo sobre implantes", grupo: g[8], unidade: "arcada", tuss: "", fontes: "", min: 120, retorno: 180 },
  { key: "enxerto-osseo", nome: "Enxerto ósseo", grupo: g[8], unidade: "procedimento", tuss: "", fontes: "", min: 90, retorno: 90 },
  { key: "levantamento-seio", nome: "Levantamento de seio maxilar", grupo: g[8], unidade: "procedimento", tuss: "", fontes: "", min: 120, retorno: 90 },
  { key: "manutencao-protocolo", nome: "Manutenção de prótese sobre implante", grupo: g[8], unidade: "sessao", tuss: "", fontes: "", min: 45, retorno: 180 },

  // Ortodontia
  { key: "documentacao-ortodontica", nome: "Documentação ortodôntica", grupo: g[9], unidade: "procedimento", tuss: "", fontes: "", min: 40, retorno: 365 },
  { key: "aparelho-fixo-instalacao", nome: "Instalação de aparelho ortodôntico fixo", grupo: g[9], unidade: "arcada", tuss: "", fontes: "", min: 90, retorno: 30 },
  { key: "aparelho-fixo-manutencao", nome: "Manutenção de aparelho ortodôntico fixo", grupo: g[9], unidade: "sessao", tuss: "", fontes: "", min: 30, retorno: 30 },
  { key: "aparelho-removivel", nome: "Aparelho ortodôntico removível", grupo: g[9], unidade: "peca", tuss: "", fontes: "", min: 40, retorno: 30 },
  { key: "alinhadores", nome: "Tratamento com alinhadores transparentes", grupo: g[9], unidade: "procedimento", tuss: "", fontes: "", min: 45, retorno: 45 },
  { key: "contencao-ortodontica", nome: "Contenção ortodôntica", grupo: g[9], unidade: "arcada", tuss: "", fontes: "", min: 40, retorno: 180 },

  // Odontopediatria
  { key: "exodontia-deciduo", nome: "Extração de dente decíduo (de leite)", grupo: g[10], unidade: "dente", tuss: "83000089", fontes: "MUC", min: 30, retorno: 90 },
  { key: "endo-deciduo", nome: "Tratamento de canal em dente decíduo", grupo: g[10], unidade: "dente", tuss: "83000151", fontes: "MUC", min: 45, retorno: 90 },
  { key: "coroa-aco-deciduo", nome: "Coroa de aço em dente decíduo", grupo: g[10], unidade: "dente", tuss: "83000046", fontes: "MUC", min: 40, retorno: 180 },
  { key: "mantenedor-espaco", nome: "Mantenedor de espaço", grupo: g[10], unidade: "peca", tuss: "", fontes: "", min: 40, retorno: 90 },

  // Estética
  { key: "clareamento-consultorio", nome: "Clareamento dental em consultório", grupo: g[11], unidade: "sessao", tuss: "", fontes: "", min: 60, retorno: 365 },
  { key: "clareamento-caseiro", nome: "Clareamento dental caseiro (moldeiras e gel)", grupo: g[11], unidade: "procedimento", tuss: "", fontes: "", min: 30, retorno: 365 },
  { key: "lente-contato-dental", nome: "Lente de contato dental (laminado ultrafino)", grupo: g[11], unidade: "dente", tuss: "", fontes: "", min: 60, retorno: 365 },
]);

const BY_KEY = new Map(ODONTO_CATALOGO.map((p) => [p.key, p]));

export function procedimentoOdonto(key) {
  return BY_KEY.get(String(key || "")) || null;
}

/** Categoria do serviço (campo `category`) usada pela agenda/site. */
export function categoriaDoGrupo(grupo) {
  if (grupo === "Consultas e diagnóstico") return "Consulta";
  if (grupo === "Radiologia") return "Exame";
  return "Procedimento";
}

/** TUSS: 8 dígitos. Vazio desliga. Lança erro 400 para formato errado. */
export function limparTuss(raw) {
  const code = String(raw ?? "").replace(/\D/g, "");
  if (!code) return "";
  if (code.length !== 8) {
    throw Object.assign(new Error("O código TUSS tem 8 dígitos."), { status: 400, code: "INVALID_TUSS" });
  }
  return code;
}

export function limparUnidade(raw, fallback = "procedimento") {
  const u = String(raw ?? "").trim();
  return Object.prototype.hasOwnProperty.call(ODONTO_UNIDADES, u) ? u : fallback;
}

export function limparGrupo(raw, fallback = "") {
  const v = String(raw ?? "").trim();
  return ODONTO_GRUPOS.includes(v) ? v : fallback;
}

// ---------------------------------------------------------------------------
// Reajuste de preços. Tudo em centavos inteiros e percentual em centésimos de ponto
// (basis points) para não depender de ponto flutuante: 7,5% = 750 bp.

/** "7,5" | "7.5" | 7.5 -> 750. Aceita de -90% a +500%. Lança erro 400 fora disso. */
export function percentualParaBp(raw) {
  const s = String(raw ?? "").trim().replace(",", ".");
  if (!/^-?\d{1,3}(\.\d{1,2})?$/.test(s)) {
    throw Object.assign(new Error("Informe o percentual com até 2 casas decimais, por exemplo 7,5."), { status: 400, code: "INVALID_PERCENT" });
  }
  const neg = s.startsWith("-");
  const [int, frac = ""] = s.replace("-", "").split(".");
  const bp = Number(int) * 100 + Number((frac + "00").slice(0, 2));
  const signed = neg ? -bp : bp;
  if (signed < -9000 || signed > 50000) {
    throw Object.assign(new Error("O reajuste precisa ficar entre -90% e +500%."), { status: 400, code: "PERCENT_OUT_OF_RANGE" });
  }
  return signed;
}

/** Divisão inteira com arredondamento "meio para cima" (no valor absoluto), para inteiros >= 0. */
function divRound(num, den) {
  const q = Math.floor(num / den);
  const r = num - q * den;
  return r * 2 >= den ? q + 1 : q;
}

export const ARREDONDAMENTOS = { centavo: 1, real: 100, cinco: 500, dez: 1000 };

/**
 * Novo preço em centavos: preço × (1 + bp/10000), arredondado ao centavo (meio para cima)
 * e depois ao passo escolhido (R$ 1, R$ 5 ou R$ 10, também meio para cima).
 * Nunca fica negativo. Preço zero continua zero.
 */
export function reajustarCentavos(cents, bp, arredondar = "centavo") {
  const c = Math.round(Number(cents));
  if (!Number.isSafeInteger(c) || c < 0) throw new Error("preço inválido");
  if (!Number.isInteger(bp)) throw new Error("percentual inválido");
  const passo = ARREDONDAMENTOS[arredondar] || 1;
  const fator = 10000 + bp; // >= 1000 pelo limite de -90%
  const exato = divRound(c * fator, 10000);
  if (passo === 1) return exato;
  return divRound(exato, passo) * passo;
}

/**
 * Campos odontológicos do serviço vindos do formulário. undefined = não mexer (na edição).
 * Grupo fora da lista vira "" (serviço sem grupo); unidade fora da lista vira "procedimento".
 */
export function camposOdontoDoServico(body = {}, existing = null) {
  const tussCode = body.tussCode === undefined ? existing?.tuss_code || "" : limparTuss(body.tussCode);
  const billingUnit =
    body.billingUnit === undefined ? existing?.billing_unit || "procedimento" : limparUnidade(body.billingUnit);
  const odontoGroup = body.odontoGroup === undefined ? existing?.odonto_group || "" : limparGrupo(body.odontoGroup);
  return { tussCode, billingUnit, odontoGroup };
}
