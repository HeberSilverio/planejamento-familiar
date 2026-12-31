import { describe, expect, it } from "vitest";
import { CATALOG, firstStep, isVague, limitToPct, setupReady, suggestLimits, type SetupData } from "@/lib/setup";
import { formatMoneyInput, parseMoneyInput } from "@/lib/masks";

const base: SetupData = { profile: true, members: 1, incomes: 1, accounts: 1, expenses: 1, noFixedExpenses: false, envelopes: true };

describe("guia inicial", () => {
  it("libera o app só com membro, renda, conta e despesa fixa", () => {
    expect(setupReady(base)).toBe(true);
    for (const k of ["members", "incomes", "accounts", "expenses"] as const) expect(setupReady({ ...base, [k]: 0 })).toBe(false);
  });
  it("aceita quem declarou não ter despesa fixa", () => {
    expect(setupReady({ ...base, expenses: 0, noFixedExpenses: true })).toBe(true);
  });
  it("abre no primeiro passo que falta", () => {
    expect(firstStep({ ...base, profile: false })).toBe(0);
    expect(firstStep({ ...base, incomes: 0 })).toBe(1);
    expect(firstStep({ ...base, accounts: 0 })).toBe(3);
    expect(firstStep({ ...base, expenses: 0 })).toBe(4);
    expect(firstStep({ ...base, envelopes: false })).toBe(5);
    expect(setupReady({ ...base, envelopes: false })).toBe(false);
    expect(firstStep(base)).toBe(6);
  });
});

describe("envelopes do guia", () => {
  it("reserva as contas fixas e sugere os essenciais dentro do que sobra", () => {
    const rows = [{ name: "Moradia", fixed: 1900 }, { name: "Contas da casa", fixed: 330 }, { name: "Supermercado", fixed: 0 }, { name: "Contabilidade", fixed: 350 }];
    expect(suggestLimits(6500, 4550, rows)).toEqual([1900, 450, 910, 350]);
    const tight = suggestLimits(6500, 2700, rows);
    expect(tight.reduce((a, b) => a + b, 0)).toBeLessThanOrEqual(2700);
    expect(suggestLimits(3000, 2100, rows)).toEqual([1900, 330, 0, 350]);
  });
  it("o percentual guardado devolve o mesmo valor em reais", () => {
    for (const [limit, income] of [[900, 6500], [333.33, 7123.45], [10, 98765]] as const) expect(Math.round(income * limitToPct(limit, income)) / 100).toBe(limit);
    expect(limitToPct(10, 0)).toBe(0);
  });
  it("não aceita categoria vaga", () => {
    expect(["Outros", "outras despesas", "Diversos", "geral", "Gastos"].every(isVague)).toBe(true);
    expect(["Contabilidade", "Outros filhos", "Geração Y"].some(isVague)).toBe(false);
    expect(CATALOG.some((c) => isVague(c.name))).toBe(false);
  });
});

describe("campo de dinheiro", () => {
  it("lê os centavos primeiro", () => {
    expect(parseMoneyInput("1234567")).toBe(12345.67);
    expect(formatMoneyInput(12345.67)).toBe("12.345,67");
  });
  it("campo apagado fica vazio, e zero é um valor", () => {
    expect(parseMoneyInput("")).toBeNull();
    expect(parseMoneyInput("0,0")).toBeNull();
    expect(parseMoneyInput("0")).toBe(0);
  });
});
