# MATH RUSH

A fast, focused mental-math game built with plain HTML, CSS, and JavaScript.
No frameworks, no build step, no external assets, and no network calls.

## Run it

**Option 1 — open the file**

Double-click `index.html`, or open it in any modern browser. The game uses a
classic script (not ES modules), so it works directly from `file://`.

**Option 2 — local server**

```bash
cd math-rush
python -m http.server 8765
```

Then open <http://localhost:8765/>.

## Deploy to Render

MATH RUSH is a static site with **no build step** and **no server process**, so it
can be deployed on Render's free static hosting.

**Option 1 — Blueprint (recommended)**

1. Push this repository to GitHub.
2. In the Render Dashboard, choose **New → Blueprint**.
3. Connect the repository. Render detects `render.yaml` automatically.
4. Click **Apply**. Render publishes the repository root and gives you a
   `https://<service-name>.onrender.com` URL.

**Option 2 — manual static site**

1. In the Render Dashboard, choose **New → Static Site**.
2. Connect the repository and branch (`main`).
3. Leave **Build Command** empty.
4. Set **Publish Directory** to `.`.
5. Click **Create Static Site**.

Every push to `main` redeploys the site automatically. No environment
variables, database, or persistent disk are required.

## How to play

1. Choose a level. Levels 1, 1.1, and 2 are short-answer only; level 3 also
   lets you pick a mode.
2. Pick at least one operation.
3. Press **Start run** and wait for the 3-2-1 countdown.
4. Answer each question before its own timer reaches zero. The run ends on the
   first timeout.

After a run, the results screen also lists every question you answered wrong
or left to the clock, with your answer and the correct one. The review is
capped at ten entries per run and is kept for that run only.

| Level | Numbers          | Time            | Mode                            |
| ----- | ---------------- | --------------- | ------------------------------- |
| 1     | 1–9              | 2 s / question  | Short answer                    |
| 1.1   | 1–9, two-step    | 5 s / question  | Short answer                    |
| 2     | 10–99            | 10 s / question | Short answer                    |
| 3     | 100–999          | 10 s / question | Multiple choice or short answer |

**Modes**

- **Short answer** — type the number and press `Enter`. Levels 1, 1.1, and 2 use
  this mode only.
- **Multiple choice** — click an option, or press `1`–`4` / `A`–`D`. Available in
  level 3.

**During a run**

- Each question gets a fresh timer, shown in the HUD as **Question time**.
- `Esc` opens the end-run dialog.
- An empty answer is ignored; the question stays open.
- A wrong answer scores 0 and resets the streak, but the run continues.
- Running out of time leaves the current question unanswered and ends the run.

## Scoring

- **+10 points** per correct answer.
- **Streak bonus:** +5 at a 3-answer streak, +10 at 6, +15 at 9 or more
  (capped at +15).
- Wrong answers score 0 and reset the streak; an empty answer is ignored.

Results show correct, wrong, accuracy, average answer time, questions answered,
best streak, unanswered questions, and your personal best for that exact
level + mode combination.

## Question rules

- Addition and subtraction use two numbers from the level's range.
- Subtraction never produces a negative result.
- Multiplication uses one level-range operand and a multiplier from 2–9.
- Division always produces a whole-number quotient, with a divisor from 2–9.
- Level 1.1 questions have two operations, written as `(a op b) op c`. Both
  operations come from your selected set, every operand is 1–9, and subtraction
  and division never produce a negative or fractional intermediate result.
- Multiple-choice options are always four unique, non-negative integers that
  include the correct answer.
- Recently used question combinations are avoided.

## Saved data

Progress is stored in `localStorage` under the key `mathrush.v1`:

- Personal bests, separated by level and mode.
- Up to 50 recent runs.
- Overall stats (games, questions answered, accuracy, best streak).
- Theme and sound preferences.

Everything stays in the browser. Use **Progress → Clear all local data** to
remove it.

## Self-test

Open `?selftest=1` (for example
<http://localhost:8765/?selftest=1>) to run the built-in generator test. It
validates 34,000 generated questions — ranges, division, subtraction, two-step
answers, option uniqueness, modes, and repeats.

## Project structure

```text
math-rush/
├── index.html   Markup, screens, icon sprite
├── style.css    Design system, layout, animations, dark mode
├── script.js    Storage, generator, game engine, results, stats
├── render.yaml  Render Blueprint (static site, no build step)
└── README.md
```

## Design

The interface uses one direction: a Swiss worksheet, printed and pinned to the desk. Square corners, 2 px ink rules on every surface, hard offset shadow blocks instead of soft shadows, bold grotesque headings, and monospace labels and figures. Warm paper in light mode, near-black in dark mode. One industrial rust-orange accent (hazard signage, not decoration), and red only for wrong answers and timeouts. A 6 px hazard-tape band — hard-stop diagonal stripes — pins the top of the site and the top of the question board. Numbers use tabular figures so a counting score does not shift. No webfonts, images, glows, or smooth gradients.

The style direction was chosen with the ui-ux-pro-max design-system search; the earlier exam-sheet pass followed [unslop](https://github.com/heydamir/unslop) by Damir Sokolovsky ([@heydamir](https://x.com/heydamir)), licensed CC BY 4.0. Interface copy was edited with the no-ai-slop rules.

## Colour palette

One neutral ramp plus four signal colours, each with exactly one job. Values
live in `style.css` tokens; light and dark are listed together.

| Role | Token | Light | Dark | Used for |
| --- | --- | --- | --- | --- |
| Paper | `--bg` / `--surface` | `#f1ede4` / `#faf7f1` | `#12100c` / `#191611` | Page and card backgrounds |
| Ink | `--ink` | `#16120d` | `#efe9de` | Text, rules, offset shadows |
| Caution (brand) | `--accent` | `#b23c0b` | `#ff9357` | Hazard tape, selections, streak heat, countdown |
| Safe | `--green` | `#15803d` | `#5ecf92` | Correct answers, score pops, ample time |
| Warning | `--amber` | `#a16207` | `#ffd400` | Half the clock spent, on bar and digits |
| Danger | `--red` | `#b42318` | `#ff8d85` | Wrong answers, timeouts, critical time |

The timer is a traffic light: green while time is ample, amber under half,
red under the critical threshold. Rust never signals a game state; it is the
brand colour only.

## Notes

- Responsive down to 320 px wide.
- Light and dark themes, with a system-theme fallback.
- Synthesised sound effects via the Web Audio API (no audio files).
- Respects `prefers-reduced-motion`.
- Timer and result animations use absolute deadlines and intervals, so they
  stay accurate when a tab is backgrounded.
