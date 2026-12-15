// Node-only D1 adapter for isolated tests and the local preview.
import { readFileSync } from 'node:fs';
import { DatabaseSync } from 'node:sqlite';

export function database(seed) {
  const sql = new DatabaseSync(':memory:');
  const schema = readFileSync(new URL('schema.sql', import.meta.url), 'utf8');
  sql.exec(schema);
  sql.exec(schema);
  if (seed) seed(sql);
  return {
    prepare(text) {
      const statement = sql.prepare(text.replaceAll(/\?(\d+)/g, ':p$1'));
      let params = [];
      return {
        bind(...args) {
          params = /:p\d/.test(statement.sourceSQL)
            ? [Object.fromEntries(args.map((value, i) => ['p' + (i + 1), value]))] : args;
          return this;
        },
        run: () => ({ results: statement.all(...params).map(row => ({ ...row })) })
      };
    },
    batch(items) {
      sql.exec('BEGIN');
      try {
        const results = items.map(statement => statement.run());
        sql.exec('COMMIT');
        return results;
      } catch (e) {
        sql.exec('ROLLBACK');
        throw e;
      }
    }
  };
}
