import { useState, type ChangeEvent, type ComponentProps } from "react";
import { Input } from "@/components/ui/input";
import { formatMoneyInput, parseMoneyInput } from "@/lib/masks";

type Props = Omit<ComponentProps<typeof Input>, "value" | "onChange" | "type"> & {
  value: number | null;
  onChange: (v: number | null) => void;
  /** Mostra o botão que torna o valor negativo. */
  allowNegative?: boolean;
  /** Número grande, para o campo principal da tela. */
  big?: boolean;
};

/** Campo de dinheiro: os centavos entram primeiro, como em app de banco. */
export function MoneyInput({ value, onChange, allowNegative = false, big = false, ...props }: Props) {
  const [negative, setNegative] = useState((value ?? 0) < 0);
  const shared = {
    ...props,
    inputMode: "numeric" as const,
    autoComplete: "off",
    placeholder: props.placeholder ?? "0,00",
    value: formatMoneyInput(value == null ? null : Math.abs(value)),
    onChange: (e: ChangeEvent<HTMLInputElement>) => {
      const v = parseMoneyInput(e.target.value);
      onChange(v != null && negative ? -v : v);
    },
  };
  const input = big ? <input {...shared} className="amount" /> : <Input {...shared} />;
  if (!allowNegative) return input;
  return (
    <div className="flex items-center gap-2">
      <div className="flex-1">{input}</div>
      <button type="button" className="chip press" aria-pressed={negative}
        onClick={() => { setNegative(!negative); if (value) onChange(-value); }}>Negativo</button>
    </div>
  );
}
