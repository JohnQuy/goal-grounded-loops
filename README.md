# Goal-grounded loops over 1,000 improvement cycles

**Can an autonomous agent keep improving a business metric for months?** In a controlled simulation, it can, but only when every change is grounded in an objective goal with a control group, scheduled re-checks and a budget rule. A plain agent loop on the same budget stalls near zero. How the agent remembers matters less for the outcome than for the cost: structured memory reaches the same result with about 1/16 of the context of a loop that compacts its context window and greps its logs.

![KPI uplift over 1,000 cycles](figures/fig1-uplift-over-cycles.svg)

## Setup

- **The world.**
  - 150 candidate changes (think: workflow variants).
  - About 15% help, 25% hurt, and the rest do nothing.
  - Every 200 cycles the market shifts and 30% of true effects are re-drawn, so a change that helped can start to hurt.
  - Budget is £3k/month. The goal is +25 KPI.
  - One cycle is one experiment slot, roughly a day.
- **The agent.**
  - Uses the same decision rule in every arm.
  - Runs one experiment per cycle and sees only noisy measurements.
- **Method** (3 levels):
  - *Plain loop:* applies a change in production and judges it by a noisy before/after comparison. There are two variants, without and with the budget cap.
  - *Goal-charter loop:* tests each change against a control (half the noise), and keeps it only if it clears a lift-per-£ rule within budget. It swaps out the weakest live change when a clearly better one appears, and re-checks every live change every 60 cycles.
- **Memory** (5 levels):
  - *None.*
  - *Context compaction:* a 200k-token window, compacted into 60 one-line facts.
  - *Compaction + grep:* the above plus `grep … | tail -50` over the full log.
  - *Vector RAG:* top-8 retrieval over cycle notes, with a recency boost.
  - *Structured memory:* versioned evidence per candidate, plus an aggregate "not tested recently" query.
- **Scale:** 20 seeds × 1,000 cycles per arm. All arms use the same seeds.

## Results

KPI uplift at cycle 1,000 (mean of the last 50 cycles ± 95% CI):

| | No memory | Compaction | Compaction + grep | Vector RAG | Structured |
| :--- | ---: | ---: | ---: | ---: | ---: |
| Plain loop, same budget | −1.3 ± 3.6 | −1.1 ± 3.9 | −1.1 ± 3.9 | −1.4 ± 4.0 | −1.0 ± 2.9 |
| Plain loop, no budget cap † | −32.3 ± 9.1 | 0.8 ± 9.5 | 20.9 ± 9.4 | 17.1 ± 10.8 | 19.8 ± 10.2 |
| **Goal-charter loop** | 18.4 ± 3.6 | **38.1 ± 5.1** | **37.6 ± 5.4** | **35.4 ± 4.1** | **38.0 ± 4.8** |
| Context tokens per cycle (charter) | 6.0k | 105.1k | 109.3k | 20.2k | **6.7k** |
| Wasted experiments (charter) | 106 | 65 | 89 | 87 | **53** |

† Over budget in 98% of cycles. It peaks around cycle 250 (uplift 40–55) and then decays, because nothing re-checks changes that turned harmful after a market shift.

- **Grounding is what makes long horizons work.** With the same budget, the charter loop beats the plain loop in **20/20** paired runs for both structured memory and compaction + grep. The plain loop fills its budget with changes that looked good in one noisy reading and never removes them.
- **Every charter component pulls its weight** (ablation with structured memory):

  | Variant | Uplift @1000 |
  | :--- | ---: |
  | Full charter | 38.0 |
  | No control group | 32.4 |
  | No scheduled re-checks | 26.4 |
  | No swapping out weak changes | 24.5 |
  | None of the three | −1.0 |

- **Memory is necessary.** The charter loop with no memory reaches 18.4 and reaches the goal in only 13/20 runs.
- **Which memory you use barely changes the final KPI** (35–38, overlapping CIs; structured memory wins 10–11 of 20 paired runs against each alternative). It changes the **cost**:

  ![Context cost per cycle](figures/fig2-context-cost.svg)

- **Structured memory is robust where text memory is fragile.** We tested two kinds of degradation, on the charter loop with 10 seeds:
  - *Summary errors:* 3% of compacted facts flipped. Compaction alone drops from 39.0 to 33.6.
  - *Long-context misses:* the model misses facts more often as context grows, as reported by RULER, *Lost in the Middle* and *Context Rot*. At a 30% miss rate at 100k tokens, compaction alone drops to **26.8**, with 46% more cycles running a harmful change.
  - Structured memory stays at 37.6–40.7 throughout, because its context is small.
  - Compaction + grep also holds up, but only by re-reading about 110k tokens every cycle.

## What this does and does not show

- **Supported:** a goal-grounded loop keeps improving through repeated market shifts for 1,000 cycles. Structured memory gives that loop its memory at a fraction of the context cost, and without the failure modes of long contexts.
- **Not supported:** structured memory produces a better final KPI than a well-built compaction + grep agent with a perfect reader. In this loop each decision needs only per-candidate lookups, which grep handles well. Where structure also improves *accuracy* (joins, lineage, scoped evidence), see the companion repo *structured-memory-at-scale*.
- **Limits:**
  - The world is synthetic, with additive effects and scheduled shifts.
  - The policy is a fixed rule, not an LLM.
  - Token counts are modelled, not measured.
  - The long-context miss curve is linear and uncalibrated.
  - This compares architectures, not products.

## Run it

```bash
npm install
```
```bash
npm start
```
```bash
npm run full
```
```bash
npm run figures
```

- `npm start` runs C1 and the ablation, about 1 minute.
- `npm run full` adds the summary-error and long-context tests (C2/C3), about 8 minutes.
- `npm run figures` re-renders the figures from `results/`.

All parameters live in `P` in [src/engine.ts](src/engine.ts). The compact paper (LaTeX, arXiv-ready) is in [paper/](paper/).

## Related work

- MemGPT (arXiv:2310.08560)
- Generative Agents (arXiv:2304.03442)
- Reflexion (arXiv:2303.11366)
- Mem0 (arXiv:2504.19413)
- Zep/Graphiti (arXiv:2501.13956)
- LongMemEval (arXiv:2410.10813)
- MemoryAgentBench (arXiv:2507.05257)
- STALE (arXiv:2605.06527)
- Lost in the Middle (arXiv:2307.03172)
- RULER (arXiv:2404.06654)
- Chroma, *Context Rot* (2025)
- Kohavi, Tang & Xu, *Trustworthy Online Controlled Experiments* (2020)
- CUPED (WSDM 2013)

None of these benchmarks studies agents that run hundreds to thousands of KPI-driven experiment cycles; that gap is what this repo targets.
