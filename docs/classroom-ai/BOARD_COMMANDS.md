# Board commands — reference

The AI teacher never draws pixels. It writes **board commands**: small pieces of JSON that the board engine draws. A lesson is a list of
steps; each step has narration (what is spoken) and a list of commands, each pinned to a word of the narration.

Source of truth: `src/shared/types.ts` (`BoardCommandSchema`, validated with zod, version 1). If this page and the code ever
disagree, the code wins. Commands are checked when a lesson is saved (`src/shared/lesson/validate.ts`) and again when played; an
invalid command is skipped during teaching with a console warning rather than crashing the class.

## The board and its coordinates

- The board is **1600 wide by 900 high** (`BOARD_W`, `BOARD_H`). Think of it as a page in landscape.
- `(0, 0)` is the **top-left** corner. `x` grows to the right, `y` grows **downwards**.
- Every position (`at`, `from`, `to`, `points`) is in these units, not pixels. The board scales to any screen.
- A **page** is one full board. `page.new` starts a new page; `clear` empties the current page.
- Things drawn outside 0-1600 or 0-900 give a warning in the studio's checks. Keep a margin of about 40.
- A comfortable layout: title strip y 40-120; main area y 140-820; left column x 60-780, right column x 820-1540.
- `size` is `[width, height]` in board units. Handwriting size 44 is about the height of a line a student can read from the back of
  the room; do not go below 36 for classroom text.

## When a command fires: the `at` word-index rule

In a lesson step the commands are written as `{ "at": 12, "cmd": { ... } }`.

- `at` is the **0-based index of a word in that step's narration**. The narration is split on spaces. Word 0 is the first word.
- The command fires **at the moment the voice reaches that word**. `at: 0` fires as the step starts. `at` equal to the number of words
  fires at the very end.
- `at` must be a whole number from 0 to the number of words in the narration. The checker rejects anything else.
- Commands with the same `at` fire in the order written. The player sorts by `at`, then by position in the list.
- If the mentor goes back, repeats, or jumps to a step, the board is rebuilt: all earlier steps' main commands, then this step's
  commands up to the current word. So commands must be repeatable.
- **Alternative explanations** (`alt`) and Hindi/Telugu re-explanations have their own narration and command list. For Hindi/Telugu the
  board stays in English: the same main commands are spread evenly over the translated words.
- Targets (`highlight`, `circle`, `underline`, `erase`) must refer to an `id` that was drawn **earlier** in teaching order. The checker
  enforces this. An alternative may use ids drawn by the main explanation.
- Tip: write the narration first, count the words, then pin each drawing to the word where the teacher says its name. A command that
  appears one or two words before the spoken word looks natural; one that appears after looks late.

Counting example:

```
index:  0   1     2       3     4      5   6
words:  Half of   a       pizza is     one slice
```

`"at": 3` fires when "pizza" is spoken.

## Colours

The `colour` field accepts: `ink` (default dark), `blue`, `red`, `green`, `orange`, `purple`, `grey`. Use red sparingly for "wrong" or
warnings, green for "right".

## Commands

"Required" means no default. Every drawable command may also carry an optional `id` (any text, unique in the lesson) so later commands can target it.

### Pages and view

| Command | Fields | Defaults | Notes |
|---|---|---|---|
| `page.new` | `title?` | none | Starts a new blank page and moves to it. Use for a new idea, not every step. |
| `page.goto` | `page` (whole number from 0) | none | Moves to an existing page. Page 0 is the first. |
| `zoom` | `region`: `[x, y, w, h]` or `null` | none | Zooms into a rectangle; `null` zooms back out. |
| `clear` | none | none | Empties the current page. |
| `erase` | `target` | none | Removes one drawn thing by `id`. |

```json
{ "type": "page.new", "title": "Adding fractions" }
{ "type": "zoom", "region": [60, 140, 800, 450] }
{ "type": "zoom", "region": null }
```

### Writing

**`text.write`** — handwriting or print text.
Fields: `content` (required), `at` (required), `style` (`handwriting` default, or `print`), `size` (default 44), `colour`, `speed` (default 1; higher writes faster), `width` (optional; wraps text to this width), `id`.

