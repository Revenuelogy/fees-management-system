import "server-only";

// First of the three locks on SQL written by the AI. The other two are in the database: the transaction is READ ONLY
// and runs as fees_ai_reader, a role that can only select from the views of schema "ask" (see readOnly() in db.ts and
// db/migrations/*_ask_ai.sql). Those two already make a change impossible. This check is here for what a role cannot
// be kept from: calling built-in functions (set_config, pg_sleep, …) and reading the system catalogs.

/** Built-in functions a query may call. Everything else is refused, so a new Postgres function is never open by accident. */
const FUNCTIONS = new Set(
  `count sum avg min max round ceil ceiling floor abs trunc mod power sqrt greatest least coalesce nullif
   percentile_cont percentile_disc mode stddev stddev_pop stddev_samp variance corr width_bucket
   string_agg array_agg bool_and bool_or every
   row_number rank dense_rank percent_rank cume_dist ntile lag lead first_value last_value nth_value
   upper lower initcap trim btrim ltrim rtrim length char_length left right substring substr position strpos replace
   split_part concat concat_ws
   to_char to_date date_trunc date_part extract age make_date make_interval generate_series
   cast numeric decimal varchar char`.split(/\s+/),
);

/** Words of the language that may stand before a bracket. */
const KEYWORDS = new Set(
  `select from where and or not in exists any all some as on using by over filter within group partition when then else case
   having values union intersect except distinct lateral join with between like ilike limit offset is similar order rollup
   cube sets grouping`.split(/\s+/),
);

const FORBIDDEN = new Set(
  "insert update delete merge truncate alter drop create grant revoke copy into lock recursive operator".split(" "),
);

const TOKEN = /\s+|'(?:[^']|'')*'|"(?:[^"]|"")*"|\d+(?:\.\d+)?|[A-Za-z_][A-Za-z0-9_]*|::|[^\s]/y;

export type CheckedSql = {
  /** The statement without a closing semicolon */
  sql: string;
  /** Every name in it, lower case, quoted ones included */
  names: Set<string>;
  /** Has a "*" that stands for columns (not count(*) or a multiplication) */
  star: boolean;
};

/** Refuses anything but one plain SELECT. The message goes back to the AI, which then corrects its query. */
export function checkSql(input: string): CheckedSql {
  const sql = input.trim().replace(/;\s*$/, "");
  if (sql.length > 8000) throw new Error("The query is too long.");

  const tokens: string[] = [];
  TOKEN.lastIndex = 0;
  while (TOKEN.lastIndex < sql.length) {
    const m = TOKEN.exec(sql);
    if (!m) throw new Error("The query could not be read.");
    const t = m[0];
    if (/^\s/.test(t)) continue;
    if (t === "'" || t === '"') throw new Error("A quote is not closed.");
    if (t === ";") throw new Error("Send one statement only.");
    if (t === "$" || t === "\\" || (t.length === 1 && t.charCodeAt(0) > 126)) throw new Error(`"${t}" is not allowed outside quotes.`);
    // E'…', B'…', U&'…': other quoting rules than the ones read here
    if (t[0] === "'" && /(&|(^|[^A-Za-z0-9_])[ebxn])$/i.test(sql.slice(0, m.index))) {
      throw new Error("Use plain '…' strings.");
    }
    const before = tokens.at(-1);
    if ((t === "-" && before === "-" && sql[m.index - 1] === "-") || (t === "*" && before === "/" && sql[m.index - 1] === "/")) {
      throw new Error("Leave out comments.");
    }
    tokens.push(t);
  }

  const lower = tokens.map((t) => (/^[A-Za-z_]/.test(t) ? t.toLowerCase() : t));
  if (lower[0] !== "select" && lower[0] !== "with") throw new Error("Only a SELECT query is allowed.");

  const names = new Set<string>();
  let depth = 0;
  let star = false;
  lower.forEach((t, i) => {
    const prev = lower[i - 1];
    if (t === "(") depth++;
    if (t === ")" && --depth < 0) throw new Error("The brackets do not match.");
    if (t === "*" && (prev === "select" || prev === "distinct" || prev === "all" || prev === "," || prev === ".")) star = true;

    const quoted = t[0] === '"';
    if (!quoted && !/^[a-z_]/.test(t)) return;
    const name = quoted ? t.slice(1, -1).replace(/""/g, '"').toLowerCase() : t;
    names.add(name);
    if (name.startsWith("pg_") || name === "information_schema") throw new Error(`"${name}" cannot be read. Use the ask views.`);
    if (!quoted && FORBIDDEN.has(t)) throw new Error(`"${t}" is not allowed: this is a read-only SELECT.`);

    if (lower[i + 1] !== "(") return;
    if (prev === "." && t === "today" && lower[i - 2] === "ask") return;
    if (prev === "as" || prev === "::") return; // an alias with column names, or a type such as numeric(10, 2)
    if (quoted || prev === "." || !(FUNCTIONS.has(t) || KEYWORDS.has(t))) {
      throw new Error(`The function ${name}() is not allowed. Allowed: ${[...FUNCTIONS].join(", ")}.`);
    }
  });
  if (depth !== 0) throw new Error("The brackets do not match.");
  return { sql, names, star };
}
