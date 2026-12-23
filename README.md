# FPLC-ed

This is the `bdb` branch: the version served inside the lab's database site (BDB) at `/fplc/`. `main` is the
standalone tool at the address below and does not change. On this branch the page is a workbench laid out like
gel-ed's: a strip of sections on the left (Run, Overview, Elution, Method, Fractions, Notebook), the chosen
section's panel beside it, and on the right one column that scrolls through every part of the run in the same
order: the run's details, the two figures at the proportions they are copied at, the method tables, the
fraction table, and the notebook block with its two figures side by side. Choosing a section scrolls the column
to its part; scrolling the column by hand chooses the section whose part crosses a line a third of the way down
(with 24 px of slack, so a boundary near the line does not flicker), unless a panel field is being typed in.
Dragging across either figure zooms it. A click on a figure picks the phase and the fraction under it, and their
rows are marked in the tables; a row picked in a table is shaded on the figures. While Fractions is the chosen
section, a click on a fraction also keeps it or lets it go. When the other end of a pick is out of view, a small
link at the foot of the column goes there; nothing scrolls by itself. Notebook copies one block to paste into
the lab notebook: the run, the method (buffer per inlet, the phases ticked), the kept fractions, both figures and
a handling paragraph. The entry's header table (construct, lot, titre and so on) is not produced here. The Method part and its Copy as text show only the phases ticked under Phases in the notebook. The top bar's Download menu has
Copy for ELN (the same block with both figures as Copy for notebook, for LabArchives) and the downloads (PNGs, CSVs, the method and run log).

BDB. When BDB answers at the site root above the page (it is asked once a run is loaded), the top bar and the
Notebook panel offer Share to BDB and Save to account (a draft only you see), as gel-ed does. Each sends the export
as dropped (for a zip of results, the inner result's bytes), the reading (`js/bdb/reading.js`: the run, phases,
inlets, UV channels, path length, baseline, every fraction with its areas, kept and role, the notebook block),
the chromatogram as vectors on one shared volume axis (`curves` in the reading; [docs/curves.md](docs/curves.md)),
the state to reopen from (`js/bdb/state.js`), both figures as PNGs at copy size, the kept fractions with their
roles, and the target protein if you picked or confirmed one. A kept fraction has a role in the Fractions table
(product, flow-through, other; an elution fraction starts as product, a wash or load fraction as flow-through).
The Fractions panel's Target protein box looks proteins up in BDB as you type; on loading a run it shows BDB's
guess from the run's name to confirm. `?open=<id>` or `?open=/purification/<id>/reading.json` reopens a run kept
on BDB as it was left. With no BDB behind the page (opened from a local server, say), these stay hidden and the
Notebook panel says so. `node bin/read-export.mjs RESULT.zip` prints the reading with the page's default
choices, for BDB's ingest; it needs `npm install`. `js/version.js` names the version sent with each reading; bump
it when what is read or sent changes.

The page fills the window (`.frame`, `height: 100vh`); the hosting site's header script shortens `.frame` by its
own height. Only the right-hand column scrolls; wide tables scroll sideways in their own box, and a table's
header row stays at the top of the column while the table is read.

Publicly available FPLC data processor. Drop in a Cytiva UNICORN result export (`.zip`) and get a
chromatogram PNG and tidy CSVs. Everything is read and drawn in your browser, and a run is sent
to BDB only when you press Share to BDB or Save to account.

A Tour button in the top bar walks through the page for one run, on the person's own run or a made-up example; its words and how it is built are in [docs/tour.md](docs/tour.md).

**Use it:** https://edan97.github.io/FPLC-ed/

## What you get

- **Notebook block:** the run, inlets and buffers, method summary and per-phase tables, both figures, the kept
  fractions and a handling paragraph, copied in one go (`Copy for notebook`, tables and images) or without the
  images (`Copy text and tables`, then `Copy image` on each figure). The buffer for each inlet, the
  handling wording and its optional storage buffer and desalting column are remembered in this browser
  (localStorage). The page makes no network calls.
