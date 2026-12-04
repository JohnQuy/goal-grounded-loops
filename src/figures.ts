/** Renders figures/*.svg from results/. Run after src/run.ts. */
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { C, barChart, lineChart } from './svgchart.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
mkdirSync(join(ROOT, 'figures'), { recursive: true });
const [head, ...lines] = readFileSync(join(ROOT, 'results/trajectories.csv'), 'utf8').trim().split('\n');
const cols = (head ?? '').split(',');
const rows = lines.map((l) => l.split(',').map(Number));
const series = (col: string) => {
  const i = cols.indexOf(col);
  if (i < 0) throw new Error(`missing column ${col}`);
  return rows.map((r) => [r[0] ?? 0, r[i] ?? 0] as [number, number]);
};

writeFileSync(join(ROOT, 'figures/fig1-uplift-over-cycles.svg'), lineChart({
  title: 'Goal-grounded loops keep improving for 1,000 cycles; plain agent loops stall',
  subtitle: 'True KPI uplift (50-cycle mean), 20 seeds, same £3k/month budget. Dotted lines: market shifts.',
  xLabel: 'Improvement cycle (≈ days)', yLabel: 'KPI uplift',
  xMin: 0, xMax: 1000, yMin: -10, yMax: 50, xTicks: [0, 200, 400, 600, 800, 1000], yTicks: [-10, 0, 10, 20, 30, 40, 50],
  vlines: [200, 400, 600, 800], hlines: [{ y: 25, label: 'goal (+25)' }],
  series: [
    { name: 'Goal charter + structured memory|≈6.7k context tokens/cycle', color: C.s1, points: series('charter_structured') },
    { name: 'Goal charter + compaction & grep|≈109k context tokens/cycle', color: C.s2, points: series('charter_compaction_grep') },
    { name: 'Plain agent loop + compaction & grep|no control, no re-checks', color: C.s3, points: series('plain-capped_compaction_grep') },
  ],
}));

const c1 = JSON.parse(readFileSync(join(ROOT, 'results/c1.json'), 'utf8')) as { rows: Array<Record<string, unknown>> };
const label: Record<string, string> = { none: 'No memory', compaction: 'Context compaction', 'compaction+grep': 'Compaction + grep over log', vector: 'Vector RAG over notes', structured: 'Structured memory' };
const charter = c1.rows.filter((r) => r.method === 'charter' && r.memory !== 'none');
writeFileSync(join(ROOT, 'figures/fig2-context-cost.svg'), barChart({
  title: 'Same goal outcome, very different context cost',
  subtitle: 'Goal-charter loop, cycle-1000 KPI uplift in brackets (all within each other’s 95% CI)',
  xLabel: 'Context tokens per cycle (mean)',
  items: charter.map((r) => ({
    label: `${label[String(r.memory)]} (${r['uplift@1000']})`,
    value: Number(r.contextTokensPerCycle),
    valueLabel: `${(Number(r.contextTokensPerCycle) / 1000).toFixed(1)}k`,
    color: r.memory === 'structured' ? C.s1 : '#9fbfe8',
  })),
}));
console.log('wrote figures/fig1-uplift-over-cycles.svg, figures/fig2-context-cost.svg');
