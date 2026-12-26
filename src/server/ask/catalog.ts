import "server-only";
import type { ReadOnlyDb } from "@/server/db";

// What the AI is told about the data: the views of schema "ask" with their comments (written in the migration that
// creates them, so the description lives next to the SQL) and the names in use (years, classes, fee types…).

const PERSONAL = "[personal]";

export type Catalog = {
  /** The views as text for the AI */
  text: string;
  /** "view oid:column number" → is it personal */
  columns: Map<string, boolean>;
  personalNames: Set<string>;
};

type ColumnRow = { oid: number; view: string; about: string | null; attnum: number; name: string; type: string; comment: string | null };

export async function loadCatalog(db: ReadOnlyDb): Promise<Catalog> {
  const rows = await db.query<ColumnRow>(
    `select c.oid::int8 as oid, c.relname as view, obj_description(c.oid, 'pg_class') as about, a.attnum,
            a.attname as name, format_type(a.atttypid, null) as type, col_description(c.oid, a.attnum) as comment
       from pg_class c
       join pg_namespace n on n.oid = c.relnamespace
       join pg_attribute a on a.attrelid = c.oid and a.attnum > 0 and not a.attisdropped
      where n.nspname = 'ask' and c.relkind = 'v'
      order by c.oid, a.attnum`,
  );
  const columns = new Map<string, boolean>();
  const personalNames = new Set<string>();
  const views = new Map<string, string[]>();
  for (const r of rows) {
    const personal = r.comment?.startsWith(PERSONAL) ?? false;
    columns.set(`${r.oid}:${r.attnum}`, personal);
    if (personal) personalNames.add(r.name);
    if (!views.has(r.view)) views.set(r.view, [`ask.${r.view}: ${r.about ?? ""}`]);
    views.get(r.view)!.push(`  ${r.name} ${r.type}${r.comment ? ` -- ${r.comment}` : ""}`);
  }
  return { text: [...views.values()].map((v) => v.join("\n")).join("\n\n"), columns, personalNames };
}

/** Names in use, so that "class 5" or "bus fee" in a question becomes the name the school uses. */
export async function loadNames(db: ReadOnlyDb) {
  const [names] = await db.query<{ today: string; years: string | null; classes: string | null; installments: string | null; fee_types: string | null }>(
    `select ask.today() as today,
            (select string_agg(year || case when is_current_year then ' (current)' else '' end, ', ' order by start_date) from ask.years) as years,
            (select string_agg(class, ', ' order by class_order) from ask.classes) as classes,
            (select string_agg(installment_no || ' = ' || installment || ' (due ' || due_date || ')', ', ' order by installment_no)
               from ask.installments where is_current_year) as installments,
            (select string_agg(distinct fee_type, ', ') from ask.fee_lines) as fee_types`,
  );
  return names;
}
