/**
 * Lightweight, zero-dependency RFC-4180 delimited text (TSV / CSV) parser
 * for client-side preview and conversion in the SSSOM builder wizard.
 */

export type Delimiter = "\t" | ",";
export type DelimiterChoice = "auto" | Delimiter;

export interface ParsedTable {
  delimiter: Delimiter;
  headers: string[];
  rows: string[][];
  skippedCommentLines: number;
}

/**
 * Strips a leading UTF-8 BOM if present and normalises CRLF/CR to LF.
 */
export function normaliseText(raw: string): string {
  const withoutBom = raw.startsWith("\uFEFF") ? raw.slice(1) : raw;
  return withoutBom.replace(/\r\n/g, "\n").replace(/\r/g, "\n");
}

/**
 * Strips leading `#`-prefixed comment/metadata lines (e.g. from partial SSSOM
 * files or annotated TSV exports) before parsing the tabular body.
 */
function stripLeadingCommentLines(text: string): {
  body: string;
  skippedCommentLines: number;
} {
  let pos = 0;
  let skipped = 0;
  while (pos < text.length && text[pos] === "#") {
    const nl = text.indexOf("\n", pos);
    skipped += 1;
    if (nl === -1) {
      return { body: "", skippedCommentLines: skipped };
    }
    pos = nl + 1;
  }
  return { body: text.slice(pos), skippedCommentLines: skipped };
}

/**
 * Guesses whether a delimited file is tab-separated or comma-separated by
 * inspecting the header line (ignoring characters inside double quotes).
 */
export function detectDelimiter(body: string): Delimiter {
  const firstNewline = body.indexOf("\n");
  const firstLine = firstNewline === -1 ? body : body.slice(0, firstNewline);
  let tabs = 0;
  let commas = 0;
  let inQuotes = false;

  for (let i = 0; i < firstLine.length; i++) {
    const ch = firstLine[i];
    if (ch === '"') {
      inQuotes = !inQuotes;
    } else if (!inQuotes) {
      if (ch === "\t") tabs += 1;
      else if (ch === ",") commas += 1;
    }
  }

  return tabs >= commas ? "\t" : ",";
}

/**
 * Parses RFC-4180 delimited text (supporting quoted fields, escaped `""`,
 * and embedded newlines inside quotes).
 */
function parseRecords(text: string, delimiter: Delimiter): string[][] {
  const records: string[][] = [];
  let row: string[] = [];
  let field = "";
  let inQuotes = false;
  let i = 0;
  const len = text.length;

  while (i < len) {
    const ch = text[i];

    if (inQuotes) {
      if (ch === '"') {
        if (i + 1 < len && text[i + 1] === '"') {
          field += '"';
          i += 2;
        } else {
          inQuotes = false;
          i += 1;
        }
      } else {
        field += ch;
        i += 1;
      }
      continue;
    }

    if (ch === '"' && field.length === 0) {
      inQuotes = true;
      i += 1;
    } else if (ch === delimiter) {
      row.push(field);
      field = "";
      i += 1;
    } else if (ch === "\n") {
      row.push(field);
      // Skip completely blank trailing/empty lines.
      if (row.length > 1 || row[0].trim() !== "") {
        records.push(row);
      }
      row = [];
      field = "";
      i += 1;
    } else {
      field += ch;
      i += 1;
    }
  }

  if (field.length > 0 || row.length > 0) {
    row.push(field);
    if (row.length > 1 || row[0].trim() !== "") {
      records.push(row);
    }
  }

  return records;
}

/**
 * Ensures every header cell has a unique, non-empty name so it can be cleanly
 * referenced in dropdowns and column mappings.
 */
function deduplicateHeaders(rawHeaders: string[]): string[] {
  const seen = new Map<string, number>();
  return rawHeaders.map((raw, index) => {
    const base = raw.trim() || `Column ${index + 1}`;
    const count = seen.get(base) ?? 0;
    seen.set(base, count + 1);
    return count === 0 ? base : `${base} (${count + 1})`;
  });
}

export function parseDelimitedText(
  rawText: string,
  delimiterChoice: DelimiterChoice = "auto",
): ParsedTable {
  const normalised = normaliseText(rawText);
  const { body, skippedCommentLines } = stripLeadingCommentLines(normalised);
  const delimiter: Delimiter =
    delimiterChoice === "auto" ? detectDelimiter(body) : delimiterChoice;

  const records = parseRecords(body, delimiter);
  if (records.length === 0) {
    return { delimiter, headers: [], rows: [], skippedCommentLines };
  }

  const headers = deduplicateHeaders(records[0]);
  const rows = records.slice(1).map((record) => {
    if (record.length === headers.length) return record;
    if (record.length < headers.length) {
      return [...record, ...Array(headers.length - record.length).fill("")];
    }
    return record.slice(0, headers.length);
  });

  return { delimiter, headers, rows, skippedCommentLines };
}
