import { useEffect, useId, useRef, type RefObject } from "react";

const PATH = "M70 270 C 150 -20, 480 -20, 570 250";
const easeInOut = (t: number) => (t < 0.5 ? 4 * t * t * t : 1 - Math.pow(-2 * t + 2, 3) / 2);

/**
 * Trajetória Terra → Marte. A nave parte sempre de onde está, então uma troca de mês no meio do voo não dá salto.
 * `counter` recebe o número enquanto a nave anda.
 */
export function Orbit({ value, counter, duration = 1300 }: { value: number; counter?: RefObject<HTMLElement | null>; duration?: number }) {
  const id = useId();
  const route = useRef<SVGPathElement>(null);
  const trail = useRef<SVGPathElement>(null);
  const ship = useRef<SVGGElement>(null);
  const pos = useRef(0);

  useEffect(() => {
    const path = route.current;
    if (!path?.getTotalLength) return;
    const len = path.getTotalLength();
    const target = Math.max(0, Math.min(100, value));
    const place = (v: number) => {
      const at = (len * v) / 100;
      const a = path.getPointAtLength(Math.max(0, at - 1));
      const b = path.getPointAtLength(Math.min(len, at + 1));
      const p = path.getPointAtLength(at);
      const angle = (Math.atan2(b.y - a.y, b.x - a.x) * 180) / Math.PI;
      ship.current?.setAttribute("transform", `translate(${p.x} ${p.y}) rotate(${angle})`);
      trail.current?.setAttribute("stroke-dasharray", `${at} ${len}`);
      if (counter?.current) counter.current.textContent = String(Math.round(v));
    };
    const from = pos.current;
    const ms = window.matchMedia("(prefers-reduced-motion: reduce)").matches ? 0 : duration;
    const start = performance.now();
    let raf = 0;
    const step = (now: number) => {
      const k = ms ? Math.min(1, Math.max(0, (now - start) / ms)) : 1;
      pos.current = from + (target - from) * easeInOut(k);
      place(pos.current);
      if (k < 1) raf = requestAnimationFrame(step);
    };
    step(start);
    return () => cancelAnimationFrame(raf);
  }, [value, counter, duration]);

  return (
    <svg viewBox="0 0 640 340" className="w-full h-auto overflow-visible" role="img" aria-label={`Trajetória da Terra até Marte: ${Math.round(value)}% do caminho`}>
      <defs>
        <radialGradient id={`${id}e`} cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#8fd3ff" /><stop offset=".45" stopColor="#2566b8" /><stop offset="1" stopColor="#050d24" /></radialGradient>
        <radialGradient id={`${id}m`} cx=".35" cy=".3" r=".8"><stop offset="0" stopColor="#ffb088" /><stop offset=".5" stopColor="#b9522f" /><stop offset="1" stopColor="#1d0906" /></radialGradient>
        <linearGradient id={`${id}t`} x1="0" x2="1"><stop offset="0" stopColor="#5cc4ff" stopOpacity=".15" /><stop offset="1" stopColor="#5cc4ff" /></linearGradient>
      </defs>
      <path ref={route} d={PATH} fill="none" stroke="#93a6ca" strokeOpacity=".4" strokeWidth="1.5" strokeDasharray="1 9" strokeLinecap="round" />
      <path ref={trail} d={PATH} fill="none" stroke={`url(#${id}t)`} strokeWidth="2.5" strokeDasharray="0 2000" />
      <circle cx="70" cy="270" r="46" fill="#5cc4ff" opacity=".07" /><circle cx="70" cy="270" r="30" fill={`url(#${id}e)`} />
      <circle cx="570" cy="250" r="34" fill="#e2774e" opacity=".08" /><circle cx="570" cy="250" r="19" fill={`url(#${id}m)`} />
      <text x="70" y="332" fill="#93a6ca" fontSize="14" textAnchor="middle">Terra</text>
      <text x="570" y="304" fill="#93a6ca" fontSize="14" textAnchor="middle">Marte</text>
      <g ref={ship} transform="translate(70 270) rotate(-72)">
        <path d="M-14 -4 L-28 0 L-14 4 Z" fill="#f2b33d" />
        <path d="M-14 -7 C 0 -9 10 -5 17 0 C 10 5 0 9 -14 7 Z" fill="#eef4ff" /><circle cx="2" cy="0" r="3" fill="#2566b8" />
        <path d="M-12 -6 L-19 -13 L-6 -8 Z M-12 6 L-19 13 L-6 8 Z" fill="#e2774e" />
      </g>
    </svg>
  );
}
