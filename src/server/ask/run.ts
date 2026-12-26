import "server-only";
import type { FieldDef } from "pg";
import { isDbError, readOnly } from "@/server/db";
import type { Catalog } from "@/server/ask/catalog";
import { checkSql, type CheckedSql } from "@/server/ask/guard";

/** Rows shown to the user at most, and rows the AI sees of them. */
export const MAX_ROWS = 1000;
const MAX_PREVIEW = 60;

// type oids whose values say nothing about who a row is about
const PLAIN_TYPES = new Set([16, 20, 21, 23, 700, 701, 1700, 1082, 1114, 1184]);
const TEXT_TYPES = new Set([18, 19, 25, 1042, 1043]);
const UUID = 2950;

export type QueryResult = {
  id: string;
  sql: string;
  columns: { name: string; kind: "plain" | "personal" | "id" }[];
  rows: unknown[][];
  /** There were more rows than MAX_ROWS */
  truncated: boolean;
};

/** An error the AI can correct (its message never contains a value from the database). */
export class QueryError extends Error {}

export async function runQuery(userId: string, id: string, input: string, catalog: Catalog): Promise<QueryResult> {
  let checked: CheckedSql;
  try {
    checked = checkSql(input);
  } catch (e) {
    throw new QueryError((e as Error).message);
  }
  try {
    const { fields, rows } = await readOnly(userId, (db) => db.table(`select * from (\n${checked.sql}\n) as answer limit ${MAX_ROWS + 1}`));
    const names = fields.map((f) => f.name);
    const twice = names.find((n, i) => names.indexOf(n) !== i);
    if (twice) throw new QueryError(`Two columns are called "${twice}". Give each column its own name.`);
    return {
      id,
      sql: checked.sql,
      columns: fields.map((f) => ({ name: f.name, kind: kindOf(f, checked, catalog) })),
      rows: rows.slice(0, MAX_ROWS),
      truncated: rows.length > MAX_ROWS,
    };
  } catch (e) {
    if (!isDbError(e)) throw e;
    if (e.code === "57014") throw new QueryError("The query took too long. Make it simpler or filter by year.");
    if (e.code?.startsWith("42")) throw new QueryError(`${e.message}${e.hint ? ` (${e.hint})` : ""}`);
    if (e.code?.startsWith("22") || e.code?.startsWith("21")) throw new QueryError(`The query failed on the data (${e.code}): check divisions by zero, casts and subqueries that return several rows.`);
    throw e;
  }
}

/**
 * Personal columns are recognised by the view column they come from. A text that is worked out (concat, min, a CASE…)
 * has no such origin: it is treated as personal when the query touches any personal column at all.
 */
function kindOf(field: FieldDef, checked: CheckedSql, catalog: Catalog): QueryResult["columns"][number]["kind"] {
  if (field.dataTypeID === UUID) return "id";
  const known = catalog.columns.get(`${field.tableID}:${field.columnID}`);
  if (known !== undefined) return known ? "personal" : "plain";
  if (PLAIN_TYPES.has(field.dataTypeID)) return "plain";
  if (!TEXT_TYPES.has(field.dataTypeID)) return "personal"; // arrays, whole rows, …
  return checked.star || [...checked.names].some((n) => catalog.personalNames.has(n)) ? "personal" : "plain";
}

/** What the AI gets to see: the first rows, with a placeholder where a personal value stands. */
export function previewFor(result: QueryResult): string {
  const shown = result.columns.map((c, i) => ({ ...c, i })).filter((c) => c.kind !== "id");
  return JSON.stringify({
    query: result.id,
    row_count: result.truncated ? `more than ${MAX_ROWS}` : result.rows.length,
    columns: shown.map((c) => c.name),
    rows: result.rows.slice(0, MAX_PREVIEW).map((row, r) =>
      shown.map((c) => {
        const v = row[c.i];
        if (v === null) return null;
        // a phone number that was turned into a number
        const phone = typeof v === "number" && v >= 1e9 && Number.isInteger(v);
        return c.kind === "personal" || phone ? `{{${result.id}.r${r + 1}.${c.name}}}` : v;
      }),
    ),
    ...(result.rows.length > MAX_PREVIEW ? { note: `Only the first ${MAX_PREVIEW} rows are listed here; the user sees them all.` } : {}),
  });
}

const PLACEHOLDER = /\{\{\s*(q\d+)\.r(\d+)\.([^{}]+?)\s*\}\}/g;

/** The AI's own text without placeholders, for the next question of the chat (its result ids start again at q1). */
export const withoutPlaceholders = (text: string) => text.replace(PLACEHOLDER, "[hidden]");

/** Put the real values back where the AI wrote a placeholder. */
export function fillIn(text: string, results: Map<string, QueryResult>): string {
  return text.replace(PLACEHOLDER, (_, id: string, r: string, name: string) => {
    const result = results.get(id);
    const col = result?.columns.findIndex((c) => c.name === name) ?? -1;
    const v = col < 0 ? null : result!.rows[Number(r) - 1]?.[col];
    return v === null || v === undefined ? "—" : String(v);
  });
}
