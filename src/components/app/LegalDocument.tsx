import { Link } from "@tanstack/react-router";

export function LegalDocument({ title, sections }: { title: string; sections: { heading: string; body: string[] }[] }) {
  return (
    <main className="mx-auto max-w-2xl px-6 py-12">
      <Link to="/auth" className="text-sm text-muted-foreground hover:text-foreground">← Voltar</Link>
      <h1 className="font-display text-3xl font-extrabold tracking-tight mt-6">{title}</h1>
      <p className="mt-2 text-xs text-muted-foreground">
        Versão 2026-12-30 · Minuta para revisão jurídica antes da comercialização.
      </p>
      <div className="mt-8 space-y-6">
        {sections.map((s) => (
          <section key={s.heading}>
            <h2 className="text-lg font-semibold">{s.heading}</h2>
            {s.body.map((p, i) => (
              <p key={i} className="mt-2 text-sm leading-relaxed text-muted-foreground">{p}</p>
            ))}
          </section>
        ))}
      </div>
    </main>
  );
}
