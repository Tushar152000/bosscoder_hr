/**
 * Rewrite the founders' employee sheet from hr_employees now, instead of waiting for
 * the next save or the morning cron. Runs the portal's own code
 * (src/lib/sheets/employee-sheet.ts), so the result is identical. Needs Node 23.6+.
 *
 *   node --env-file=.env.local scripts/sync-employee-sheet.mjs --dry-run
 *   node --env-file=.env.local scripts/sync-employee-sheet.mjs
 *   … --seed=rows.json   starting rows ({employees,left,changes,toFix}) for a sheet
 *                        that has no Employees tab yet
 */
import { existsSync, readFileSync } from 'node:fs';
import { registerHooks } from 'node:module';

// Resolve the app's "@/…" and extensionless imports, and drop the server-only guard.
const src = new URL('../src/', import.meta.url);
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === 'server-only') return { url: 'data:text/javascript,', shortCircuit: true };
    const base = specifier.startsWith('@/') ? new URL(specifier.slice(2), src)
      : specifier.startsWith('.') && context.parentURL?.startsWith(src.href) ? new URL(specifier, context.parentURL) : null;
    const file = base && ['.ts', '.tsx', '/index.ts'].map((x) => new URL(base.href + x)).find((u) => existsSync(u));
    return next(file ? file.href : specifier, context);
  },
});

const dryRun = process.argv.includes('--dry-run');
const seedPath = process.argv.find((a) => a.startsWith('--seed='))?.slice(7);
const { runEmployeeSheetSync } = await import('../src/lib/sheets/employee-sheet.ts');
const data = await runEmployeeSheetSync({ dryRun, seed: seedPath ? JSON.parse(readFileSync(seedPath, 'utf8')) : undefined });
if (!data) console.log('EMPLOYEE_SHEET_ID is "off" — nothing to do.');
else {
  const counts = {};
  for (const { cells: c } of data.employees) counts[`${c[9]} · ${c[4]}`] = (counts[`${c[9]} · ${c[4]}`] ?? 0) + 1;
  console.table(counts);
  console.log(`${dryRun ? 'Dry run, nothing written' : '✓ Written'}: ${data.employees.length} employees, ${data.left.length} left, ${data.changes.length} changes`);
  for (const r of data.toFix) console.log(`  ${r[0]}. ${r[1]}: ${r[2]}`);
}
process.exit(0);
