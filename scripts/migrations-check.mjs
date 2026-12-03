#!/usr/bin/env node
/**
 * Migration workflow helper (10-cicd.md "Migration workflow").
 *
 *   node scripts/migrations-check.mjs                 list migrations, flag destructive statements
 *   node scripts/migrations-check.mjs --applied a,b   treat these file names as applied; list only pending
 *   node scripts/migrations-check.mjs --applied-file applied.txt   same, one name per line
 *   node scripts/migrations-check.mjs --allow-destructive          permit destructive statements
 *
 * Exit 1 if a PENDING migration contains a destructive statement and --allow-destructive is absent,
 * or if file names are malformed / out of order. Prints the pending list for the PR (record the pg_dump location).
 * Never connects to a database. Pass the applied list from `supabase migration list` or
 * `select version from supabase_migrations.schema_migrations` (verify the table name for your CLI version).
 */
import { readdirSync, readFileSync, existsSync } from 'node:fs';
import { join } from 'node:path';

const args = process.argv.slice(2);
const flag = (n) => args.includes(n);
const val = (n) => {
  const i = args.indexOf(n);
  return i >= 0 ? args[i + 1] : undefined;
};
const dir = val('--dir') ?? 'supabase/migrations';
const allow = flag('--allow-destructive');

let applied = new Set();
const appliedArg = val('--applied');
const appliedFile = val('--applied-file');
const norm = (s) => s.trim().replace(/\.sql$/, '');
if (appliedArg) applied = new Set(appliedArg.split(',').map(norm).filter(Boolean));
if (appliedFile) {
  if (!existsSync(appliedFile)) fail(`applied file not found: ${appliedFile}`);
  applied = new Set(readFileSync(appliedFile, 'utf8').split('\n').map(norm).filter(Boolean));
}

const DESTRUCTIVE = [
  [/\bdrop\s+(table|schema|column|type|function|policy|index|view|trigger|extension)\b/i, 'DROP'],
  [/(^|;)\s*truncate\b/i, 'TRUNCATE'],
  [/\bdelete\s+from\b(?![^;]*\bwhere\b)/i, 'DELETE without WHERE'],
  [
    /\balter\s+table\b[^;]*\b(drop\s+column|alter\s+column\s+[^;]*\btype\b)/i,
    'ALTER COLUMN DROP/TYPE',
  ],
  [/\balter\s+table\b[^;]*\brename\b/i, 'RENAME'],
  [/\bdisable\s+row\s+level\s+security\b/i, 'DISABLE RLS'],
];

function fail(msg) {
  console.error(`migrations-check: ${msg}`);
  process.exit(1);
}

/** Strip comments and string literals so keywords in them do not trigger. */
function strip(sql) {
  return sql
    .replace(/\/\*[\s\S]*?\*\//g, ' ')
    .replace(/--[^\n]*/g, ' ')
    .replace(/\$([A-Za-z_]*)\$[\s\S]*?\$\1\$/g, (m) => m) // keep dollar-quoted bodies: functions may hide DROPs
    .replace(/'(?:[^']|'')*'/g, "''");
}

if (!existsSync(dir)) fail(`directory not found: ${dir}`);
const files = readdirSync(dir)
  .filter((f) => f.endsWith('.sql'))
  .sort();
const bad = files.filter((f) => !/^\d{14}_[a-z0-9_]+\.sql$/.test(f));
if (bad.length) fail(`malformed names (want <14-digit-timestamp>_<name>.sql): ${bad.join(', ')}`);

const lastApplied = [...applied].sort().at(-1);
const pending = files.filter((f) => !applied.has(norm(f)));
if (lastApplied && pending.some((f) => norm(f) < lastApplied)) {
  fail(
    'a pending migration sorts before an applied one (out-of-order); rename with a newer timestamp',
  );
}

console.log(`${files.length} migration file(s), ${pending.length} pending`);
let blocked = 0;
for (const f of pending) {
  const hits = DESTRUCTIVE.filter(([re]) => re.test(strip(readFileSync(join(dir, f), 'utf8')))).map(
    ([, l]) => l,
  );
  console.log(
    `  ${hits.length ? '!' : '-'} ${f}${hits.length ? `  [destructive: ${hits.join(', ')}]` : ''}`,
  );
  if (hits.length) blocked++;
}
if (blocked && !allow) {
  fail(
    `${blocked} pending migration(s) contain destructive statements. Take a pg_dump of affected tables, record it in the PR, then re-run with --allow-destructive.`,
  );
}
if (blocked) console.log('destructive statements allowed by --allow-destructive');