```json
{ "type": "text.write", "id": "title", "content": "Fractions are equal parts", "at": [80, 70], "size": 56, "colour": "blue" }
```
Tips: `speed` below 1 for a calm reveal. For several lines give `width` rather than many commands.

**`math.write`** — maths set in proper notation (KaTeX).
Fields: `latex` (a single line) **or** `steps` (an array of `{ latex, reason? }` shown one under another), `at`, `size` (default 40), `colour`, `id`.

```json
{ "type": "math.write", "id": "eq", "at": [100, 240], "size": 48,
  "steps": [ { "latex": "2x + 3 = 11", "reason": "start" },
             { "latex": "2x = 8", "reason": "subtract 3 from both sides" },
             { "latex": "x = 4", "reason": "divide both sides by 2" } ] }
```
Tips: use `steps` for worked solutions so each line appears in turn with its reason. Write `\frac{3}{4}` for fractions.

### Shapes and pointers

**`shape.draw`** — `shape` is one of `line`, `polyline`, `polygon`, `rect`, `circle`, `ellipse`, `arc`. Fields: `points` (list of `[x, y]`), `colour`, `fill` (a board colour name gives a soft tint; any other value is used as a CSS colour), `dashed`, `label`, `id`.
How `points` are used: `line` two points; `polyline` and `polygon` any number (polygon closes itself); `rect` two opposite corners; `circle` centre then any point on the edge (the distance is the radius); `ellipse` centre then a corner (width and height from the centre); `arc` three points: centre, start of the arc, end of the arc (drawn clockwise on screen).

```json
{ "type": "shape.draw", "id": "tri", "shape": "polygon", "points": [[300,600],[700,600],[500,300]], "colour": "green", "fill": "green", "label": "triangle" }
```

**`arrow`** — `from` and `to` (required), `colour`, `label`, `id`.
```json
{ "type": "arrow", "from": [900, 300], "to": [700, 420], "colour": "red", "label": "numerator" }
```

**`stroke`** — a free line, normally from the mentor's stylus when taking over the board. Fields: `points`, `colour`, `width` (default 4), `id`.

### Pointing at something already drawn

| Command | Fields | Effect |
|---|---|---|
| `highlight` | `target`, `colour` | Marker-pen band over the item |
| `circle` | `target`, `colour` | Draws a ring round the item |
| `underline` | `target`, `colour` | Underlines the item |

```json
{ "type": "highlight", "target": "eq", "colour": "orange" }
```
`target` must be the `id` of something drawn earlier.

**`pointer.move`** — the teacher's pen. A small pen with a soft shadow glides to what is being talked about. Fields: `target` (an `id` drawn earlier; the pen rests just right of it) **or** `at` (`[x, y]`), and `hide` (`true` puts the pen away). The pen puts itself away after about 7 seconds without a move, on a new page, and on `clear`. It is not a board element (it is never erased, highlighted or counted). A move that is replayed instantly (the mentor jumps back) is placed but not shown. If the `target` does not exist on the current page the pen is simply not drawn.
```json
{ "type": "pointer.move", "target": "eq" }
{ "type": "pointer.move", "at": [900, 400] }
{ "type": "pointer.move", "hide": true }
```

### Maths pictures

**`graph.plot`** — axes, curves and points.
Fields: `at` (required), `size` (default `[640, 480]`), `fns` (list of `{ expr, colour?, label? }`), `points` (list of `{ x, y, label? }`), `axes` (`{ x: [min,max], y: [min,max] }`, default -10 to 10 both), `sliders` (list of `{ name, min, max, value, step (default 0.5) }`), `id`.
Formulas use `x` and any slider name: `+ - * / ^`, brackets, `sin cos tan sqrt abs log ln exp`, `pi`, `e`. Implicit multiplication works (`2x`, `3(x+1)`). Anything else is rejected (no code is ever run).
```json
{ "type": "graph.plot", "id": "slope", "at": [80, 140], "size": [700, 560],
  "fns": [ { "expr": "m*x + c", "colour": "blue", "label": "y = mx + c" } ],
  "axes": { "x": [-5, 5], "y": [-6, 6] },
  "sliders": [ { "name": "m", "min": -3, "max": 3, "value": 1, "step": 0.5 },
               { "name": "c", "min": -4, "max": 4, "value": 0, "step": 1 } ] }
```
Tips: sliders are touchable on the board and on student tablets in "interactive" views; the mentor can drag them live. Always give the
axes a range that shows the interesting part.

