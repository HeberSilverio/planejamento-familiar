import { describe, it, expect } from "vitest";
import { calculateEnvelopes, envelopeShare, suggestEnvelopes } from "@/lib/finance/engine";
import { limitToPct } from "@/lib/setup";
import type { MonthResult } from "@/lib/finance/types";

const month = {
  income: 4500,
  items: [
    { label: "Aluguel", amount: 960, group: "expense", source: "recurring", categoryId: "mor" },
    { label: "Mercado", amount: 1000, group: "expense", source: "transaction", categoryId: "ali" },
    { label: "Remédio", amount: 600, group: "expense", source: "transaction", categoryId: "sau" },
  ],
} as unknown as MonthResult;
const cats = [
  { id: "mor", name: "Moradia", kind: "expense", envelope_pct: 30 },
  { id: "ali", name: "Alimentação", kind: "expense", envelope_pct: 25 },
  { id: "sau", name: "Saúde", kind: "expense", envelope_pct: 5 },
];

describe("envelopes", () => {
  const env = calculateEnvelopes(month, cats);
  const by = (id: string) => env.find((e) => e.categoryId === id)!;
  it("teto = renda do mês × %", () => expect(by("mor").ceiling).toBe(1350));
  it("disponível = teto − gastos", () => expect(by("mor").available).toBe(390));
  it("acima de 85% do teto fica 'acabando'", () => expect(by("ali").status).toBe("acabando"));
  it("acima do teto fica 'estourado'", () => expect(by("sau").status).toBe("estourado"));
  it("compra de R$ 200 só cabe em Moradia", () => {
    const s = suggestEnvelopes(env, 200).filter((e) => e.fits).map((e) => e.categoryId);
    expect(s).toEqual(["mor"]);
  });
});

describe("empréstimo entre envelopes", () => {
  const m = { ...month, key: "2026-12" } as MonthResult;
  const loans = [
    { month_key: "2026-12", from_category_id: "mor", to_category_id: "sau", amount: 375 },
    { month_key: "2026-11", from_category_id: "ali", to_category_id: "sau", amount: 999 },
  ];
  const env = calculateEnvelopes(m, cats, undefined, loans);
  const by = (id: string) => env.find((e) => e.categoryId === id)!;
  it("quem recebe ganha limite e deixa de estar estourado", () => {
    expect([by("sau").ceiling, by("sau").borrowed, by("sau").limit, by("sau").available]).toEqual([225, 375, 600, 0]);
    expect(by("sau").status).not.toBe("estourado");
  });
  it("quem cede perde saldo", () => {
    expect([by("mor").lent, by("mor").available]).toEqual([375, 15]);
  });
  it("empréstimo de outro mês não conta", () => expect(by("ali").lent).toBe(0));
  it("soma usada, livre e excesso", () => {
    expect(envelopeShare([60, 35])).toEqual({ total: 95, free: 5, over: false });
    expect(envelopeShare([60, 45.5])).toEqual({ total: 105.5, free: -5.5, over: true });
    // Três terços em reais fecham a renda sem acusar excesso.
    const income = 4071.52;
    expect(envelopeShare([1357.17, 1357.17, 1357.18].map((v) => limitToPct(v, income)))).toEqual({ total: 100, free: 0, over: false });
  });
});
