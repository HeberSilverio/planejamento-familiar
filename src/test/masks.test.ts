import { describe, expect, it } from "vitest";
import { formatCpf, formatPhone, isValidCpf } from "@/lib/masks";

describe("máscaras", () => {
  it("formata celular com DDD (10 e 11 dígitos)", () => {
    expect(formatPhone("11")).toBe("(11");
    expect(formatPhone("1130004000")).toBe("(11) 3000-4000");
    expect(formatPhone("11900001234")).toBe("(11) 90000-1234");
    expect(formatPhone("(11) 90000-1234 extra 99")).toBe("(11) 90000-1234");
  });

  it("formata CPF progressivamente", () => {
    expect(formatCpf("5299")).toBe("529.9");
    expect(formatCpf("52998224725")).toBe("529.982.247-25");
    expect(formatCpf("529.982.247-25999")).toBe("529.982.247-25");
  });

  it("valida CPF pelos dígitos verificadores", () => {
    expect(isValidCpf("529.982.247-25")).toBe(true);
    expect(isValidCpf("529.982.247-26")).toBe(false);
    expect(isValidCpf("111.111.111-11")).toBe(false);
    expect(isValidCpf("1234")).toBe(false);
  });
});