**`geometry.construct`** — a JSXGraph construction (points, segments, circles, angles).
Fields: `at`, `size` (default `[640, 480]`), `bbox` `[left, top, right, bottom]` in the graph's own units (default `[-5, 5, 5, -5]`), `elements` (list of `{ el, parents, attrs?, name? }`), `id`.
`el` is a JSXGraph element type such as `point`, `segment`, `line`, `circle`, `polygon`, `angle`, `midpoint`. `parents` are the numbers or the `name`s of earlier elements. Use `attrs: { "fixed": true }` for points students should not drag.
```json
{ "type": "geometry.construct", "id": "mirror", "at": [80, 150], "size": [640, 480], "bbox": [-5, 6.5, 5, -1],
  "elements": [
    { "el": "segment", "parents": [[-4, 0], [4, 0]] },
    { "el": "point", "parents": [0, 0], "name": "O", "attrs": { "fixed": true } },
    { "el": "point", "parents": [-3, 3], "name": "P", "attrs": { "fixed": true } },
    { "el": "segment", "parents": ["P", "O"], "attrs": { "strokeColor": "#2f6fed" } } ] }
```
See `src/shared/demo/commandTour.ts` for a full example.

**`numberline`** — Fields: `at`, `width` (default 1000), `min`, `max` (required), `step` (default 1), `marks` (list of `{ value, label?, colour? }`), `jumps` (list of `{ from, to, label? }` drawn as hops), `id`.
```json
{ "type": "numberline", "at": [200, 500], "min": 0, "max": 1, "step": 0.25,
  "marks": [ { "value": 0.5, "label": "1/2", "colour": "red" } ],
  "jumps": [ { "from": 0, "to": 0.25, "label": "+1/4" } ] }
```

**`table.draw`** — Fields: `at`, `rows` (list of rows, each a list of text), `header` (default true: first row styled as a header), `colWidth` (default 200), `id`. Each row is 56 units tall.
```json
{ "type": "table.draw", "at": [100, 200], "rows": [["x", "y"], ["1", "3"], ["2", "5"]], "colWidth": 160 }
```

### Pictures and diagrams

**`diagram.insert`** — a built-in labelled diagram. Fields: `libraryId` (required), `at`, `size` (default `[520, 420]`), `labels` (optional list of label names to show), `id`. With `labels` empty **all** labels appear one by one after the picture draws. Give a list to show only some. Label names are matched ignoring case. An unknown `libraryId` draws a dashed "Diagram: ..." placeholder box instead of failing.

| `libraryId` | Picture | Label names |
|---|---|---|
| `plant_cell` | Plant cell | Cell wall, Cell membrane, Mitochondrion, Chloroplast, Nucleus, Vacuole, Cytoplasm |
| `animal_cell` | Animal cell | Cell membrane, Cytoplasm, Mitochondrion, Vacuole, Nucleus |
| `heart` | Human heart (front view) | Vena cava, Pulmonary artery, Aorta, Pulmonary vein, Right atrium, Right ventricle, Left atrium, Left ventricle |
| `photosynthesis` | Photosynthesis | Sunlight, Carbon dioxide, Oxygen, Water, Glucose, Chlorophyll |
| `digestive_system` | Human digestive system | Mouth, Oesophagus, Liver, Stomach, Small intestine, Large intestine, Anus |
| `food_chain` | A grassland food chain | Sun, Grass, Producer, Grasshopper, Primary consumer, Frog, Secondary consumer, Snake, Tertiary consumer, Hawk, Top consumer |
| `simple_circuit` | A simple electric circuit | Cell, Switch, Current, Bulb, Wire |
| `water_cycle` | The water cycle | Evaporation, Condensation, Cloud, Precipitation, Runoff, Sea |
| `atom` | Model of a carbon atom | Nucleus, Shell, Proton, Neutron, Electron |
| `triangle_types` | Types of triangles | Equilateral, Isosceles, Scalene, Acute, Right, Obtuse |
| `fraction_bar` | Fraction wall | (no labels) |
| `india_map_outline` | Outline map of India (simplified) | New Delhi, Mumbai, Hyderabad, Kolkata, Chennai, Arabian Sea, Bay of Bengal, Indian Ocean |
| `sentence_diagram` | Parts of a sentence | Subject, Verb, Object, Article, Adjective, Adverb |

