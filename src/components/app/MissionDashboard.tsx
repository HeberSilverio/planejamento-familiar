import { useMemo, useState, type ReactNode } from "react";
import { Link } from "@tanstack/react-router";
import { Button } from "@/components/ui/button";
import { Empty } from "@/components/app/ui";
import { BorrowForm, useEnvelopeCategories, useEnvelopeLoans } from "@/components/app/Envelopes";
import { useFinance } from "@/lib/data/useFinance";
import { useTable, useTableMutations } from "@/lib/data/tables";
import {
  FRONTS, blackBox, calculateAccountBalances, calculateCardInvoices, calculateEnvelopes, calculateMonthlyBalance,
  cardLimitUsage, currentMonthIndex, dailyAverage, expectedBills, frontSummary, invoicePaymentsForBalance,
  missionProbability, pendingReimbursements, todaySaoPaulo, topExpenses, daysBetween, type BillStatus,
} from "@/lib/finance/engine";
import type { Account } from "@/lib/finance/types";
import { dateBR, money } from "@/lib/format";

type Paid = { id: string; credit_card_id: string; reference_month: string; paid_on: string | null; account_id: string | null };
type Transfer = { id: string; from_account_id: string | null; to_account_id: string | null; amount: number; date: string };

const shortMoney = (v: number) => v.toLocaleString("pt-BR", { notation: "compact", maximumFractionDigits: 1 });

const HIDE_KEY = "discovery:ocultar-valores";
const BILL_LABEL: Record<BillStatus, [string, string]> = {
  paid: ["✓ Pago", "ok"], card: ["Na fatura", ""], overdue: ["✕ Não encontrado", "no"], upcoming: ["! A vencer", "soon"],
};

/** Valor em dinheiro: some quando o usuário oculta os valores. */
const V = ({ children }: { children: ReactNode }) => <span className="v">{children}</span>;

function Section({ id, title, note, children }: { id: string; title: string; note?: ReactNode; children: ReactNode }) {
  return (
    <section id={id}>
      <div className="m-head"><h2>{title}</h2>{note && <p>{note}</p>}</div>
      {children}
    </section>
  );
}

