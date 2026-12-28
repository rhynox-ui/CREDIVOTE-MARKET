// A small stand-in for Cloudflare D1 on Node's own SQLite. batch() is one transaction, as on D1.
import {DatabaseSync} from "node:sqlite";
export function fakeD1() {
  const raw = new DatabaseSync(":memory:");
  const make = (sql: string, args: unknown[] = []) => {
    const run = () => {
      const st = raw.prepare(sql);
      const reads = /^\s*(select|with)/i.test(sql) || /returning/i.test(sql);
      // D1 allows ?1 ?1 with one value, node:sqlite too.
      if (reads) { const results = st.all(...(args as never[])).map((r) => ({...(r as object)})); return {results, meta: {changes: 0}}; }
      const r = st.run(...(args as never[]));
      return {results: [], meta: {changes: Number(r.changes)}};
    };
    return {
      bind: (...a: unknown[]) => make(sql, a), go: run,
      all: async () => run(), run: async () => run(), first: async () => run().results[0] ?? null,
    };
  };
  const db = {
    prepare: (sql: string) => make(sql),
    async batch(list: ReturnType<typeof make>[]) {
      raw.exec("BEGIN");
      try { const r = list.map((s) => s.go()); raw.exec("COMMIT"); return r; } catch (e) { raw.exec("ROLLBACK"); throw e; }
    },
  };
  return db as unknown as D1Database;
}