The list is in code: `src/board/diagrams/index.tsx` (exported as `DIAGRAM_IDS`; `diagramLabels(id)` gives the label names).

```json
{ "type": "diagram.insert", "id": "cell", "libraryId": "plant_cell", "at": [60, 150], "size": [700, 600], "labels": ["Nucleus", "Chloroplast"] }
```

**`image.insert`** — Fields: `assetId` (required), `at`, `size` (default `[400, 300]`), `caption`, `id`. Built-in `assetId` values: `leaf`, `ship`, `bulb`. Any other value is treated as a web address (needs internet and a picture you are allowed to use).

**`sim.start`** — a live simulation students can play with. Fields: `simId`, `at`, `size` (default `[640, 420]`), `params` (default none), `id`.

| `simId` | What it shows | Sliders shown | Optional `params` |
|---|---|---|---|
| `pendulum` | Swinging pendulum | length 0.25-2 m, swing 5-40 degrees | `gravity` (default 9.8) |
| `projectile` | Throwing a ball | speed 5-30 m/s, angle 10-80 degrees | `gravity` |
| `fraction_pizza` | Pizza cut in equal slices | slices taken, equal slices (1-12) | `denominator` (default 8) |
| `place_value` | Blocks for hundreds, tens, ones | number 0-999 | `number` (default 345, up to 9999) |
| `reaction` | Particles colliding and reacting | heat 1-10 | `a`, `b` (1-16 particles each), `reactants` (two names), `product` |
| `number_balance` | A balance with weights | left side, right side (0-20) | `left`, `right` (lists of weights) |

The list is in code: `src/board/sims/index.tsx` (exported as `SIM_IDS`).
```json
{ "type": "sim.start", "id": "pizza", "simId": "fraction_pizza", "at": [100, 160], "size": [700, 560], "params": { "denominator": 4 } }
```

### Organisers

**`venn`** — 2 or 3 overlapping sets. Fields: `at`, `size` (default `[640, 400]`), `sets` (2-3 of `{ label, items? }`), `both` (items in the overlap), `id`.
**`timeline`** — Fields: `at`, `width` (default 1200), `events` (list of `{ when, label }`), `id`.
```json
{ "type": "venn", "at": [100, 200], "sets": [ { "label": "Even", "items": ["2", "4"] }, { "label": "Prime", "items": ["3", "5"] } ], "both": ["2"] }
{ "type": "timeline", "at": [100, 300], "events": [ { "when": "1831", "label": "Faraday discovers induction" } ] }
```

### Class interaction

