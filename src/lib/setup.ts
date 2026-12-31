/** Regras do guia inicial: o que a família precisa ter cadastrado para o app funcionar. */

export interface SetupData {
  /** Nome e WhatsApp preenchidos. */
  profile: boolean;
  members: number;
  incomes: number;
  accounts: number;
  /** Despesas fixas, parcelas ou dívidas. */
  expenses: number;
  /** O usuário declarou que não tem despesa fixa. */
  noFixedExpenses: boolean;
  /** A família já dividiu a renda em envelopes, ou passou pela etapa. */
  envelopes: boolean;
}

export const SETUP_STEPS = ["Você", "Tripulação", "Rendas", "Contas", "Despesas fixas", "Envelopes", "Decolagem"] as const;

export function setupMissing(s: SetupData) {
  return {
    members: s.members === 0,
    incomes: s.incomes === 0,
    accounts: s.accounts === 0,
    expenses: s.expenses === 0 && !s.noFixedExpenses,
    envelopes: !s.envelopes,
  };
}

export function setupReady(s: SetupData): boolean {
  return !Object.values(setupMissing(s)).some(Boolean);
}

/** Passo em que o guia abre. Sem renda, começa pela tripulação: a renda é de alguém. */
export function firstStep(s: SetupData): number {
  const missing = setupMissing(s);
  if (!s.profile) return 0;
  if (missing.members || missing.incomes) return 1;
  if (missing.accounts) return 3;
  if (missing.expenses) return 4;
  if (missing.envelopes) return 5;
  return 6;
}

/** Categorias que o app sugere. Nunca há "Outros": cada gasto tem um nome. */
export const CATALOG = [
  { name: "Moradia", hint: "Aluguel, condomínio, financiamento", essential: true },
  { name: "Contas da casa", hint: "Energia, água, gás, internet, celular", essential: true },
  { name: "Supermercado", hint: "Mercado, feira, padaria, açougue", essential: true },
  { name: "Transporte", hint: "Combustível, ônibus, aplicativo, oficina", essential: true },
  { name: "Saúde", hint: "Farmácia, consultas, plano de saúde", essential: true },
  { name: "Restaurantes", hint: "Lanches, delivery, almoço fora", essential: false },
  { name: "Lazer", hint: "Cinema, passeios, viagens", essential: false },
  { name: "Educação", hint: "Escola, cursos, material", essential: false },
  { name: "Filhos", hint: "Fraldas, mesada, atividades", essential: false },
  { name: "Pets", hint: "Ração, veterinário, banho", essential: false },
  { name: "Assinaturas", hint: "Streaming, aplicativos", essential: false },
  { name: "Vestuário", hint: "Roupas e calçados", essential: false },
  { name: "Cuidados pessoais", hint: "Salão, higiene, academia", essential: false },
  { name: "Casa e manutenção", hint: "Móveis, consertos, utensílios", essential: false },
  { name: "Presentes e doações", hint: "Aniversários, dízimo, ajuda", essential: false },
  { name: "Impostos e tarifas", hint: "IPVA, IPTU, tarifas do banco", essential: false },
] as const;
export type CatalogName = (typeof CATALOG)[number]["name"];

/** Categorias criadas para quem ainda não tem nenhuma: só as essenciais. */
export const DEFAULT_CATEGORIES = CATALOG.filter((c) => c.essential).map((c) => c.name);

const plain = (s: string) => s.normalize("NFD").replace(/[\u0300-\u036f]/g, "").trim().toLowerCase();
/** Nome que não diz para onde o dinheiro foi. */
export const isVague = (name: string) => /^(outr[oa]s?|outr[oa]s? (gastos?|despesas?)|divers[oa]s|variad[oa]s|gera(l|is)|gastos?|despesas?|sem categoria)$/.test(plain(name));
export const VAGUE_MESSAGE = "Dê um nome específico, como “Contabilidade” ou “Aulas de música”.";

/** Parte da renda sugerida como ponto de partida. A família ajusta. */
const START: Partial<Record<CatalogName, number>> = { Supermercado: 14, Transporte: 7, "Contas da casa": 7, "Saúde": 5 };

/**
 * Limite inicial de cada envelope: cabe o que já é fixo e, com o que sobra, os essenciais.
 * Se não couber tudo, os essenciais encolhem na mesma proporção.
 */
export function suggestLimits(income: number, budget: number, rows: { name: string; fixed: number }[]): number[] {
  const wish = rows.map((r) => Math.max(0, (income * (START[r.name as CatalogName] ?? 0)) / 100 - r.fixed));
  const free = Math.max(0, budget - rows.reduce((s, r) => s + r.fixed, 0));
  const total = wish.reduce((s, v) => s + v, 0);
  const fit = total > free ? free / total : 1;
  return rows.map((r, i) => Math.round((r.fixed + Math.floor((wish[i]! * fit) / 10) * 10) * 100) / 100);
}

/** Percentual da renda guardado no envelope, com casas suficientes para voltar ao mesmo valor em reais. */
export const limitToPct = (limit: number, income: number) => (income > 0 ? Math.round((limit / income) * 1e8) / 1e6 : 0);

/** Sugestões de despesa fixa e a categoria de cada uma. */
export const FIXED_SUGGESTIONS: readonly { name: string; category: CatalogName }[] = [
  { name: "Aluguel", category: "Moradia" },
  { name: "Financiamento da casa", category: "Moradia" },
  { name: "Condomínio", category: "Moradia" },
  { name: "Energia", category: "Contas da casa" },
  { name: "Água", category: "Contas da casa" },
  { name: "Gás", category: "Contas da casa" },
  { name: "Internet", category: "Contas da casa" },
  { name: "Celular", category: "Contas da casa" },
  { name: "Escola", category: "Educação" },
  { name: "Plano de saúde", category: "Saúde" },
  { name: "Seguro do carro", category: "Transporte" },
  { name: "Streaming", category: "Assinaturas" },
];
