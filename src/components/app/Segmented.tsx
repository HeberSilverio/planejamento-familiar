import { useLayoutEffect, useRef, useState } from "react";

export type Option = { value: string; label: string };

/** Escolha única em linha, com indicador que desliza até a opção. */
export function Segmented({ options, value, onChange, label }: { options: readonly Option[]; value: string; onChange: (v: string) => void; label: string }) {
  const box = useRef<HTMLDivElement>(null);
  const [ind, setInd] = useState({ x: 0, w: 0 });
  useLayoutEffect(() => {
    const el = box.current;
    if (!el) return;
    const measure = () => {
      const on = el.querySelector<HTMLElement>('[aria-pressed="true"]');
      if (on) setInd({ x: on.offsetLeft, w: on.offsetWidth });
    };
    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    return () => ro.disconnect();
  }, [value, options]);
  return (
    <div className="seg" role="group" aria-label={label} ref={box}>
      <i style={{ transform: `translateX(${ind.x}px)`, width: ind.w }} />
      {options.map((o) => (
        <button key={o.value} type="button" aria-pressed={o.value === value} onClick={() => onChange(o.value)}>{o.label}</button>
      ))}
    </div>
  );
}

/** Escolha única em botões. `clearable` permite desmarcar. */
export function Chips({ options, value, onChange, label, clearable }: { options: readonly Option[]; value: string; onChange: (v: string) => void; label: string; clearable?: boolean }) {
  return (
    <div className="flex flex-wrap gap-2" role="group" aria-label={label}>
      {options.map((o) => (
        <button key={o.value} type="button" className="chip press" aria-pressed={o.value === value}
          onClick={() => onChange(clearable && o.value === value ? "" : o.value)}>{o.label}</button>
      ))}
    </div>
  );
}
