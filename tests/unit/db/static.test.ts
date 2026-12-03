/** Static checks on the SQL text and TS types. Run on every `pnpm test`, no database needed. */
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { describe, expect, it } from 'vitest';
import { MIGRATIONS_DIR, migrationFiles } from '../../db/harness';

const sql = migrationFiles().map((f) => ({
  f,
  text: readFileSync(join(MIGRATIONS_DIR, f), 'utf8'),
}));
const all = sql.map((s) => s.text).join('\n');
// comments may legitimately mention grants and credentials; checks on behaviour look at code only
const code = all.replace(/--[^\n]*/g, '');

describe('migration files', () => {
  it('are named with ordered 14-digit versions', () => {
    const names = migrationFiles();
    expect(names.length).toBeGreaterThanOrEqual(8);
    for (const n of names) expect(n).toMatch(/^\d{14}_[a-z0-9_]+\.sql$/);
    expect([...names].sort()).toEqual(names);
  });

  it('contain no secrets or credentials', () => {
    expect(all).not.toMatch(/eyJ[A-Za-z0-9_-]{20,}/); // JWT
    expect(code).not.toMatch(/sb_secret_|service_role_key|password\s+'[^']+'/i);
    expect(all).not.toMatch(/postgres(ql)?:\/\/[^\s'"]+:[^\s'"@]+@/);
  });

  it('every public table created enables RLS in the same migration (TEN-08, static half)', () => {
    for (const { f, text } of sql) {
      const created = [...text.matchAll(/create table (?:if not exists )?public\.(\w+)/g)].map(
        (m) => m[1]!,
      );
      for (const t of created) {
        const direct = new RegExp(`alter table public\\.${t} enable row level security`).test(text);
        // migrations that loop over a table-name array enable RLS dynamically
        const looped =
          new RegExp(`array\\[[^\\]]*'${t}'`, 's').test(text) &&
          /enable row level security/.test(text);
        expect(direct || looped, `${f}: ${t}`).toBe(true);
      }
    }
  });

  it('every SECURITY DEFINER function sets search_path', () => {
    for (const { f, text } of sql) {
      const defs = text.split(/create or replace function|create function/i).slice(1);
      for (const d of defs) {
        const header = d.slice(0, d.search(/\bas \$\$|\bas \$[a-z]+\$/i));
        if (/security definer/i.test(header))
          expect(header, `${f}: ${header.slice(0, 60)}`).toMatch(/set search_path\s*=\s*''/i);
      }
    }
  });

  it('never grants anything to anon', () => {
    expect(code).not.toMatch(/grant [^;]*\bto\b[^;]*\banon\b/i);
  });

  it('never grants ALL, DELETE or INSERT table-wide on tenant tables to authenticated beyond the documented ones', () => {
    const wide = [
      ...code.matchAll(
        /grant ([^;]*?) on (?:table )?public\.(\w+)[^;]* to [^;]*\bauthenticated\b[^;]*;/gi,
      ),
    ]
      .filter((m) => !/\(/.test(m[1]!)) // column-level grants are fine
      .map((m) => `${m[1]!.trim().toLowerCase()} on ${m[2]}`);
    const allowed = new Set([
      'select on orgs',
      'delete on orgs',
      'select, insert, delete on org_members',
      'select on sites',
      'select on site_verifications',
      'select on resources',
      'select on entitlements',
      'select on issues',
      'select on issue_events',
      'select on alerts_outbox',
      'select, delete on notification_prefs',
      'select on audit_log',
    ]);
    const unexpected = wide.filter((w) => !allowed.has(w) && !/^select on /.test(w));
    expect(unexpected).toEqual([]);
  });

  it('TS enum unions in src/lib/db/types.ts cover every SQL enum value', () => {
    const ts = readFileSync(
      join(MIGRATIONS_DIR, '..', '..', 'src', 'lib', 'db', 'types.ts'),
      'utf8',
    );
    for (const m of code.matchAll(/create type (\w+) as enum \(([^)]*)\)/g)) {
      for (const v of m[2]!.matchAll(/'(\w+)'/g))
        expect(ts, `${m[1]}.${v[1]}`).toContain(`'${v[1]}'`);
    }
  });
});
