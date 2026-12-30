import { decodeText, parseCsv, parseOfx, parsePdfRows, type Cell, type Statement } from "./parse";

export class StatementError extends Error {}
/** O PDF pede senha. */
export class PasswordNeeded extends StatementError {}

/** Lê o arquivo no próprio aparelho. Nada é enviado. */
export async function readStatement(file: File, today: string, password?: string): Promise<Statement> {
  if (file.size > 15 * 1024 * 1024) throw new StatementError(`“${file.name}” é grande demais. Baixe um período menor.`);
  const bytes = new Uint8Array(await file.arrayBuffer());
  const start = new TextDecoder("latin1").decode(bytes.slice(0, 1024));
  let statement: Statement;
  if (start.includes("%PDF")) statement = await readPdf(bytes, file.name, today, password);
  else if (start.startsWith("PK") || start.startsWith("\u00d0\u00cf")) throw new StatementError(`“${file.name}” é uma planilha. Envie o PDF, o OFX ou o CSV do banco.`);
  else {
    const text = decodeText(bytes);
    statement = /<OFX>|<STMTTRN>/i.test(text) ? parseOfx(text) : parseCsv(text, today);
  }
  if (!statement.lines.length) throw new StatementError(`Não encontrei lançamentos em “${file.name}”. Confira se é o extrato da conta, baixado do app ou do site do banco.`);
  return statement;
}

async function readPdf(data: Uint8Array, name: string, today: string, password?: string): Promise<Statement> {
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
        const cell = { text: item.str, x, right: x + item.width };
        const row = page.find((r) => Math.abs(r.y - y) <= 2.5);
        if (row) row.cells.push(cell); else page.push({ y, cells: [cell] });
      }
      rows.push(...page.sort((a, b) => b.y - a.y).map((r) => r.cells));
    }
    if (!rows.length) throw new StatementError(`Não consegui ler “${name}”: ele é uma foto ou digitalização, sem texto. Baixe o PDF direto do app ou do site do banco e envie de novo.`);
    return parsePdfRows(rows, today);
  } catch (e) {
    if (e instanceof StatementError) throw e;
    if ((e as Error).name === "PasswordException") throw new PasswordNeeded(password ? "Senha incorreta. Tente de novo." : `“${name}” é protegido por senha.`);
    throw new StatementError(`Não consegui abrir “${name}”. O arquivo pode estar corrompido. Baixe de novo no banco.`);
  } finally {
    void task.destroy();
  }
}
