// Shared CSV and spreadsheet parsing and export for server-backed workstations.

export type ImportSheetRow = Record<string, string | number>;

function escapeXml(val: unknown): string {
  const str = val === null || val === undefined ? '' : String(val);
  return str
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;')
    .replace(/'/g, '&apos;');
}

function isPureSignedNumericLiteral(raw: string): boolean {
  return /^-(?:0|[1-9][0-9]*)(?:\.[0-9]+)?$/.test(raw);
}

function sanitizeCellFormula(val: unknown): unknown {
  if (typeof val === 'string') {
    if (isPureSignedNumericLiteral(val)) return val;
    if (val.startsWith('=') || val.startsWith('+') || val.startsWith('-') || val.startsWith('@')) {
      return `'${val}`;
    }
  }
  return val;
}

export function buildSpreadsheetML(
  sheets: Array<{ name: string; rows: Array<Array<unknown>>; widths?: number[] }>,
): string {
  const xmlSheets = sheets
    .map((sheet) => {
      const tableRows = sheet.rows
        .map((row) => {
          const cells = row
            .map((cell) => {
              const cleanCell = sanitizeCellFormula(cell);
              const isNum = typeof cleanCell === 'number' && Number.isFinite(cleanCell);
              const type = isNum ? 'Number' : 'String';
              const style = isNum ? ' ss:StyleID="sCurrency"' : '';
              return `    <Cell${style}><Data ss:Type="${type}">${escapeXml(cleanCell)}</Data></Cell>`;
            })
            .join('\n');
          return `   <Row>\n${cells}\n   </Row>`;
        })
        .join('\n');

      const colDefs = sheet.widths
        ? sheet.widths.map((w) => `   <Column ss:Width="${w * 8}"/>`).join('\n')
        : '';

      return ` <Worksheet ss:Name="${escapeXml(sheet.name.slice(0, 31))}">
  <Table>
${colDefs ? colDefs + '\n' : ''}${tableRows}
  </Table>
 </Worksheet>`;
    })
    .join('\n');

  return `<?xml version="1.0" encoding="UTF-8"?>
<?mso-application progid="Excel.Sheet"?>
<Workbook xmlns="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:o="urn:schemas-microsoft-com:office:office"
 xmlns:x="urn:schemas-microsoft-com:office:excel"
 xmlns:ss="urn:schemas-microsoft-com:office:spreadsheet"
 xmlns:html="http://www.w3.org/TR/REC-html40">
 <DocumentProperties xmlns="urn:schemas-microsoft-com:office:office">
  <Author>Fintuity Accounting Suite</Author>
 </DocumentProperties>
 <Styles>
  <Style ss:ID="Default" ss:Name="Normal">
   <Alignment ss:Vertical="Bottom"/>
   <Borders/>
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Color="#0F172A"/>
   <Interior/>
   <NumberFormat/>
   <Protection/>
  </Style>
  <Style ss:ID="sHeader">
   <Font ss:FontName="Segoe UI" ss:Size="10" ss:Bold="1" ss:Color="#FFFFFF"/>
   <Interior ss:Color="#0F172A" ss:Pattern="Solid"/>
   <Alignment ss:Vertical="Center"/>
  </Style>
  <Style ss:ID="sCurrency">
   <NumberFormat ss:Format="#,##0.00"/>
  </Style>
 </Styles>
${xmlSheets}
</Workbook>`;
}

export function buildCsv(rows: Array<Array<unknown>>): string {
  return (
    rows
      .map((row) =>
        row
          .map((val) => {
            if (val === null || val === undefined) return '';
            let text = String(val);
            if (!isPureSignedNumericLiteral(text) && (text.startsWith('=') || text.startsWith('+') || text.startsWith('-') || text.startsWith('@'))) {
              text = `'${text}`;
            }
            return /[",\r\n]/.test(text) ? `"${text.replace(/"/g, '""')}"` : text;
          })
          .join(','),
      )
      .join('\r\n') + '\r\n'
  );
}

export function downloadWorkbookFile(
  fileName: string,
  content: string,
  mimeType: string = 'application/vnd.ms-excel;charset=utf-8',
): void {
  if (typeof window !== 'undefined' && typeof document !== 'undefined') {
    const blob = new Blob([content], { type: mimeType });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = fileName;
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
    URL.revokeObjectURL(url);
    return;
  }
  const g = globalThis as {
    __writeWorkbookFile?: (name: string, data: string) => void;
    process?: {
      getBuiltinModule?: (
        id: string,
      ) => { writeFileSync?: (name: string, data: string, encoding: string) => void } | undefined;
    };
  };
  if (typeof g.__writeWorkbookFile === 'function') {
    g.__writeWorkbookFile(fileName, content);
    return;
  }
  const fsMod = g.process?.getBuiltinModule?.('node:fs');
  if (fsMod?.writeFileSync) {
    fsMod.writeFileSync(fileName, content, 'utf8');
  }
}

export function downloadSpreadsheetWorkbook(
  fileName: string,
  sheets: Array<{ name: string; rows: Array<Array<unknown>>; widths?: number[] }>,
): void {
  const xml = buildSpreadsheetML(sheets);
  downloadWorkbookFile(fileName, xml);
}

export function downloadSpreadsheetFromCsv(fileName: string, csvContent: string): void {
  const rows = parseSpreadsheetTextToRows(csvContent);
  downloadSpreadsheetWorkbook(fileName, [{ name: 'Report', rows }]);
}

async function unzipEntries(buffer: ArrayBuffer): Promise<Map<string, string>> {
  const bytes = new Uint8Array(buffer);
  const entries = new Map<string, string>();
  let offset = 0;
  const view = new DataView(buffer);

  while (offset + 30 <= bytes.length) {
    const sig = view.getUint32(offset, true);
    if (sig !== 0x04034b50) break;

    const compMethod = view.getUint16(offset + 8, true);
    const compSize = view.getUint32(offset + 18, true);
    const nameLen = view.getUint16(offset + 26, true);
    const extraLen = view.getUint16(offset + 28, true);

    const nameBytes = bytes.subarray(offset + 30, offset + 30 + nameLen);
    const fileName = new TextDecoder('utf-8').decode(nameBytes);
    const dataStart = offset + 30 + nameLen + extraLen;
    const compData = bytes.subarray(dataStart, dataStart + compSize);

    if (compMethod === 0) {
      entries.set(fileName, new TextDecoder('utf-8').decode(compData));
    } else if (compMethod === 8 && typeof DecompressionStream !== 'undefined') {
      try {
        const stream = new ReadableStream({
          start(controller) {
            controller.enqueue(compData);
            controller.close();
          },
        }).pipeThrough(new DecompressionStream('deflate-raw'));
        const decompressed = await new Response(stream).arrayBuffer();
        entries.set(fileName, new TextDecoder('utf-8').decode(decompressed));
      } catch {
        // ignore
      }
    }
    offset = dataStart + compSize;
  }
  return entries;
}

export function parseSpreadsheetTextToRows(text: string): string[][] {
  const trimmed = text.trim();
  if (trimmed.startsWith('<?xml') || trimmed.includes('<Workbook')) {
    const rowRegex = /<Row[^>]*>([\s\S]*?)<\/Row>/gi;
    const cellRegex = /<Cell[^>]*>[\s\S]*?<Data[^>]*>([\s\S]*?)<\/Data>[\s\S]*?<\/Cell>/gi;
    const rows: string[][] = [];
    let rowMatch: RegExpExecArray | null;
    while ((rowMatch = rowRegex.exec(trimmed)) !== null) {
      const rowContent = rowMatch[1]!;
      const rowCells: string[] = [];
      let cellMatch: RegExpExecArray | null;
      while ((cellMatch = cellRegex.exec(rowContent)) !== null) {
        const val = cellMatch[1]!
          .replace(/&amp;/g, '&')
          .replace(/&lt;/g, '<')
          .replace(/&gt;/g, '>')
          .replace(/&quot;/g, '"')
          .replace(/&apos;/g, "'");
        rowCells.push(val);
      }
      if (rowCells.length > 0) {
        rows.push(rowCells);
      }
    }
    return rows;
  }

  const delimiter = trimmed.includes('\t') && !trimmed.includes(',') ? '\t' : ',';
  const rows: string[][] = [];
  let currentRow: string[] = [];
  let currentField = '';
  let insideQuotes = false;
  let i = 0;

  while (i < trimmed.length) {
    const char = trimmed[i];
    const nextChar = trimmed[i + 1];

    if (insideQuotes) {
      if (char === '"') {
        if (nextChar === '"') {
          currentField += '"';
          i += 2;
          continue;
        } else {
          insideQuotes = false;
          i++;
          continue;
        }
      } else {
        currentField += char;
        i++;
        continue;
      }
    }

    if (char === '"') {
      insideQuotes = true;
      i++;
    } else if (char === delimiter) {
      currentRow.push(currentField);
      currentField = '';
      i++;
    } else if (char === '\r') {
      if (nextChar === '\n') i++;
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else if (char === '\n') {
      currentRow.push(currentField);
      rows.push(currentRow);
      currentRow = [];
      currentField = '';
      i++;
    } else {
      currentField += char;
      i++;
    }
  }

  if (currentField.length > 0 || currentRow.length > 0) {
    currentRow.push(currentField);
    rows.push(currentRow);
  }

  return rows;
}

export function parseSpreadsheetTextToObjects(text: string): ImportSheetRow[] {
  const rows = parseSpreadsheetTextToRows(text);
  if (rows.length === 0) return [];
  const header = rows[0]!.map((h) => h.trim());
  const objects: ImportSheetRow[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    if (row.length === 0 || (row.length === 1 && row[0]?.trim() === '')) continue;
    const obj: ImportSheetRow = {};
    for (let c = 0; c < header.length; c++) {
      const key = header[c]!;
      if (key) {
        obj[key] = row[c] ?? '';
      }
    }
    objects.push(obj);
  }
  return objects;
}

export async function parseBufferToRows(buffer: ArrayBuffer): Promise<string[][]> {
  const bytes = new Uint8Array(buffer);
  const isZip = bytes.length >= 4 && bytes[0] === 0x50 && bytes[1] === 0x4b && bytes[2] === 0x03 && bytes[3] === 0x04;
  if (isZip) {
    const entries = await unzipEntries(buffer);
    const sharedStringsXml = entries.get('xl/sharedStrings.xml') ?? '';
    const sharedStrings: string[] = [];
    if (sharedStringsXml) {
      const tRegex = /<t[^>]*>([\s\S]*?)<\/t>/gi;
      let tMatch: RegExpExecArray | null;
      while ((tMatch = tRegex.exec(sharedStringsXml)) !== null) {
        sharedStrings.push(
          tMatch[1]!
            .replace(/&amp;/g, '&')
            .replace(/&lt;/g, '<')
            .replace(/&gt;/g, '>')
            .replace(/&quot;/g, '"')
            .replace(/&apos;/g, "'"),
        );
      }
    }

    const sheetXml =
      entries.get('xl/worksheets/sheet1.xml') ??
      Array.from(entries.entries()).find(([k]) => k.startsWith('xl/worksheets/'))?.[1] ??
      '';
    if (sheetXml) {
      const rows: string[][] = [];
      const rowRegex = /<row[^>]*>([\s\S]*?)<\/row>/gi;
      let rMatch: RegExpExecArray | null;
      while ((rMatch = rowRegex.exec(sheetXml)) !== null) {
        const rowContent = rMatch[1]!;
        const cells: string[] = [];
        const cellRegex = /<c\b([^>]*)>([\s\S]*?)<\/c>/gi;
        let cMatch: RegExpExecArray | null;
        while ((cMatch = cellRegex.exec(rowContent)) !== null) {
          const attrs = cMatch[1]!;
          const body = cMatch[2]!;
          const typeMatch = /\bt="([^"]*)"/.exec(attrs);
          const type = typeMatch ? typeMatch[1] : '';

          let val = '';
          const vMatch = /<v>([\s\S]*?)<\/v>/.exec(body);
          if (vMatch) {
            val = vMatch[1]!;
          } else {
            const isMatch = /<is>[\s\S]*?<t[^>]*>([\s\S]*?)<\/t>[\s\S]*?<\/is>/.exec(body);
            if (isMatch) val = isMatch[1]!;
          }

          if (type === 's') {
            const idx = parseInt(val, 10);
            val = Number.isFinite(idx) && sharedStrings[idx] !== undefined ? sharedStrings[idx]! : val;
          } else {
            val = val
              .replace(/&amp;/g, '&')
              .replace(/&lt;/g, '<')
              .replace(/&gt;/g, '>')
              .replace(/&quot;/g, '"')
              .replace(/&apos;/g, "'");
          }
          cells.push(val);
        }
        if (cells.length > 0) rows.push(cells);
      }
      return rows;
    }
  }

  const text = new TextDecoder('utf-8').decode(bytes);
  return parseSpreadsheetTextToRows(text);
}

export async function parseBufferToObjects(buffer: ArrayBuffer): Promise<Record<string, unknown>[]> {
  const rows = await parseBufferToRows(buffer);
  if (rows.length === 0) return [];
  const header = rows[0]!.map((h) => h.trim());
  const objects: Record<string, unknown>[] = [];
  for (let r = 1; r < rows.length; r++) {
    const row = rows[r]!;
    if (row.length === 0 || (row.length === 1 && row[0]?.trim() === '')) continue;
    const obj: Record<string, unknown> = {};
    for (let c = 0; c < header.length; c++) {
      const key = header[c]!;
      if (key) obj[key] = row[c] ?? '';
    }
    objects.push(obj);
  }
  return objects;
}

/** Read an uploaded `.xlsx` / `.csv` file into plain rows. */
