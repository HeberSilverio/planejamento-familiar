import { describe, expect, it } from "vitest";
import { firstStep, setupReady, type SetupData } from "@/lib/setup";
import { formatMoneyInput, parseMoneyInput } from "@/lib/masks";

const base: SetupData = { profile: true, members: 1, incomes: 1, accounts: 1, expenses: 1, noFixedExpenses: false };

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
    expect(firstStep(base)).toBe(5);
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
