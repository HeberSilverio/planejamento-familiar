/** Mantém só os dígitos de um texto. */
export function onlyDigits(value: string): string {
  return value.replace(/\D/g, "");
}

/** Celular ou telefone com DDD: (11) 90000-0000 ou (11) 3000-0000, conforme o tamanho. */
export function formatPhone(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 2) return d.length ? `(${d}` : "";
  if (d.length <= 6) return `(${d.slice(0, 2)}) ${d.slice(2)}`;
  if (d.length <= 10) return `(${d.slice(0, 2)}) ${d.slice(2, 6)}-${d.slice(6)}`;
  return `(${d.slice(0, 2)}) ${d.slice(2, 7)}-${d.slice(7)}`;
}

/** CPF: 000.000.000-00. */
export function formatCpf(value: string): string {
  const d = onlyDigits(value).slice(0, 11);
  if (d.length <= 3) return d;
  if (d.length <= 6) return `${d.slice(0, 3)}.${d.slice(3)}`;
  if (d.length <= 9) return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6)}`;
  return `${d.slice(0, 3)}.${d.slice(3, 6)}.${d.slice(6, 9)}-${d.slice(9)}`;
}

/** Valida CPF pelos dígitos verificadores (rejeita sequências iguais, como 111.111.111-11). */
export function isValidCpf(value: string): boolean {
  const d = onlyDigits(value);
  if (d.length !== 11 || /^(\d)\1{10}$/.test(d)) return false;
  for (let t = 9; t < 11; t++) {
    let sum = 0;
    for (let i = 0; i < t; i++) sum += Number(d[i]) * (t + 1 - i);
    const digit = ((sum * 10) % 11) % 10;
    if (Number(d[t]) !== digit) return false;
  }
  return true;
}

/** Dinheiro digitado da direita para a esquerda: "123456" vira "1.234,56". */
export function formatMoneyInput(value: number | null): string {
  return value == null ? "" : value.toLocaleString("pt-BR", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
}

/** Lê o que foi digitado no campo de dinheiro. Campo vazio, ou apagado até "0,0", vira null. */
export function parseMoneyInput(text: string): number | null {
  const digits = onlyDigits(text).slice(0, 12);
  if (!digits || text.trim() === "0,0") return null;
  return Number(digits) / 100;
}
