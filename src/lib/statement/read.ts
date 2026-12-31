import { invoiceFromList, parseInvoicePdf, type InvoiceFile } from "./invoice";
import { decodeText, normalize, parseCsv, parseOfx, parsePdfRows, type Cell, type Statement } from "./parse";

export class StatementError extends Error {}
/** O PDF pede senha. */
export class PasswordNeeded extends StatementError {}

type Content = { rows: Cell[][] } | { text: string };

/** Lê o arquivo no próprio aparelho. Nada é enviado. */
async function open(file: File, password?: string): Promise<Content> {
  if (file.size > 15 * 1024 * 1024) throw new StatementError(`“${file.name}” é grande demais. Baixe um período menor.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const start = new TextDecoder("latin1").decode(bytes.slice(0, 1024));
  if (start.includes("%PDF")) return { rows: await readPdf(bytes, file.name, password) };
  if (start.startsWith("PK") || start.startsWith("\u00d0\u00cf")) throw new StatementError(`“${file.name}” é uma planilha. Envie o PDF, o OFX ou o CSV do banco.`);
  return { text: decodeText(bytes) };
}

const parseText = (text: string, today: string) => (/<OFX>|<STMTTRN>/i.test(text) ? parseOfx(text) : parseCsv(text, today));
const flat = (rows: Cell[][]) => normalize(rows.map((r) => r.map((c) => c.text).join(" ")).join(" "));

export async function readStatement(file: File, today: string, password?: string): Promise<Statement> {
  const content = await open(file, password);
  if ("rows" in content && /TOTAL (DESTA|DA|DA SUA) FATURA|PAGAMENTO MINIMO/.test(flat(content.rows))) throw new StatementError(`“${file.name}” parece ser uma fatura. Escolha “Fatura do cartão” acima e envie de novo.`);
  if ("text" in content && /source amount/i.test(content.text.slice(0, 2000))) throw new StatementError(`“${file.name}” é o histórico de transações da Wise. Baixe o extrato do saldo em reais, em CSV, e envie de novo.`);
  const statement = "rows" in content ? parsePdfRows(content.rows, today) : parseText(content.text, today);
  if (!statement.lines.length && statement.foreign) throw new StatementError(`“${file.name}” está em ${statement.foreign.join(", ")}. O Discovery trabalha só com reais: baixe o extrato do saldo em BRL.`);
  if (!statement.lines.length) throw new StatementError(`Não encontrei lançamentos em “${file.name}”. Confira se é o extrato da conta, baixado do app ou do site do banco.`);
  return statement;
}

export async function readInvoice(file: File, today: string, password?: string): Promise<InvoiceFile> {
  const content = await open(file, password);
  if ("text" in content && /<BANKACCTFROM>/i.test(content.text) || "rows" in content && /SALDO (ANTERIOR|DO DIA|INICIAL)/.test(flat(content.rows)) && !/FATURA/.test(flat(content.rows))) {
    throw new StatementError(`“${file.name}” parece ser o extrato da conta. Escolha “Extrato da conta” acima e envie de novo.`);
  }
  const invoice = "rows" in content ? parseInvoicePdf(content.rows, today) : invoiceFromList(parseText(content.text, today));
  // Alguns bancos põem o vencimento só no nome do arquivo.
  const named = /20\d{2}-\d{2}-\d{2}/.exec(file.name)?.[0];
  if (!invoice.due && named) invoice.due = named;
  if (!invoice.lines.length) throw new StatementError(`Não encontrei compras em “${file.name}”. Confira se é a fatura do cartão, baixada do app ou do site do banco.`);
  return invoice;
}

async function readPdf(data: Uint8Array, name: string, password?: string): Promise<Cell[][]> {
  // Carregado só quando alguém envia um PDF.
  const [pdfjs, worker] = await Promise.all([
    import("pdfjs-dist/legacy/build/pdf.mjs"),
    import("pdfjs-dist/legacy/build/pdf.worker.min.mjs?url"),
  ]);
  pdfjs.GlobalWorkerOptions.workerSrc = worker.default;
  const task = pdfjs.getDocument({ data, ...(password ? { password } : {}) });
  try {
    const doc = await task.promise;
    const rows: Cell[][] = [];
    for (let n = 1; n <= doc.numPages; n++) {
      const content = await (await doc.getPage(n)).getTextContent();
      const page: { y: number; cells: Cell[] }[] = [];
      for (const item of content.items) {
        if (!("str" in item) || !item.str.trim()) continue;
        const [x, y] = [item.transform[4] as number, item.transform[5] as number];
        const cell = { text: item.str, x, right: x + item.width, y };
        const row = page.find((r) => Math.abs(r.y - y) <= 2.5);
        if (row) row.cells.push(cell); else page.push({ y, cells: [cell] });
      }
      rows.push(...page.sort((a, b) => b.y - a.y).map((r) => r.cells));
    }
    if (!rows.length) throw new StatementError(`Não consegui ler “${name}”: ele é uma foto ou digitalização, sem texto. Baixe o PDF direto do app ou do site do banco e envie de novo.`);
    return rows;
  } catch (e) {
    if (e instanceof StatementError) throw e;
    if ((e as Error).name === "PasswordException") throw new PasswordNeeded(password ? "Senha incorreta. Tente de novo." : `“${name}” é protegido por senha.`);
    throw new StatementError(`Não consegui abrir “${name}”. O arquivo pode estar corrompido. Baixe de novo no banco.`);
  } finally {
    void task.destroy();
  }
}
