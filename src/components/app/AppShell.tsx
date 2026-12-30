import { Link, Outlet, useRouterState } from "@tanstack/react-router";
import { ArrowLeftRight, Ellipsis, Orbit as OrbitIcon, Rocket, Route as RouteIcon } from "lucide-react";

/** Cinco destinos. As telas menos usadas ficam em "Mais". */
const NAV = [
  { to: "/dashboard", label: "Missão", icon: Rocket, also: [] },
  { to: "/financeiro", label: "Lançar", icon: ArrowLeftRight, also: ["/dividas", "/importar"] },
  { to: "/planejamento", label: "Plano", icon: RouteIcon, also: [] },
  { to: "/simulador", label: "Simular", icon: OrbitIcon, also: [] },
  { to: "/mais", label: "Mais", icon: Ellipsis, also: [] },
] as const;

export function AppShell() {
  const path = useRouterState({ select: (s) => s.location.pathname });
  const found = NAV.findIndex((n) => path === n.to || (n.also as readonly string[]).includes(path));
  const active = found === -1 ? NAV.length - 1 : found;

  return (
    <>
      <nav className="rail" aria-label="Principal">
        <div className="rail-brand mb-5 text-center text-xs font-medium text-foreground">
          <svg viewBox="0 0 32 32" width="34" className="mx-auto mb-1" fill="none" stroke="var(--primary)" strokeWidth="1.6" aria-hidden="true">
            <circle cx="16" cy="16" r="6" fill="var(--primary)" stroke="none" /><ellipse cx="16" cy="16" rx="14" ry="6.5" transform="rotate(-28 16 16)" />
          </svg>
          Discovery
        </div>
        <div className="rail-items">
          <div className="rail-ind" style={{ ["--i" as string]: active }} />
          {NAV.map(({ to, label, icon: Icon }, i) => (
            <Link key={to} to={to} className="rail-item press" data-active={i === active} aria-current={i === active ? "page" : undefined}>
              <Icon aria-hidden="true" />{label}
            </Link>
          ))}
        </div>
      </nav>
      <main className="page"><div key={path} className="view"><Outlet /></div></main>
    </>
  );
}
