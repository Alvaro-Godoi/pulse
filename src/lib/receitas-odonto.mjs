/**
 * Modelos de prescrição e orientações mais usados no consultório odontológico.
 *
 * São pontos de partida: o cirurgião-dentista confere dose, alergias, interações e
 * condição do paciente antes de emitir (Lei nº 5.081/1966, art. 6º, II: prescrever
 * medicamentos de uso interno e externo indicados em Odontologia).
 * As doses seguem bula e protocolos usuais; a quantidade total é calculada aqui e testada.
 */

/**
 * Quantidade total de unidades para o tratamento.
 * Ex.: 1 cápsula de 8 em 8 horas por 7 dias = 1 × 3 × 7 = 21.
 * O intervalo precisa dividir o dia em tomadas inteiras (4, 6, 8, 12 ou 24 horas).
 */
export function quantidadeTratamento({ unidadesPorDose, intervaloHoras, dias }) {
  const u = Number(unidadesPorDose);
  const h = Number(intervaloHoras);
  const d = Number(dias);
  if (!(u > 0) || !Number.isInteger(h) || h <= 0 || h > 24 || 24 % h !== 0 || !Number.isInteger(d) || d <= 0) {
    throw new Error("Dose, intervalo (divisor de 24 h) e dias precisam ser válidos.");
  }
  return u * (24 / h) * d;
}

/** Quantos frascos de `frascoMl` cobrem `mlPorUso` × usos por dia × dias. */
export function frascosNecessarios({ mlPorUso, usosPorDia, dias, frascoMl }) {
  const total = Number(mlPorUso) * Number(usosPorDia) * Number(dias);
  if (!(total > 0) || !(Number(frascoMl) > 0)) throw new Error("Valores inválidos.");
  return { totalMl: total, frascos: Math.ceil(total / Number(frascoMl)) };
}

const ANTIMICROBIANO = { prescriptionType: "antimicrobiano", anvisaList: "Antimicrobiano (RDC 471/2021)" };
const SIMPLES = { prescriptionType: "simples" };

function unidadePlural(n, singular, plural) {
  return `${n} ${n === 1 ? singular : plural}`;
}

function item({ drug, concentration, form, route = "Oral", dosage, intervaloHoras, dias, unidadesPorDose = 1, unidade, unidades, frequency, duration, instructions = "", tipo }) {
  const total = intervaloHoras && dias ? quantidadeTratamento({ unidadesPorDose, intervaloHoras, dias }) : null;
  return {
    drug,
    activeIngredient: drug,
    concentration,
    pharmaceuticalForm: form,
    route,
    dosage,
    frequency: frequency ?? (intervaloHoras === 24 ? "1 vez ao dia" : `de ${intervaloHoras} em ${intervaloHoras} horas`),
    duration: duration ?? (dias ? unidadePlural(dias, "dia", "dias") : ""),
    quantity: total !== null ? unidadePlural(total, unidade, unidades) : "",
    instructions,
    ...tipo,
  };
}

