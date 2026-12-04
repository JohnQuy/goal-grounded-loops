/**
 * Experiments for "Goal-grounded loops over 1,000 cycles".
 *
 *   C1  method (plain | charter) × memory (none | compaction | compaction+grep | vector | structured)
 *   C2  summary corruption × log chatter          (--full)
 *   C3  long-context reader degradation            (--full)
 *
 * Usage:  npx tsx src/run.ts [--seeds 20] [--full]
 * Writes: results/c1.json, results/trajectories.csv, results/c2.json, results/c3.json
 */
import { mkdirSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { P, ci95, mean, runSingle, type MemoryId, type Method } from './engine.js';

const ROOT = join(dirname(fileURLToPath(import.meta.url)), '..');
const OUT = join(ROOT, 'results');
mkdirSync(OUT, { recursive: true });

const arg = (name: string, def: number) => {
  const i = process.argv.indexOf(name);
  return i >= 0 ? Number(process.argv[i + 1]) : def;
};
const NSEEDS = arg('--seeds', 20);
const FULL = process.argv.includes('--full');
const SEEDS = Array.from({ length: NSEEDS }, (_, i) => 101 + i * 37);
const MEMS: MemoryId[] = ['none', 'compaction', 'compaction+grep', 'vector', 'structured'];
const CHECK = [50, 100, 250, 500, 1000];
const r1 = (x: number) => Math.round(x * 10) / 10;
const window50 = (traj: number[], t: number) => mean(traj.slice(Math.max(0, t - 50), t));

function arm(method: Method, memory: MemoryId, seeds: number[], extra: { corruptP?: number; mentionsPerCycle?: number; missAt100k?: number } = {}) {
  const runs = seeds.map((seed) => runSingle({ method, memory, seed, ...extra }));
  const at = (t: number) => runs.map((r) => window50(r.traj, t));
  const row: Record<string, unknown> = { method, memory };
  for (const t of CHECK) {
    row[`uplift@${t}`] = r1(mean(at(t)));
    row[`ci@${t}`] = r1(ci95(at(t)));
  }
  row.regretPct = r1(mean(runs.map((r) => 100 * (1 - window50(r.traj, P.CYCLES) / Math.max(1e-9, r.oracle[P.CYCLES - 1] ?? 1)))));
  row.harmCycles = Math.round(mean(runs.map((r) => r.stats.harmCycles)));
  row.wastedExperiments = Math.round(mean(runs.map((r) => r.stats.wasted)));
  row.overBudgetCycles = Math.round(mean(runs.map((r) => r.stats.overBudget)));
  const g = runs.map((r) => r.stats.goalCycle).filter((x): x is number => x !== null).sort((a, b) => a - b);
  row.goalReached = `${g.length}/${runs.length}`;
  row.goalCycleMedian = g.length ? g[Math.floor(g.length / 2)] : null;
  row.contextTokensPerCycle = Math.round(mean(runs.map((r) => r.stats.ctxTokens / r.stats.cycles)));
  row.memoryLookupTokensPerCycle = Math.round(mean(runs.map((r) => r.stats.memTokens / r.stats.cycles)));
  return { row, runs };
}

const t0 = Date.now();
const c1: Array<Record<string, unknown>> = [];
const traj: Record<string, number[]> = {};
const final: Record<string, number[]> = {};
for (const method of ['plain', 'plain-capped', 'charter'] as Method[]) {
  for (const memory of MEMS) {
    const { row, runs } = arm(method, memory, SEEDS);
    c1.push(row);
    const key = `${method}/${memory}`;
    traj[key] = Array.from({ length: P.CYCLES / 10 }, (_, i) => mean(runs.map((r) => window50(r.traj, (i + 1) * 10))));
    final[key] = runs.map((r) => window50(r.traj, P.CYCLES));
    process.stdout.write(`.`);
  }
}
console.log('\nC1 method × memory');
console.table(c1.map((r) => ({ method: r.method, memory: r.memory, '@100': r['uplift@100'], '@250': r['uplift@250'], '@500': r['uplift@500'], '@1000': `${r['uplift@1000']}±${r['ci@1000']}`, harm: r.harmCycles, wasted: r.wastedExperiments, overBudget: r.overBudgetCycles, goal: r.goalReached, ctxTok: r.contextTokensPerCycle })));
const wins = (a: string, b: string) => `${(final[a] ?? []).filter((x, i) => x > (final[b]?.[i] ?? 0)).length}/${SEEDS.length}`;
const paired = {
  'charter/structured > charter/compaction+grep': wins('charter/structured', 'charter/compaction+grep'),
  'charter/structured > charter/compaction': wins('charter/structured', 'charter/compaction'),
  'charter/structured > charter/vector': wins('charter/structured', 'charter/vector'),
  'charter/structured > charter/none': wins('charter/structured', 'charter/none'),
  'charter/compaction+grep > plain/compaction+grep': wins('charter/compaction+grep', 'plain/compaction+grep'),
  'charter/structured > plain-capped/structured': wins('charter/structured', 'plain-capped/structured'),
  'charter/compaction+grep > plain-capped/compaction+grep': wins('charter/compaction+grep', 'plain-capped/compaction+grep'),
};
console.log('paired wins at cycle 1000', paired);
writeFileSync(join(OUT, 'c1.json'), JSON.stringify({ params: P, seeds: SEEDS, rows: c1, pairedWins: paired }, null, 2));
const keys = Object.keys(traj);
writeFileSync(
  join(OUT, 'trajectories.csv'),
  ['cycle,' + keys.map((k) => k.replace(/[/+]/g, '_')).join(','), ...Array.from({ length: P.CYCLES / 10 }, (_, i) => [(i + 1) * 10, ...keys.map((k) => (traj[k]?.[i] ?? 0).toFixed(2))].join(','))].join('\n') + '\n',
);

// C1b: which charter component matters? (structured memory, 20 seeds)
const c1b: Array<Record<string, unknown>> = [];
for (const [label, ablate] of [
  ['full charter', {}],
  ['− control group (before/after only)', { noControl: true }],
  ['− scheduled re-verification', { noReverify: true }],
  ['− swap-out of weakest change', { noSwap: true }],
  ['− all three (budget gate only)', { noControl: true, noReverify: true, noSwap: true }],
] as const) {
  const runs = SEEDS.map((seed) => runSingle({ method: 'charter', memory: 'structured', seed, ablate }));
  const u = runs.map((r) => window50(r.traj, P.CYCLES));
  c1b.push({ variant: label, uplift1000: r1(mean(u)), ci: r1(ci95(u)), harmCycles: Math.round(mean(runs.map((r) => r.stats.harmCycles))), wasted: Math.round(mean(runs.map((r) => r.stats.wasted))) });
}
console.log('C1b charter ablation (structured memory)');
console.table(c1b);
writeFileSync(join(OUT, 'c1b-ablation.json'), JSON.stringify(c1b, null, 2));

if (FULL) {
  const s10 = SEEDS.slice(0, 10);
  const c2: Array<Record<string, unknown>> = [];
  for (const corruptP of [0, 0.01, 0.03]) for (const mentionsPerCycle of [3, 20]) for (const memory of MEMS.slice(1)) {
    const { row } = arm('charter', memory, s10, { corruptP, mentionsPerCycle });
    c2.push({ corruptP, mentionsPerCycle, memory, uplift1000: row['uplift@1000'], harm: row.harmCycles, wasted: row.wastedExperiments, ctxTok: row.contextTokensPerCycle });
  }
  console.log('C2 summary corruption × chatter (charter)');
  console.table(c2);
  writeFileSync(join(OUT, 'c2.json'), JSON.stringify(c2, null, 2));
  const c3: Array<Record<string, unknown>> = [];
  for (const missAt100k of [0.05, 0.15, 0.3]) for (const memory of MEMS.slice(1)) {
    const { row } = arm('charter', memory, s10, { missAt100k });
    c3.push({ missAt100k, memory, uplift1000: row['uplift@1000'], harm: row.harmCycles, wasted: row.wastedExperiments, ctxTok: row.contextTokensPerCycle });
  }
  console.log('C3 long-context reader degradation (charter)');
  console.table(c3);
  writeFileSync(join(OUT, 'c3.json'), JSON.stringify(c3, null, 2));
}
console.log(`done in ${Math.round((Date.now() - t0) / 1000)}s → results/`);
