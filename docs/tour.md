# The guided tour

A short tour of the page's own order of work for one run, in the spirit of gel-ed's. Every word below is a
draft for the page's owner; they live in one array in `js/tour/steps.js` and are meant to be reworded there.
This file lists the same words, so rewording means editing both.

## How it starts and ends

- A Tour button in the top bar, there before a run is loaded. Nothing starts the tour but that button or the
  offer below. It is not shown, and the tour will not start, in a window under 880 px wide; a tour that is
  running when the window goes under that width ends quietly.
- On a first visit, and only while no run is loaded, a small card under the button offers it: "New to FPLC-ed?
  Take a three-minute tour." with "No thanks" and "Take the tour". That it was offered is remembered in one
  `localStorage` key, `fplc-ed-tour-offered`, the only thing the tour writes. A browser that refuses storage is
  offered the tour on every visit. The card does not start anything on its own.
- Every step has Back, Next and Close; Escape closes; the last step has Finish. The card is a dialog named by
  its title. Focus moves into it, Tab stays within the card and the outlined part, and focus returns to the Tour
  button at the end.
- However it ends, the page is put back as it was when the tour started: the section, the panel's fold, the
  Run part's table and the column's scroll. Nothing the person set or marked is touched.
- The tour shows; it never types, drags, presses a control's action, saves or shares.

## What it runs on

The person's own run if one is loaded. Otherwise the first step offers "Use an example run": a made-up affinity
purification drawn in code (`js/tour/example.js`; nothing in it was measured, and no real run is in the
repository). The example is marked as the tour's: it has no export to send, Share to BDB and Save to account are
switched off on it (and the top bar's pair and the target box are not shown), and it is taken away when the tour
ends, which puts the page back exactly as it was. If the person opens their own export while the first step is
showing, the tour goes on with that run and the example is never loaded.

A step whose part is not on the page for this run is left out; the counter ("Step 3 of 9") counts the steps
shown. Between eight and eleven steps show for a run: eight on a standalone page with a one-run file, eleven
with BDB behind the page and a file of several runs.

## The steps

In this order. The first is for a page with no run, and the second takes its place when a run is loaded.

1. Load an export
   - Words: Drop a UNICORN result .zip here, or choose a file. To look around first, use an example run; it is made up and goes when the tour ends.
   - Points at: `#dropzone`, with the page on the run section.
   - Shown: only with no run loaded.

2. The run
   - Words: The run as read from the export. The bar above the table switches it to the method variables or the run log.
   - Points at: `#part-run`, with the page on the run section.

3. Runs in one file
   - Words: A zip of several results lists them here. Opening another run starts its choices again, so pick before you set anything.
   - Points at: `#pick`, with the page on the run section.
   - Shown: only when the file holds several runs.

4. The whole run
   - Words: Phases and fractions are marked. Hover for values, drag across to zoom, and click to pick the phase and fraction under the pointer; their rows are marked in the tables.
   - Points at: `#part-overview`, with the page on the overview section.

5. Curves and layout
   - Words: Tick the curves and set the range for this figure. Layout, marks, title and the size both figures are copied at apply to both.
   - Points at: `#panel`, with the page on the overview section.

6. Elution
   - Words: The same curves zoomed on the elution. Its range is derived from the run, from the start of the phase to a little after the signal ends, and is set apart from the overview's.
   - Points at: `#part-elution`, with the page on the elution section.

7. Inlets and phases
   - Words: Type the buffer on each inlet and tick the phases that go into the notebook block. The tables on the right set what was programmed beside what ran.
   - Points at: `#panel`, with the page on the method section.

8. Areas and baseline
   - Words: Each fraction's area is derived for every recorded wavelength, less a morphological baseline (UNICORN's default) unless you choose another; the dashed line under the A280 trace. The UV path length is read from the export.
   - Points at: `[data-section="fractions"] .group`, with the page on the fractions section.

9. Retained fractions and their roles
   - Words: Tick the fractions you took; only those go into the notebook block and to BDB, each with a role: product, flow-through or other. While Fractions is chosen, a click on a fraction in either figure retains it or lets it go.
   - Points at: `#part-fractions`, with the page on the fractions section.

10. Target protein
   - Words: Pick the protein the run was of, so BDB links the run to it. Left empty, BDB guesses from the run's name and marks it as a guess.
   - Points at: `#target-group`, with the page on the fractions section.
   - Shown: only when BDB answers, and not on the example run.

11. The notebook block
   - Words: The run, method, retained fractions, both figures and the handling paragraph, as they will be pasted. Edit it here; Copy for notebook, in the panel, takes it with both figures in one go.
   - Points at: `#part-notebook`, with the page on the notebook section.

12. Share or save
   - Words: Share to BDB sends the export, both figures and this reading to the lab; Save to account keeps a draft only you see. Nothing is sent until you press one, and the run's page on BDB reopens it here as you left it. On the example run it adds: On the example run both are switched off.
   - Points at: `#bdb-card`, with the page on the notebook section.
   - Shown: only when `#bdb-actions` is on the page.

Around the steps: the counter ("Step 2 of 9"), and the buttons Back, Next, Finish and Close, are in `WORDS` in the
same file. The first step has no counter and its Next is off until a run is loaded.

## Where the owner is asked to look

- Two things a new user is likely to get wrong have a step of their own: retained fractions and their roles (only
  the retained ones go into the block and to BDB, and a click on a figure retains or lets go a fraction while
  Fractions is the chosen section) and Share or save (sharing publishes to the lab, saving keeps a private
  draft, and nothing is sent until one is pressed). Runs in one file is the third trap, shown only when the
  file holds several runs.
- The example run shows Share or save with both buttons off; it does not show the target step.

## How it is built and checked

- `js/tour/steps.js`: the steps (`id`, `selector`, `view`, `title`, `text`, and for some `empty`, `needs` and
  `example`) and the other words. `js/tour/example.js`: the example run and `withExample`. `js/ui/tour.js`: the
  tour itself, mounted by `js/app.js` after the other parts. A Tour button is in `index.html` and the styles are
  at the end of `css/style.css`, in the page's own variables.
- The outline and the dimming are kept to the page's own frame, so the hosting site's header (`bdb-header.js`)
  is never covered or moved. The card goes beside the outlined part where there is room, and over its lower
  right corner where the part fills the column.
- A step's view is the strip's section; it is chosen by pressing the strip's own button, which scrolls the
  column to the part and unfolds the panel, and the Run part's table is set in the store.
- `tests/tour.test.mjs` loads `index.html` into linkedom and checks: the steps are well formed and every
  selector is in the page; steps with a part missing are left out; start, next, back, close, Escape and finish;
  the view is put back; nothing the person set changes; the offer shows once and is remembered in one key (and
  is offered each visit where storage is refused); the example is removed at the end and cannot be saved or
  shared; the width limit; Tab staying within the card and the part; and where the card is placed.
  linkedom has no layout, so where the outline and the card land on screen is checked by walking the tour in a
  browser (`python3 -m http.server`, then the page), not by the tests.
