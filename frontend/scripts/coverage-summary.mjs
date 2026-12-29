// Turns coverage/coverage-summary.json into a table for a CI run's Summary page (#305).
import { readFileSync } from 'node:fs';
import { relative } from 'node:path';

const { total, ...files } = JSON.parse(readFileSync('coverage/coverage-summary.json', 'utf8'));
const row = (name, c) => `| ${name} | ${c.lines.pct}% | ${c.branches.pct}% |`;
const lowest = Object.entries(files).filter(([, c]) => c.lines.pct < 100)
  .sort(([, a], [, b]) => a.lines.pct - b.lines.pct);
console.log(['## Frontend coverage (unit tests only; the browser tests aren\'t counted)', '',
  '| File | Lines | Branches |', '| --- | ---: | ---: |', row('**All files**', total),
  ...lowest.map(([path, c]) => row(relative(process.cwd(), path), c))].join('\n'));
