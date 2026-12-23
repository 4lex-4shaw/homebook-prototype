#!/usr/bin/env node
import { readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, dirname } from 'node:path';
import { fileURLToPath } from 'node:url';

const ROOT = dirname(fileURLToPath(import.meta.url));
const dir = join(ROOT, 'results');
const files = readdirSync(dir).filter((name) => name.endsWith('.json') && name !== 'summary.json');
const rows = [];
for (const file of files) {
  const data = JSON.parse(readFileSync(join(dir, file), 'utf8'));
  for (const row of data.results || []) rows.push(row);
}

function key(row) {
  return `${row.persona} | ${row.screen}`;
}

const screens = new Map();
for (const row of rows) {
  const k = key(row);
  if (!screens.has(k)) screens.set(k, { persona: row.persona, screen: row.screen, route: row.route, pr: [], main: [] });
  const bucket = row.build === 'main' ? screens.get(k).main : screens.get(k).pr;
  bucket.push(row);
}

const summary = {
  files,
  totalRows: rows.length,
  overflowRows: rows.filter((r) => r.overflow).length,
  errorRows: rows.filter((r) => r.error).length,
  screens: [...screens.values()].map((screen) => {
    const pack = (list) => {
      const overflows = list.filter((r) => r.overflow);
      return {
        tested: list.length,
        overflowCount: overflows.length,
        widths: [...new Set(overflows.map((r) => r.width))].sort((a, b) => a - b),
        engines: [...new Set(overflows.map((r) => r.engine))],
        docOverflow: overflows.some((r) => r.docOverflow || r.bodyOverflow),
        elements: [...new Set(overflows.flatMap((r) => (r.overflowing || []).slice(0, 5).map((el) => el.selector)))].slice(0, 8),
        errors: list.filter((r) => r.error).map((r) => r.error),
      };
    };
    return {
      persona: screen.persona,
      screen: screen.screen,
      route: screen.route,
      pr: pack(screen.pr),
      main: pack(screen.main),
    };
  }).sort((a, b) => `${a.persona}${a.screen}`.localeCompare(`${b.persona}${b.screen}`)),
};

writeFileSync(join(dir, 'summary.json'), JSON.stringify(summary, null, 2));
const overflowing = summary.screens.filter((s) => s.pr.overflowCount || s.main.overflowCount);
console.log(JSON.stringify({
  files: summary.files,
  totalRows: summary.totalRows,
  overflowRows: summary.overflowRows,
  errorRows: summary.errorRows,
  overflowingScreens: overflowing.length,
}, null, 2));
for (const screen of overflowing) {
  console.log(`${screen.persona} ${screen.screen}: PR ${screen.pr.overflowCount}/${screen.pr.tested} [${screen.pr.widths.join(',')}|${screen.pr.engines.join(',')}] MAIN ${screen.main.overflowCount}/${screen.main.tested} [${screen.main.widths.join(',')}|${screen.main.engines.join(',')}] els=${(screen.pr.elements[0] || screen.main.elements[0] || '')}`);
}
