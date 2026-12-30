import type { ReactNode } from "react";
import { cn } from "@/lib/utils";
import type { HealthStatus } from "@/lib/finance/types";

export function PageHeader({ title, children }: { title: string; children?: ReactNode }) {
  return <header className="page-top"><h1>{title}</h1>{children}</header>;
}

export function Panel({ title, action, children, className }: { title?: ReactNode; action?: ReactNode; children: ReactNode; className?: string }) {
  return (
    <section className={cn("glass p-5 sm:p-6", className)}>
      {(title || action) && (
        <div className="flex flex-wrap items-center justify-between gap-3 mb-4">
          {title && <h2 className="font-display text-xl">{title}</h2>}
          {action}
        </div>
      )}
      {children}
    </section>
  );
}

export function Stat({ label, value, tone }: { label: string; value: ReactNode; tone?: "warn" | "primary" | "good" | "destructive" }) {
  return (
    <div>
      <p className="eyebrow text-muted-foreground">{label}</p>
      <p className={cn("font-display text-xl mt-0.5", tone === "warn" && "text-warn", tone === "good" && "text-good", tone === "destructive" && "text-destructive")}>
        {value}
      </p>
    </div>
  );
}

export function ProgressBar({ value, tone = "primary", className }: { value: number; tone?: "primary" | "warn" | "destructive"; className?: string }) {
  return (
    <div className={cn("gauge", className)}>
      <i data-tone={tone} style={{ ["--p" as string]: `${Math.max(0, Math.min(100, value))}%` }} />
    </div>
  );
}

const STATUS = {
  positivo: { label: "✓ Positivo", cls: "border-good text-good" },
  atencao: { label: "! Atenção", cls: "border-warn text-warn" },
  negativo: { label: "✕ Negativo", cls: "border-destructive text-destructive" },
};

export function StatusBadge({ status }: { status: HealthStatus }) {
  const s = STATUS[status];
  return <span className={cn("text-sm px-3 py-1 rounded-full border", s.cls)}>{s.label}</span>;
}

export function statusText(status: HealthStatus) {
  return status === "positivo" ? "text-good" : status === "atencao" ? "text-warn" : "text-destructive";
}

export function Empty({ children }: { children: ReactNode }) {
  return <p className="text-sm text-muted-foreground py-6 text-center">{children}</p>;
}