| Command | Fields | Notes |
|---|---|---|
| `poll.show` | `questionId` (a question in the lesson's `questions`), `at` (default `[200, 200]`), `id` | Draws the question on the board. The live poll on student tablets is opened by the class engine at question steps. The checker errors if the question id does not exist. |
| `student_work.show` | `submissionId`, `at` (default `[200, 160]`), `studentName?`, `strokes?`, `text?`, `id` | Shows a child's working on the board (for the mentor to discuss). Show a name only with the child's agreement. |
| `recap.build` | `points?` (list of text), `id` | Builds a "Recap" page. If `points` is left out, the lesson's recap points are used. |

## Semantic board ops and the layout engine (live teacher)

The live teacher (Teaching Engine v2) never writes coordinates. A beat carries **board ops** (`src/shared/teaching/types.ts`: `title`, `line`,
`math`, `figure`, `callout`, `point`, `highlight`, `circle`, `underline`, `erase`, `page`, `split`, `parking`, `recap`, `raw`), each pinned to a word, and
`compileBeat(ops, state, narrationWords)` in `src/board/layout/compile.ts` turns them into the commands above.

- **Zones** (1600 × 900): title strip y 30-138; main column x 60-880; figure column x 900-1540 (it is also the second text column once the main column is full); content y 150-812; parking strip y 836-878; full-width items (number lines, timelines, recap) go below everything.
- **Sizes by role**: title 64, `rule` 52 (blue), `step` 46, `note` 38 (grey), `label` 40 (purple), callout 40, parking 34, captions 36. Nothing below 34. Diagram / graph / geometry / sim default 640 × 420, number line 1000 wide, venn 640 × 400, image 400 × 300.
- **No overlap**: every box is the same `estimateBox` the renderer uses. When a page is full (or has 9 things) the engine writes `page.new` (with a one-line "So far: …" strip) and carries on; a split board and the parking lot are redrawn on the new page.
- **Split**: `split` draws a dashed divider at x 800 and two labels; `rule` / `note` / `label` lines go left, `step` / `math` / `figure` / `callout` go right.
- **Callout** = a tinted box (`shape.draw` rect, id `<id>-box`) + text ("Remember: / Careful: / Tip:"); erasing the callout erases both.
- **Ids** are generated when missing (`t1`, `l2`, `m3`, `f4`, `c5` …). Unknown targets and targets on an earlier page are dropped with a warning, never thrown. Re-using an id rubs out the older item first.
- **Teacher feel**: a gesture pinned before its target is drawn is moved to the word where the target is drawn; `highlight` / `circle` / `underline` are preceded by a `pointer.move` to the same item; `holds` (`{at, ms}`) suggest natural pauses after a new picture or a circle.
- **Board critic**: `critiqueScene(commands | CompiledBeat, { initial?, knownIds?, narrationWords?, finalPage?, strict? })` in `src/board/layout/critic.ts` reports overlap, out-of-bounds, tiny text (< 34), more than 9 things on a page, dangling targets, bad commands / timings (errors) and half-empty finished pages (> 70 % of a half, warning). `compileBeat` output always passes it.
- `beatToSegment(beat, state)` (`src/board/layout/beatSegment.ts`) wraps a beat as a normal `Segment` so the existing `LessonPlayer` plays it unchanged.

## Adding a new command type (developer)

1. **Schema.** In `src/shared/types.ts` add a new `z.object({ type: z.literal('my.command'), ... })` to the `BoardCommandSchema` union. Give every field a sensible default so older lessons stay valid. Do not rename existing fields.
2. **Draw it.** Add a component in `src/board/elements/` (props `ElProps<'my.command'>`) and register it in the `switch` on `el.cmd.type` in `BoardStage.tsx`. If it draws a box, teach `src/board/layout.ts` (`estimateBox`) its size.
3. **Engine.** If it is a normal drawable, `engine.ts` already stores it; if it changes pages or the view, handle it in the `switch` in `engine.ts` and add it to the "non-drawable" list there.
4. **Checker.** In `src/shared/lesson/validate.ts`: add it to `extent()` (so off-board warnings work) and `boardTexts()` (so child-safety checks cover its text). If it targets other items, add it to the `TARGETING` set.
5. **Test and demo.** Add an example to `src/board/testdata.ts` and use it once in `src/shared/demo/commandTour.ts`. Run `npm test` and `npm run typecheck`.
6. **Tell the AI.** Check `lessonPrompt` in `src/shared/lesson/generate.ts` and update it if the Subject Expert Agent should start using the command, then add it to this page.
7. Bump `BOARD_COMMAND_VERSION` only for a change that breaks old lessons.

## Adding a diagram or a simulation (developer)

- **Diagram:** add a `DiagramDef` (id, title, drawing, label list with positions) in a file under `src/board/diagrams/`, add it to the `ALL` list in `index.tsx`, and add a row to the table above. The drawing area is a fixed design box; the engine scales it to `size`.
- **Simulation:** add a `SimDef` in `src/board/sims/`, register it in `SIMS` in `index.tsx`, and add the id to the `simId` list in the schema in `types.ts`.
