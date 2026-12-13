# Compact text leaves in an isolated collaboration format

**Decision — keep the existing format.** The prototype drops 10,000 Yjs
records from a fresh 5,000-paragraph room. The modest timing difference
does not justify requiring every existing room to migrate.

The [patch](leaf.patch) replaces a seeded text leaf's type, empty child array
and layout with one layout register named `leaf`. The leaf still has its own
Y.Map, placement, undo identity and text stream. The new reader refuses
contradictory child, type or layout metadata. Ordinary containers and nodes
created during later editing keep the existing representation. The probe
changes both document and node format identifiers. The two builds reject
each other's room on opening and leave its encoded Yjs state unchanged.

## Chromium 151.0.7922.34

| Measurement | Current | Experiment |
| --- | ---: | ---: |
| Yjs items | 90,010 | 80,010 |
| V1 bytes | 3,683,348 | 3,443,208 |
| Gzip bytes | 399,110 | 367,884 |
| Apply update | 148.35 ms | 139.40 ms |
| Create model | 59.35 ms | 59.50 ms |
| Attach view | 29.05 ms | 31.65 ms |
| Total through mounting | 238.90 ms | 229.40 ms |

[Raw samples and bundle hashes](results.json) cover ten alternating pairs
after two warm-up pairs. Each timing has its own median. The experiment
opened faster in seven pairs. The ranges overlap. Timings exclude network,
layout and paint. Each build seeded the same paragraphs with Yjs writer
2063923623. Room UUIDs vary, so snapshot hashes and gzip sizes can change.

Every fresh page checked all 5,000 paragraphs and edited the last one.
The warm-up pairs also moved the first paragraph while a disconnected
peer typed into it. Both delivery orders checked peer agreement, the
visible edited paragraph and author-local undo and redo. The five focused
suites below passed 443 tests including the new malformed-leaf test.

The probe has no migration or rollback path for deployed rooms. Its
results do not establish mixed-version editing, production admission,
other browser performance or parity with Tiptap. Keep it out of published
packages and use synthetic documents only.

## Reproduction

Use a disposable checkout of `6391d5a68b420c0352d8a250a675fa911e9d3c1c`
with dependencies and Playwright Chromium installed. Its editor sources
match the stock control built on `6a943a22`. Set `$probe` to the absolute
path of this evidence directory outside the disposable checkout. Run from
the checkout root in PowerShell.

```powershell
pnpm exec vite build -c vite.lib.config.ts --outDir artifacts/control
git apply --check "$probe/leaf.patch"
git apply "$probe/leaf.patch"
pnpm exec vitest run tests/yjs-retained-text.test.ts tests/yjs-retained-nodes.test.ts tests/yjs-retained-document.test.ts tests/yjs-retained-adapter.test.ts tests/yjs-retained-checkpoint.test.ts --maxWorkers=2
pnpm exec vite build -c vite.lib.config.ts --outDir artifacts/experiment
Copy-Item -LiteralPath "$probe/run.mjs" -Destination artifacts/compare-leaves.mjs
node artifacts/compare-leaves.mjs artifacts/control artifacts/experiment
```
