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
}

export const SETUP_STEPS = ["Você", "Tripulação", "Rendas", "Contas", "Despesas fixas", "Decolagem"] as const;

export function setupMissing(s: SetupData) {
  return {
    members: s.members === 0,
    incomes: s.incomes === 0,
    accounts: s.accounts === 0,
    expenses: s.expenses === 0 && !s.noFixedExpenses,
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
  return 5;
}

/** Categorias criadas para quem ainda não tem nenhuma. */
export const DEFAULT_CATEGORIES = [
  "Moradia", "Contas da casa", "Supermercado", "Transporte", "Saúde", "Educação", "Lazer", "Restaurantes", "Assinaturas", "Outros",
] as const;

/** Sugestões de despesa fixa e a categoria de cada uma. */
export const FIXED_SUGGESTIONS: readonly { name: string; category: (typeof DEFAULT_CATEGORIES)[number] }[] = [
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
