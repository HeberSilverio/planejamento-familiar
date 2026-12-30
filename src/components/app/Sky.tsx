import { useEffect, useRef, useState } from "react";

const KEY = "discovery:ceu-parado";
const EVENT = "discovery:ceu";

/** Preferência do usuário: céu parado ou em movimento (Configurações). */
export function useSkyPaused() {
  const [paused, setPaused] = useState(false);
  useEffect(() => {
    const read = () => setPaused(localStorage.getItem(KEY) === "1");
    read();
    window.addEventListener(EVENT, read);
    return () => window.removeEventListener(EVENT, read);
  }, []);
  const set = (value: boolean) => {
    localStorage.setItem(KEY, value ? "1" : "0");
    window.dispatchEvent(new Event(EVENT));
  };
  return [paused, set] as const;
}

/** Fundo de estrelas do app inteiro. Decorativo, em deriva lenta. */
export function Sky() {
  const ref = useRef<HTMLCanvasElement>(null);
  const [paused] = useSkyPaused();

  useEffect(() => {
    const canvas = ref.current;
    const ctx = canvas?.getContext("2d");
    if (!canvas || !ctx) return;
    const still = paused || window.matchMedia("(prefers-reduced-motion: reduce)").matches;
    let stars: { x: number; y: number; z: number; p: number }[] = [];
    let raf = 0;
    let last = 0;

    const draw = (t: number) => {
      const w = window.innerWidth;
      const h = window.innerHeight;
      ctx.clearRect(0, 0, w, h);
      for (const s of stars) {
        const x = (s.x + (still ? 0 : t * 0.0012 * (0.3 + s.z * s.z * 3))) % w;
        ctx.globalAlpha = 0.18 + s.z * 0.5 + (still ? 0 : Math.sin(t * 0.0011 + s.p) * 0.12);
        ctx.fillStyle = s.z > 0.93 ? "#bfe4ff" : "#fff";
        ctx.beginPath();
        ctx.arc(x, s.y, 0.35 + s.z * s.z * 1.1, 0, 7);
        ctx.fill();
      }
      ctx.globalAlpha = 1;
    };
    const seed = () => {
      const r = Math.min(2, window.devicePixelRatio || 1);
      canvas.width = window.innerWidth * r;
      canvas.height = window.innerHeight * r;
      ctx.setTransform(r, 0, 0, r, 0, 0);
      stars = Array.from({ length: Math.round((window.innerWidth * window.innerHeight) / 6500) }, () => ({
        x: Math.random() * window.innerWidth, y: Math.random() * window.innerHeight, z: Math.random(), p: Math.random() * 6.28,
      }));
      draw(last);
    };
    const loop = (t: number) => {
      // ~30 quadros por segundo bastam para uma deriva lenta e poupam bateria.
      if (!document.hidden && t - last > 33) { last = t; draw(t); }
      raf = requestAnimationFrame(loop);
    };
    seed();
    window.addEventListener("resize", seed);
    if (!still) raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); window.removeEventListener("resize", seed); };
  }, [paused]);

  return (
    <div aria-hidden="true">
      <canvas ref={ref} className="sky" />
      <div className="nebula" />
      <div className="planet planet-mars" />
    </div>
  );
}