export function MissionDashboard() {
  const { data, isLoading } = useFinance();
  const cats = useEnvelopeCategories();
  const loans = useEnvelopeLoans();
  const loanMutations = useTableMutations("envelope_loans");
  const accounts = useTable<Account>("accounts").data ?? [];
  const paid = useTable<Paid>("card_invoices").data ?? [];
  const transfers = useTable<Transfer>("transfers", "date").data ?? [];

  const curMi = currentMonthIndex();
  const [mi, setMi] = useState(curMi);
  const [front, setFront] = useState("all");
  const [hidden, setHidden] = useState(() => typeof window !== "undefined" && localStorage.getItem(HIDE_KEY) === "1");

  const months = useMemo(() => [5, 4, 3, 2, 1, 0].map((d) => calculateMonthlyBalance(data, mi - d, [], curMi)), [data, mi, curMi]);

  if (isLoading) return <Empty>Carregando…</Empty>;

  const month = months[5]!;
  const previous = months[4]!;
  const today = todaySaoPaulo();
  const view = frontSummary(month, front);
  const before = frontSummary(previous, front);
  const probability = missionProbability(month);
  const noIncome = front !== "all" && view.income === 0;
  const change = before.expense > 0 ? Math.round(((view.expense - before.expense) / before.expense) * 100) : null;
  const burn = months.map((m) => ({ key: m.key, label: m.label, value: frontSummary(m, front).expense, full: m.fullLabel }));
  const burnMax = Math.max(1, ...burn.map((b) => b.value));

  const envelopes = calculateEnvelopes(month, cats, undefined, loans);
  const sources = envelopes.filter((e) => e.categoryId && e.available > 0);
  const monthLoans = loans.filter((l) => l.month_key === month.key);
  const catName = (id: string | null | undefined) => cats.find((c) => c.id === id)?.name ?? "Sem categoria";
  const byCategory = envelopes
    .map((e) => {
      const spent = front === "all" ? e.spent : view.items
        .filter((i) => i.group === "expense" && (i.categoryId ?? null) === e.categoryId)
        .reduce((s, i) => s + i.amount, 0);
      return { ...e, shown: spent };
    })
    .filter((e) => e.shown > 0 || (front === "all" && e.limit > 0))
    .sort((a, b) => b.shown - a.shown);

  const cards = data.cards ?? [];
  const invoices = calculateCardInvoices(cards, data.transactions, data.commitments);
  const balances = calculateAccountBalances(accounts, data.transactions, today, invoicePaymentsForBalance(invoices, paid), transfers);
  const active = accounts.filter((a) => !a.archived);
  const cash = active.filter((a) => a.kind !== "investimento").reduce((s, a) => s + (balances.get(a.id) ?? 0), 0);
  const limits = cardLimitUsage(cards, data.transactions, data.commitments, paid);
  const openInvoices = invoices
    .filter((inv) => !paid.some((p) => p.credit_card_id === inv.creditCardId && p.reference_month === inv.month && p.paid_on))
    .sort((a, b) => a.due.localeCompare(b.due))
    .slice(0, 6);
  const sourceName = (accountId?: string | null, cardId?: string | null) =>
    cards.find((c) => c.id === cardId)?.name ?? accounts.find((a) => a.id === accountId)?.name ?? "Sem conta";
  const bills = expectedBills(view.items, today);
  const box = blackBox({ month, transactions: data.transactions, accounts, transfers, cards, today });
  const lastDate = data.transactions.map((t) => t.date).filter((d) => d <= today).sort().at(-1);
  const empty = data.incomes.length === 0 && data.transactions.length === 0 && accounts.length === 0 && data.commitments.length === 0 && data.recurring.length === 0;
  const frontLabel = (value: string | null | undefined) => FRONTS.find((f) => f.value === value)?.label;

  function toggleHidden() {
    localStorage.setItem(HIDE_KEY, hidden ? "0" : "1");
    setHidden(!hidden);
  }

  return (
    <div className={hidden ? "mission hide" : "mission"}>
      <nav aria-label="Seções da missão">
        {[["tele", "Telemetria"], ["queima", "Nível de queima"], ["onde", "Onde o combustível queima"], ["casco", "Maiores impactos"],
          ["comb", "Combustível restante"], ["frentes", "Frentes"], ["faturas", "Faturas"], ["preta", "Caixa-preta"]].map(([id, label]) => (
          <a key={id} href={`#${id}`}>{label}</a>
        ))}
      </nav>
      <div className="m-filters">
        <label>Mês
          <select value={mi} onChange={(e) => setMi(Number(e.target.value))}>
            {Array.from({ length: 18 }, (_, i) => curMi + 5 - i).map((v) => (
              <option key={v} value={v}>{calculateMonthlyBalance(data, v, [], curMi).fullLabel}</option>
            ))}
          </select>
        </label>
        <label>Frente
          <select value={front} onChange={(e) => setFront(e.target.value)}>
            <option value="all">Tudo da família</option>
            {FRONTS.map((f) => <option key={f.value} value={f.value}>{f.label}</option>)}
          </select>
        </label>
        <button type="button" onClick={toggleHidden} aria-pressed={hidden}>{hidden ? "Mostrar valores" : "Ocultar valores"}</button>
        <div className="upd">{lastDate ? <><b>dados até {dateBR(lastDate).slice(0, 5)}</b><br />Último lançamento registrado</> : "Sem lançamentos"}</div>
      </div>

      {empty ? (
        <div className="blank">
          <b>Sua missão ainda não começou.</b><br />
          Cadastre uma fonte de renda, uma conta e o primeiro lançamento para ver a telemetria.<br /><br />
          <Button asChild><Link to="/financeiro">Começar pelo Financeiro</Link></Button>
        </div>
      ) : (
        <>
          <Section id="tele" title="Telemetria" note={`Comparado com ${previous.fullLabel.toLowerCase()}.`}>
            <div className="tele">
              <div>
                <div className="lbl">Probabilidade de chegar a Marte</div>
                <div className="big v">{probability ?? "—"}<span>%</span></div>
                <p>
                  {probability === null
                    ? "Cadastre a renda da família para calcular a meta de guardar do mês."
                    : <>Você já separou <b><V>{money(month.countedInvestment)}</V></b> da meta de <b><V>{money(month.target)}</V></b> para guardar no mês.</>}
                </p>
              </div>
              <svg viewBox="0 0 520 230" role="img" aria-label={`Trajetória Terra a Marte: ${probability ?? 0} por cento do caminho`}>
                <path d="M40 190 C 120 -20, 400 -20, 480 190" fill="none" stroke="#1b2a4a" strokeWidth="2" strokeDasharray="2 7" />
                <path d="M40 190 C 120 -20, 400 -20, 480 190" pathLength={100} strokeDasharray={`${probability ?? 0} 100`} fill="none" stroke="#3987e5" strokeWidth="2" />
                <circle cx="40" cy="190" r="14" fill="#10305c" stroke="#3987e5" />
                <circle cx="480" cy="190" r="9" fill="#3a1710" stroke="#c4664a" />
                <text x="40" y="222" fill="#93a3c4" fontSize="12" textAnchor="middle">Terra</text>
                <text x="480" y="222" fill="#93a3c4" fontSize="12" textAnchor="middle">Marte</text>
              </svg>
            </div>
            <div className="m-grid">
              <div className="m-card"><div className="lbl">Receita</div><div className="val">{noIncome ? "—" : <V>{money(view.income)}</V>}</div>
                {noIncome && <div className="sm">sem receita nesta frente</div>}</div>
              <div className="m-card"><div className="lbl">Gasto</div><div className="val"><V>{money(view.expense)}</V></div>
                <div className="sm">{change === null ? "sem mês anterior para comparar" : `${change > 0 ? "▲" : change < 0 ? "▼" : "="} ${Math.abs(change)}% sobre o mês anterior`}</div></div>
              <div className="m-card"><div className="lbl">Resultado</div><div className="val">{noIncome ? "—" : <V>{money(view.result)}</V>}</div>
                {noIncome
                  ? <div className="sm">só faz sentido com receita na frente</div>
                  : <div className={view.result < 0 ? "sm crit" : "sm good"}>{view.result < 0 ? "✕ Negativo" : "✓ Positivo"}{front === "all" && " · após investimentos"}</div>}</div>
              <div className="m-card"><div className="lbl">Média diária</div><div className="val"><V>{money(dailyAverage(view.items, month.key, today))}</V></div>
                <div className="sm">sem contas fixas e parcelas</div></div>
            </div>
          </Section>

          <Section id="queima" title="Nível de queima" note="Gasto de cada mês, em reais. Passe o mouse para ver o valor exato.">
            <div className="bars">
              {burn.map((b, i) => (
                <div key={b.key} className={i === 5 ? "col cur" : "col"} title={hidden ? b.full : `${b.full}: ${money(b.value)}`}>
                  <span className="sm v">{shortMoney(b.value)}</span>
                  <i style={{ height: `${Math.round((b.value / burnMax) * 170)}px` }} />
                </div>
              ))}
            </div>
            <div className="months">{burn.map((b) => <span key={b.key}>{b.label}</span>)}</div>
          </Section>

          <Section id="onde" title="Onde o combustível queima"
            note={monthLoans.length > 0
              ? <span className="crit">{monthLoans.length} {monthLoans.length === 1 ? "empréstimo" : "empréstimos"} neste mês: o planejamento não está sendo respeitado.</span>
              : "Cada categoria é um envelope."}>
            {byCategory.length === 0 && <p className="sm">Nenhum gasto neste mês.</p>}
            <div className="m-grid">
              {byCategory.map((e) => {
                const share = view.expense > 0 ? Math.round((e.shown / view.expense) * 100) : 0;
                const envelope = front === "all" && e.limit > 0;
                return (
                  <div key={e.categoryId ?? "none"} className="m-card">
                    <div>{e.name}</div>
                    <div className="val"><V>{money(e.shown)}</V></div>
                    <div className="meter"><i className={envelope && e.status === "estourado" ? "crit" : envelope && e.status === "acabando" ? "warn" : ""} style={{ width: `${Math.min(100, envelope ? e.usedPct : share)}%` }} /></div>
                    <div className="sm">
                      {envelope && e.status === "estourado" ? <><span className="crit">✕ Estourou</span> <V>{money(-e.available)}</V></>
                        : <>{envelope && e.status === "acabando" && <span className="warnc">! Acabando · </span>}{share}% do gasto{envelope && <> · resta <V>{money(e.available)}</V></>}</>}
                    </div>
                    {envelope && e.categoryId && e.status === "estourado" && <BorrowForm target={e} sources={sources} monthKey={month.key} />}
                  </div>
                );
              })}
            </div>
            {monthLoans.map((l) => (
              <div key={l.id} className="row">
                <span><b>{catName(l.to_category_id)}</b> pegou <V>{money(Number(l.amount))}</V> de <b>{catName(l.from_category_id)}</b></span>
                <button type="button" onClick={() => loanMutations.remove.mutate(l.id)}>Desfazer</button>
              </div>
            ))}
          </Section>

          <Section id="casco" title="Maiores impactos no casco" note="Os maiores gastos do mês.">
            <div className="m-grid">
              {topExpenses(view.items).map((i, idx) => {
                const tx = i.source === "transaction" ? data.transactions.find((t) => t.id === i.refId) : undefined;
                return (
                  <div key={idx} className="m-card">
                    <div className="sm">{i.dueDate ? dateBR(i.dueDate).slice(0, 5) : "—"}{frontLabel(i.front) && <span className="tag right">{frontLabel(i.front)}</span>}</div>
                    <div className="val"><V>{money(i.amount)}</V></div>
                    <div>{i.label}</div>
                    <div className="sm">{catName(i.categoryId)}{(tx || i.cardId) && ` · ${sourceName(tx?.account_id, i.cardId)}`}</div>
                  </div>
                );
              })}
            </div>
          </Section>

          <Section id="comb" title="Combustível restante" note="Saldo calculado das contas hoje e limite usado dos cartões.">
            {active.length === 0 && limits.length === 0 && <p className="sm">Cadastre contas e cartões no Financeiro.</p>}
            <div className="m-grid">
              {active.length > 0 && (
                <div className="m-card wide"><div className="lbl">Dinheiro disponível</div><div className="val"><V>{money(cash)}</V></div><div className="sm">Soma das contas, sem os investimentos</div></div>
              )}
              {active.map((a) => (
                <div key={a.id} className="m-card"><div className="lbl">{a.name}</div><div className="val"><V>{money(balances.get(a.id) ?? 0)}</V></div></div>
              ))}
              {limits.map((c) => (
                <div key={c.id} className="m-card wide">
                  <div>{c.name}<span className="tag right">Cartão</span></div>
                  <div className="val">{c.limit > 0 ? `${c.pct}%` : "—"}</div>
                  <div className="meter"><i className={c.pct >= 100 ? "crit" : c.pct >= 85 ? "warn" : ""} style={{ width: `${Math.min(100, c.pct)}%` }} /></div>
                  <div className="sm"><V>{money(c.used)}</V> {c.limit > 0 ? <>de <V>{money(c.limit)}</V> do limite</> : "em aberto (sem limite cadastrado)"}</div>
                </div>
              ))}
            </div>
          </Section>

          <Section id="frentes" title="Frentes da missão" note="Escolha uma frente para filtrar o painel.">
            <div className="m-grid">
              {FRONTS.map((f) => {
                const s = frontSummary(month, f.value);
                return (
                  <button type="button" key={f.value} className={front === f.value ? "m-card on" : "m-card"} onClick={() => setFront(front === f.value ? "all" : f.value)}>
                    <b>{f.label}</b>
                    <div className="sm">
                      Gasto <V>{money(s.expense)}</V>
                      {s.income > 0 && <> · resultado <V>{money(s.result)}</V></>}
                      {f.value === "reembolsavel" && <><br />A receber <V>{money(pendingReimbursements(data.transactions))}</V></>}
                    </div>
                  </button>
                );
              })}
            </div>
            <h3>Recorrentes esperados</h3>
            {bills.length === 0 && <p className="sm">Nenhuma conta recorrente ou parcela neste mês.</p>}
            <div className="m-grid bills">
              {bills.map(({ item, status }, idx) => (
                <div key={idx} className="m-card">
                  <b>{item.label}</b> <span className={`tag right ${BILL_LABEL[status][1]}`}>{BILL_LABEL[status][0]}</span>
                  <div className="sm">
                    Esperado <V>{money(item.amount)}</V>
                    {item.dueDate && ` · ${status === "overdue" ? "venceu" : "vence"} ${dateBR(item.dueDate).slice(0, 5)}`}
                    {item.cardId && ` · ${sourceName(null, item.cardId)}`}
                  </div>
                </div>
              ))}
            </div>
          </Section>

          <Section id="faturas" title="Faturas" note="Próximas faturas em aberto.">
            {openInvoices.length === 0 && <p className="sm">Nenhuma fatura em aberto.</p>}
            {openInvoices.map((inv) => {
              const days = daysBetween(today, inv.due);
              return (
                <div key={`${inv.creditCardId}-${inv.month}`} className="row">
                  <span>{sourceName(null, inv.creditCardId)} · vence {dateBR(inv.due)}</span>
                  <span>
                    <span className={`tag ${inv.due < today ? "no" : days <= 14 ? "soon" : ""}`}>
                      {inv.due < today ? "✕ Vencida" : days <= 14 ? `! Vence em ${days} dias` : "Em aberto"}
                    </span>{" "}
                    <b><V>{money(inv.total)}</V></b>
                  </span>
                </div>
              );
            })}
          </Section>

          <Section id="preta" title="Caixa-preta" note="O que pode estar deixando a telemetria incompleta.">
            <div className="two">
              <div><b>Achados do mês</b>
                {box.findings.length === 0 && <div className="row">Nenhum achado neste mês.</div>}
                {box.findings.map((f) => <div key={f} className="row">{f}<Link to="/financeiro" className="sm">ver</Link></div>)}
              </div>
              <div><b>Lacunas</b>
                {box.gaps.length === 0 && <div className="row">Nenhuma lacuna conhecida.</div>}
                {box.gaps.map((g) => <div key={g} className="row">{g}</div>)}
              </div>
            </div>
          </Section>
        </>
      )}
    </div>
  );
}