- **Fractions:** per fraction, the trapezoid area of each recorded UV wavelength over its volume range, above a
  baseline (morphological by default; see [Baseline](#baseline)). A flat-topped trace is marked saturated and its
  area is a lower bound. With
  molecular weight and extinction coefficient typed in the Fractions panel (not kept), an on-screen mg estimate
  uses the UV path length from the export.

- **Chromatogram (PNG):** the curves you tick, as a UNICORN-style overlay (default) or stacked panels, with
  method phases and fractions marked. Choose the volume range (or jump to a phase), title and size.
- **Selected curves (CSV):** one `Volume (ml)` column plus a column per ticked curve.
- **All curves (CSV):** the same layout with every curve in the export.
- **Method & run log (TXT):** a lab-book summary. First, every inlet used (A1, B1, A2, sample, ...)
  with a line to write in the buffer (or type it on the page first), then a fraction table (phase,
  volume range, inlets being pumped, max A280), then each phase with what it
  drew from each inlet (e.g. *Column Wash: A1 50.41 ml*), flow, %B, fractions and system washes.
  Sample pump loading (e.g. desalting) shows the sample inlet split into prime to waste and injected
  volume, the air-sensor stop, and pump washes; peak fractionation shows its detection settings,
  collected peaks and where fractionation stopped.
  Followed by method variables, the full method outline and the instrument run log.

Both CSVs use a fixed volume step (default 0.01 ml) like the UNICORN evaluation table. Each row holds
the recorded value nearest that volume, so nothing is interpolated. Cells outside a detector's
recorded range are blank. Optional extra columns: time (min) and column volumes (CV).

## Baseline

Fraction areas are taken against a morphological baseline, the family UNICORN's own Peak Integrate uses by default
(UNICORN 7 Evaluation Manual, "Baseline calculation theory") and the one gel-ed's pseudochromatograms use. It is a
floor under each UV trace, found over the whole run: the trace is smoothed over a twentieth of the structure width,
the floor is the grey opening of that (a rolling minimum over the structure width, then a rolling maximum), smoothed
again so it has no corners, and never above the trace (`morphologicalBaseline` in `js/areas.js`). On the page it is
the dashed line under each trace.

- **Structure width:** a fifth of the run's volume (10 ml on a 50 ml affinity run, 30 ml on a 150 ml SEC
  run). It needs no tuning per run. UNICORN's own default comes from the widest peak it finds, which needs peak
  detection; a column-volume multiple does not carry from a 1 ml affinity column (peaks 1 to 3 CV wide) to a 120 ml
  SEC column (peaks under a tenth of a CV). A fifth of the run is wider than a product peak with its tail, a
  desalted protein peak, or an aggregate and monomer together on SEC, so they stand whole above the floor.
- **Flow-through:** a plateau or bump a fifth of the run wide or wider is floor, so its area is about zero; a
  narrower one is counted. A trace that only falls (a wash decaying after loading) or only rises (a drift, a step
  at the start of an elution, an autozero) is floor too.
- **A peak on a tail:** the floor runs through the lowest point before the peak, so a peak starting on the decay of
  a wash loses little; a constant level from the start of the phase can lose a quarter.
- **Dips and noise:** a dip below the floor is floor, never a negative peak. An area within the trace's noise of
  zero (the median of what the trace stands above its floor by, plus three robust spreads, per ml) is 0 and reads
  "within noise".
- **Maximum:** a fraction's `max` is its height above the same baseline; `max_raw` is the trace's own highest value.

Zero (raw area), the level at the start of the phase, and the lowest level in the phase stay choosable in the
Fractions panel. The reading sent to BDB says `baseline_mode` and, for the morphological one, `baseline_width_ml`.

## Compare

Compare, in the top bar, overlays the stored chromatograms of up to eight runs held in BDB as a
simple figure. It is a mode of its own: the run on the page is left as it is and is there again when
Compare is closed. It is offered only where BDB is behind the page (at `/fplc/`), and asks for a
sign-in when nobody is signed in; the curves are never read from a file.

- Runs are found by result name, project code, culture or lot code, or lot alias
  (`purification/runs.json` in BDB) and listed with the date run, the column and what they purified.
  Each run's A280, and its conductivity when asked for, are read from `purification/<id>/curves.json`
  once and kept in memory for the session.
- A legend name per run, by default what it purified and its batch code. Conductivity is on a second
  axis, dashed and thin, in its run's colour.
- Align at: as run, injection or start of elution, each offered only when every run has that mark in
  BDB's reading; and an offset in mL per run. The x axis says what zero is. Volume range: from and to
  in mL, and Reset.
- Download SVG or PNG, both drawn by `js/plot.js` (the SVG through `js/svg.js`, a recorder with the
  canvas calls the plot makes). The runs and settings ride in the page address (`?compare=`), so the
  link opens the same comparison for anyone BDB lets see those runs.
- Absorbance is not normalised. `yTransform` in `js/compare/model.js` is the one place a run's
  values would be transformed before drawing.

## Getting the export out of UNICORN

In UNICORN Evaluation, open the result, then **File › Export › Result** and save the `.zip`.
A zip that contains one or more result zips (e.g. a folder you zipped up) also works; you pick the run.

## Repository layout

| Path | What |
|---|---|
| `index.html`, `css/`, `js/` | The web page (plain JavaScript, no build step) |
| `js/unicorn.js` | Reads the export: curves, events, run info, method |
| `js/table.js` | Fixed-step tables and CSV writing |
| `js/plot.js` | Chromatogram rendering (shared by the preview and the PNG) |
| `js/summary.js` | Inlets used and per-phase volumes, from the run log |
| `js/method.js` | The method as programmed (phases, settings, lengths) against what ran |
| `js/areas.js` | Fraction areas, baselines, flat-top detection, mass estimate |
| `js/focus.js` | Range of the elution figure |
| `js/notebook.js` | The handling paragraph, remembered values, and the notebook block (HTML and text) |
| `js/workbench.js`, `js/store.js` | Sections, following the scrolled column, the folded panel; the one state store |
| `js/hits.js` | What a click or drag on the plot is over |
| `js/compare/`, `js/ui/compare.js`, `js/svg.js` | Compare mode: the runs chosen and how they are aligned, BDB's run finder and vectors, the figure, and the SVG writer that `plot.js` draws into |
| `js/bdb/` | BDB: the reading and state sent, the share request, the target box, reopening |
| `js/version.js` | The version sent with each reading |
| `bin/read-export.mjs` | The reading of an export with default choices, as JSON, for a reader with no page |
| `js/app.js`, `js/ui/` | The page: each region subscribed to the store |
| `vendor/jszip.min.js` | [JSZip](https://stuk.github.io/jszip/) 3.10.1 for reading zips in the browser |
| `tests/` | Tests for the lab-book summary on a Protein A purification and two desalting runs, plus edge cases |
| `python/` | The original Python reader/CLI (`unicorn-export`) and [notes on the file format](python/docs/FILE_FORMAT.md) |

## Running locally

ES modules don't load from `file://`, so serve the folder:

```bash
python3 -m http.server
# open http://localhost:8000
```

## Tests

The tests need [Node.js](https://nodejs.org/) 22 or later (`brew install node`) and nothing else:

```bash
npm test
```

They check the method & run log summary on anonymised copies of real runs in `tests/fixtures/`:
a Protein A purification and two desalting runs (sample pump loading, peak fractionation), plus
hand-written run logs for edge cases. `tests/snapshots/` holds the full expected text for each run.

- **Before every push:** run `git config core.hooksPath .githooks` once per clone. The pre-push hook
  then runs the tests and stops the push if any fail.
- **On GitHub:** the *Tests* workflow runs them on every push and pull request.
- **After an intended change to the output:** `npm run test:update` rewrites the snapshots; read the
  diff before committing.
- **Adding a run:** `npm install` once, then
  `npm run fixture -- "Result.zip" tests/fixtures/name.json --redact "Your Name" --redact "sample ID"`.
  It keeps only what the summary reads, blanks result folders, computer, sample marks and batch IDs,
  and refuses to write if a `--redact` string is still there. The repo is public, so look over the
  fixture before committing it.

## Caveats

Tested on UNICORN 7.12 exports from an ÄKTA pure. The export format is undocumented; check
anything critical against UNICORN.