export const RECEITAS_ODONTO = [
  {
    id: "amoxicilina_7d",
    grupo: "Antibióticos",
    titulo: "Amoxicilina 500 mg · 7 dias",
    itens: [
      item({ drug: "Amoxicilina", concentration: "500 mg", form: "Cápsula", dosage: "1 cápsula", intervaloHoras: 8, dias: 7, unidade: "cápsula", unidades: "cápsulas", tipo: ANTIMICROBIANO }),
    ],
  },
  {
    id: "amoxicilina_clavulanato_7d",
    grupo: "Antibióticos",
    titulo: "Amoxicilina + clavulanato 875/125 mg · 7 dias",
    itens: [
      item({ drug: "Amoxicilina + clavulanato de potássio", concentration: "875 mg + 125 mg", form: "Comprimido", dosage: "1 comprimido", intervaloHoras: 12, dias: 7, unidade: "comprimido", unidades: "comprimidos", instructions: "Tomar no início de uma refeição.", tipo: ANTIMICROBIANO }),
    ],
  },
  {
    id: "azitromicina_3d",
    grupo: "Antibióticos",
    titulo: "Azitromicina 500 mg · 3 dias (alérgicos à penicilina)",
    itens: [
      item({ drug: "Azitromicina", concentration: "500 mg", form: "Comprimido", dosage: "1 comprimido", intervaloHoras: 24, dias: 3, unidade: "comprimido", unidades: "comprimidos", tipo: ANTIMICROBIANO }),
    ],
  },
  {
    id: "profilaxia_endocardite",
    grupo: "Antibióticos",
    titulo: "Profilaxia antibiótica · amoxicilina 2 g dose única",
    nota: "Indicada só para pacientes de alto risco de endocardite (AHA 2021). Alérgicos à penicilina: azitromicina 500 mg.",
    itens: [
      {
        drug: "Amoxicilina",
        activeIngredient: "Amoxicilina",
        concentration: "500 mg",
        pharmaceuticalForm: "Cápsula",
        route: "Oral",
        dosage: "4 cápsulas (2 g) de uma vez",
        frequency: "dose única, 30 a 60 minutos antes do procedimento",
        duration: "",
        quantity: "4 cápsulas",
        instructions: "",
        ...ANTIMICROBIANO,
      },
    ],
  },
  {
    id: "dipirona",
    grupo: "Dor",
    titulo: "Dipirona 500 mg · se dor, até 3 dias",
    itens: [
      item({ drug: "Dipirona monoidratada", concentration: "500 mg", form: "Comprimido", dosage: "1 comprimido", intervaloHoras: 6, dias: 3, unidade: "comprimido", unidades: "comprimidos", duration: "até 3 dias", instructions: "Somente se houver dor.", tipo: SIMPLES }),
    ],
  },
  {
    id: "paracetamol",
    grupo: "Dor",
    titulo: "Paracetamol 750 mg · se dor, até 3 dias",
    itens: [
      item({ drug: "Paracetamol", concentration: "750 mg", form: "Comprimido", dosage: "1 comprimido", intervaloHoras: 6, dias: 3, unidade: "comprimido", unidades: "comprimidos", duration: "até 3 dias", instructions: "Somente se houver dor. Não passar de 4 comprimidos por dia.", tipo: SIMPLES }),
    ],
  },
  {
    id: "ibuprofeno_3d",
    grupo: "Anti-inflamatórios",
    titulo: "Ibuprofeno 600 mg · 3 dias",
    itens: [
      item({ drug: "Ibuprofeno", concentration: "600 mg", form: "Comprimido", dosage: "1 comprimido", intervaloHoras: 8, dias: 3, unidade: "comprimido", unidades: "comprimidos", instructions: "Tomar após as refeições.", tipo: SIMPLES }),
    ],
  },
  {
    id: "nimesulida_3d",
    grupo: "Anti-inflamatórios",
    titulo: "Nimesulida 100 mg · 3 dias",
    itens: [
      item({ drug: "Nimesulida", concentration: "100 mg", form: "Comprimido", dosage: "1 comprimido", intervaloHoras: 12, dias: 3, unidade: "comprimido", unidades: "comprimidos", instructions: "Tomar após as refeições.", tipo: SIMPLES }),
    ],
  },
  {
    id: "dexametasona_preop",
    grupo: "Anti-inflamatórios",
    titulo: "Dexametasona 4 mg · pré-operatório (dose única)",
    itens: [
      {
        drug: "Dexametasona",
        activeIngredient: "Dexametasona",
        concentration: "4 mg",
        pharmaceuticalForm: "Comprimido",
        route: "Oral",
        dosage: "2 comprimidos (8 mg) de uma vez",
        frequency: "dose única, 1 hora antes da cirurgia",
        duration: "",
        quantity: "2 comprimidos",
        instructions: "",
        ...SIMPLES,
      },
    ],
  },
  {
    id: "clorexidina_7d",
    grupo: "Bochechos",
    titulo: "Clorexidina 0,12% · bochecho 7 dias",
    itens: [
      {
        drug: "Digluconato de clorexidina",
        activeIngredient: "Digluconato de clorexidina",
        concentration: "0,12%",
        pharmaceuticalForm: "Solução para bochecho",
        route: "Bucal (bochecho)",
        dosage: "15 mL, bochechar por 30 segundos",
        frequency: "2 vezes ao dia, após a escovação",
        duration: "7 dias",
        quantity: `${frascosNecessarios({ mlPorUso: 15, usosPorDia: 2, dias: 7, frascoMl: 250 }).frascos} frasco de 250 mL`,
        instructions: "Não engolir. Não enxaguar a boca com água logo depois. Pode manchar os dentes temporariamente.",
        ...SIMPLES,
      },
    ],
  },
];

/** Orientações impressas para o paciente levar para casa. */
export const ORIENTACOES_ODONTO = [
  {
    id: "pos_exodontia",
    titulo: "Pós-operatório de extração / cirurgia",
    texto: [
      "Morda a gaze por 30 minutos sem trocar.",
      "Nas primeiras 24 horas: não bochechar, não cuspir com força e não usar canudo.",
      "Compressa de gelo no rosto, do lado operado, por 20 minutos com pausa de 20 minutos, no primeiro dia.",
      "Comer alimentos frios ou mornos e pastosos nos primeiros dias; evitar alimentos quentes e duros.",
      "Não fumar e não ingerir bebida alcoólica enquanto cicatriza.",
      "Dormir com a cabeça mais alta na primeira noite.",
      "Escovar os outros dentes normalmente, com cuidado perto da cirurgia.",
      "Evitar esforço físico por 2 a 3 dias.",
      "Procure a clínica se houver sangramento que não para com a gaze, febre, inchaço que piora depois do 3º dia ou dor forte que não passa com o remédio.",
    ].join("\n"),
  },
  {
    id: "pos_raspagem",
    titulo: "Após raspagem / tratamento de gengiva",
    texto: [
      "É normal a gengiva ficar sensível e sangrar um pouco nos primeiros dias.",
      "Pode haver sensibilidade ao frio; ela costuma diminuir em algumas semanas.",
      "Escovar com escova macia após as refeições e usar fio dental ou escova interdental todos os dias.",
      "Evitar fumar: o cigarro atrapalha a cicatrização da gengiva.",
      "Volte para a reavaliação e para a manutenção no prazo combinado.",
    ].join("\n"),
  },
  {
    id: "pos_clareamento",
    titulo: "Durante o clareamento",
    texto: [
      "Evitar alimentos e bebidas com corante (café, chá preto, vinho, refrigerante de cola, açaí, beterraba) enquanto durar o clareamento.",
      "Sensibilidade nos dentes pode acontecer; avise a clínica se ficar forte.",
      "Use a moldeira e o gel só como foi orientado.",
    ].join("\n"),
  },
  {
    id: "pos_restauracao",
    titulo: "Após restauração ou anestesia",
    texto: [
      "Enquanto a boca estiver dormente, não mastigar e não comer alimentos quentes: dá para morder a língua ou a bochecha sem perceber.",
      "Se a mordida ficar alta ou a restauração incomodar, entre em contato para o ajuste.",
    ].join("\n"),
  },
];

/** Hint de sigilo e base legal do atestado do cirurgião-dentista. */
export const ATESTADO_ODONTO_BASE_LEGAL =
  "Emitido por cirurgião-dentista nos termos do art. 6º, III, da Lei nº 5.081/1966.";
