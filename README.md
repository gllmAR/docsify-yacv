# docsify-yacv

Docsify plugin that turns **build123d code** and **`.glb`/`.gltf` files** into interactive CAD
viewers, powered by [Yet Another CAD Viewer](https://github.com/yeicor-3d/yet-another-cad-viewer).
Build123d runs entirely in the reader's browser (OCP compiled to WebAssembly), so there is no
server, no Python install and no build step.

```build123d height=440 title="build123d — click Run, or Edit the code" preview="assets/preview-part.glb#name=part" poster="assets/preview-part.png" auto-load=false
from build123d import *

with BuildPart() as part:
    Box(34, 22, 8)
    with Locations((0, 0, 4)):
        Cylinder(6, 6)
    Cylinder(3, 20, mode=Mode.SUBTRACT)

part.color = (0.16, 0.47, 0.80, 1)
show(part, vertices=False)  # cleaner look; edges remain selectable
```

On a Docsify page this fence becomes an interactive viewer; on GitHub/Codeberg it stays a readable
Python code block. The same Markdown works everywhere.

[build123d recipes](build123d.md) · [Static models](models.md) · [Interactive parameters](parameters.md) · [Full reference](reference.md)

## Features

- **Live build123d** — `from build123d import *`, `show(...)` and `show_object(...)` execute
  client-side. No backend.
- **Full viewer** — orbit/pan/zoom, clipping planes, exploded view, transparency, edges and
  vertices, face/edge/vertex selection, measurements, orthographic camera, AR and GLB export.
- **Static GLB/GLTF** — one or more models per embed, names, and yacv hot reload
  (`dev+http://localhost:32323`) for local model development. CadQuery exports work too.
- **Docsify-native** — the source stays in the page as a highlighted code block with copy and
  **Edit** actions; the 3D view sits right below it.
- **Live coding, in the page** — edit Python in place or in a fullscreen split view, run it in the
  shared worker, and keep the same viewer/camera. The editor uses Pupitre UI's code-editor design
  and Prism Python highlighting; optional debounced auto-run. No Monaco, no external playground.
- **Interactive parameters** — a `PARAMETERS` list adds a hideable slider panel; changing a value
  reruns the source with `_B3D_LIVE_PARAMS` while keeping the same viewer iframe and camera. This is
  the same convention as b3d-live. **Part.py** downloads the current source with the selected
  values baked in.
- **Configurable sandbox** — pin build123d versions (PyPI, branch, tag, PR), debug wheels, pip
  constraints, Monaco editor, extra packages via micropip.
- **Fast perceived startup** — pair live code with a `preview` GLB and (optionally) a `poster`
  image: the model appears immediately while the sandbox boots or waits for a **Run build123d**
  click, then the live result replaces it.
- **Efficient with many embeds** — nearest-first load queue with capped concurrency, automatic
  unloading of far-offscreen viewers, and one viewer app per fence instead of per model.
- **Optimized embedded viewer** — the repo ships a headless, pruned yacv build: no Monaco, drawers
  closed, full-canvas 3D and a ~6s faster Python bootstrap.
- **Shared Python worker (default)** — run every live embed with the same settings in **one**
  Pyodide instance. First boot ~12–20s, then each example renders in well under a second and the
  preview/poster stays visible. No self-hosting is required: the worker is fetched (CORS) from the
  hosted viewer and run from a stable `data:` SharedWorker, so all docs tabs share one interpreter
  (a dedicated Blob worker is the fallback). A staged progress strip shows the current phase and
  elapsed time during the first boot.
- **No build, static hosting** — the plugin is a single root-level `docsify-yacv.js`, committed and
  served as-is. The repository root is the docsify demo.

## Quick Start (Docsify)

Add the plugin after docsify. It **auto-registers** itself with Docsify.

```html
<!DOCTYPE html>
<html>
  <body>
    <div id="app"></div>

    <link rel="stylesheet" href="https://cdn.jsdelivr.net/npm/docsify@5/dist/themes/core.min.css" />
    <link
      rel="stylesheet"
      href="https://cdn.jsdelivr.net/npm/docsify@5/dist/themes/addons/core-dark.min.css"
      media="(prefers-color-scheme: dark)"
    />

    <script>
      window.$docsify = {
        name: 'My CAD docs',
        yacv: {
          version: 'stable', // build123d version for live code
          height: '460px',
        },
      };
    </script>

    <script src="https://cdn.jsdelivr.net/npm/docsify@5/dist/docsify.min.js"></script>
    <script src="https://gllmar.github.io/docsify-yacv/docsify-yacv.js"></script>
  </body>
</html>
```

Alternatives for the plugin `<script>`:

```html
<!-- jsDelivr from GitHub -->
<script src="https://cdn.jsdelivr.net/gh/gllmAR/docsify-yacv/docsify-yacv.js"></script>

<!-- locally: copy docsify-yacv.js next to your docs -->
<script src="./docsify-yacv.js"></script>
```

No `plugins: [...]` entry is needed: the script registers the plugin. Load it after
`window.$docsify` is defined (the order above).

### npm / bundlers

The ESM entry exports the plugin factory and does **not** auto-register:

```bash
npm install docsify-yacv
```

```js
import DocsifyYacv from 'docsify-yacv';

window.$docsify = {
  yacv: {
    viewer: 'https://yeicor-3d.github.io/yet-another-cad-viewer/',
    version: 'stable',
  },
  plugins: [DocsifyYacv()],
};
```

Factory options take precedence over `window.$docsify.yacv`. TypeScript definitions are included.

## Usage

### Live build123d code

````markdown
```build123d height=440 title="Parametric knob" version=stable
from build123d import *

with BuildPart() as knob:
    Cylinder(14, 6)
    with Locations((0, 0, 6)):
        Cylinder(9, 10)

show(knob)
```
````

The fence body is gzip-compressed with `CompressionStream` and sent to the viewer as base64url
`pg_code` in the iframe hash, then executed by the yacv playground (Pyodide + OCP.wasm).

Supported languages: `build123d`, `b3d`, `b123d`, `yacv-build123d`, `yacv-py`, `yacv-python`, or
`python yacv` if you want to keep Python highlighting.

Per-embed options are space separated: `height`, `title`, `version`/`b3d-version`, `debug`,
`constraints`, `editor`, `code` (`show`/`hide`), `code-src`, `preview`, `poster`, `models`/`src`,
`lazy`, `auto-load`, `chrome`, `open`, `viewer`, `editable`, `autorun`, plus every yacv viewer setting (`edgeWidth=2`,
`autoplay=false`, ...).
Values with spaces must be quoted: `title="My part"`.

### Interactive parameters

Add a JSON-compatible `PARAMETERS` list to a live snippet:

```python
PARAMETERS = [
  {"name": "width", "label": "Width", "type": "int",
   "min": 20, "max": 80, "step": 2, "default": 44},
  {"name": "hole", "label": "Hole diameter", "type": "float",
   "min": 3, "max": 16, "step": 0.5, "default": 7, "unit": "mm"},
]

from build123d import *
values = globals().get("_B3D_LIVE_PARAMS", {})
width = float(values.get("width", 44))
hole = float(values.get("hole", 7))
...
```

The plugin renders a hideable **Parameters** panel. In worker mode the iframe
is not recreated on a parameter change: the worker reruns the source with
`_B3D_LIVE_PARAMS` and replaces only the model, preserving the camera and scene
context. The panel can be toggled from **Params − / Params +**. This matches the
b3d-live convention.

See [Interactive parameters](parameters.md) for a live example and
[Pharmakon components](components.md) for exported component previews.

### Drawing sheets

Static SVG/PNG sheets use `sheet` or `sheets`. The toolbar gets a **Sheet**
button, a selector for multiple sheets, and a fit/zoom/pan overlay.

```markdown
```yacv height=460 title="VOX integration" sheets="out/projection.svg,out/speakers.svg,out/lectern.svg"
assets/assembly.glb
```
```

Sheets are static files. Live Python sheet generation remains b3d-live-only
because the yacv iframe has no sheet bridge.

### Static models

````markdown
```yacv height=400 title="Exported assembly"
assets/models/assembly.glb
assets/models/assembly-edges.glb#name=edges
```
````

One URL per line; blank lines and `#` comments are ignored. Relative URLs resolve against the docs
page. Export the files from build123d with [yacv-server](https://pypi.org/project/yacv-server/):

```python
import os

# Don't start the interactive hot-reload server in CI (must happen before import)
if os.environ.get("CI"):
    os.environ["YACV_DISABLE_SERVER"] = "1"

from build123d import *
from yacv_server import show, export_all

with BuildPart() as part:
    Box(40, 24, 5)
    Cylinder(6, 5, mode=Mode.SUBTRACT)

show(part, names="assembly")
export_all("docs/assets/models")   # writes assembly.glb
```

Cross-origin model hosting needs CORS, including `HEAD` (yacv checks `ETag`s). GitHub Pages does
this automatically; self-host the viewer to avoid CORS entirely. See [Static models](models.md).

### `<yacv>` element

For external Python sources or richer attributes:

```html
<yacv src="examples/bracket.py" code="show" height="420" title="Bracket"></yacv>

<yacv height="420" title="Inline script">

<script type="text/x-python">
from build123d import *
show(Sphere(10))
</script>

</yacv>
```

The plugin inserts the blank lines markdown needs around `<script>` bodies automatically. Adding
them yourself keeps the Markdown renderable without the plugin.

## Configuration

All options are optional under `window.$docsify.yacv` (or the factory for bundlers).

```js
window.$docsify = {
  yacv: {
    version: 'stable',
    height: '460px',
    settings: {
      edgeWidth: 2,
      autoplay: true,
    },
  },
};
```

| Option | Default | Description |
| ------ | ------- | ----------- |
| `viewer` | `https://gllmar.github.io/docsify-yacv/viewer/` | Headless optimized viewer for embeds (absolute or relative). |
| `openViewer` | `https://yeicor-3d.github.io/yet-another-cad-viewer/` | Viewer used by the **Open** action (full upstream build with the editor). |
| `runtime` | `worker` | `worker` (shared Pyodide per settings group) or `viewer` (Pyodide per embed). |
| `workerUrl` | `https://gllmar.github.io/docsify-yacv/viewer/yacv-worker.js` | Shared worker script (cross-origin is fetched and run from a stable `data:` SharedWorker). |
| `sharedWorker` | `true` | Use `SharedWorker` so all docs tabs share one interpreter (per settings group). |
| `workerWarmup` | `true` | Pre-boot the shared worker on idle when a live embed exists. |
| `cache` | `true` | Cache worker GLBs in IndexedDB; unchanged snippets skip Pyodide on repeat visits. |
| `workerIdleMs` | `1800000` | Stop an idle shared worker after this many ms (`0` = never). |
| `height` | `480px` | Default stage height (number = px, CSS length, or `auto`). |
| `title` | `''` | Default toolbar title. |
| `poster` | `''` | Poster image for preview-only (`auto-load=false`) embeds; shown instantly. |
| `version` | `stable` | build123d version for live code. |
| `debug` | `false` | Use OCP.wasm debug wheels. |
| `constraints` | `''` | Pip constraints (`;`/newline separated or JSON mapping). |
| `editor` | `0` | In-iframe Monaco opacity (`0` hides it; docsify shows the code). Ignored by the headless viewer. |
| `lazy` | `true` | Create iframes when they approach the viewport. |
| `preloadViewer` | `true` | Preload the viewer's main modules/styles from `viewer/manifest.json`. |
| `prefetchModels` | `true` | Preload static GLB/GLTF bytes when the model origin differs from the viewer. |
| `liveEdit` | `true` | Enable the in-page **Edit** action and fullscreen live editor. |
| `autorun` | `false` | Re-run edited code automatically after a 900ms debounce. |
| `puiCss` | hosted `vendor/pupitre-ui/pupitre-ui.css` | Pupitre UI stylesheet for the editor; `false` uses a plain textarea. |
| `lazyMargin` | `200px` | How far before the viewport lazy embeds start loading. |
| `maxConcurrent` | `2` | Maximum iframes created at the same time. |
| `maxLiveConcurrent` | `2` | Maximum live build123d sandboxes loaded at once. |
| `liveSlotMs` | `30000` | How long a loaded live sandbox holds its slot (`0` = until unloaded). |
| `unloadOffscreen` | `true` | Unload far-offscreen iframes (`'static'` = only non-code embeds, `false` = keep all). |
| `unloadMargin` | `100% 0px` | How far outside the viewport an embed is unloaded. |
| `autoLoad` | `true` | `false` shows a **Load 3D viewer** button. |
| `chrome` | `true` | Show the embed toolbar. |
| `openInNewTab` | `true` | Show the **Open** action (full viewer with editor). |
| `settings` | `{}` | Extra yacv viewer settings for every embed. |
| `base` | docs page URL | Base URL/resolver for relative assets. |

The editor/fullscreen surface uses [Pupitre UI](https://codeberg.org/gllm/pupitre-ui)'s code-editor
design and vendored stylesheet (MIT); the Python tokenizer is contributed upstream. Refresh the
stylesheet with `npm run pui:sync`.

See the [full reference](reference.md) for fence attributes, every yacv setting, behaviour,
performance notes, styling variables, security notes and troubleshooting.

## Full build123d support

| Capability | How |
| ---------- | --- |
| Execute build123d in the browser | Any `build123d`/`b3d` fence (Pyodide + OCP.wasm). |
| Pin the build123d version | `version=0.13.0`, `version=dev`, `version=pull/123/head` |
| Debug wheels / package constraints | `debug`, `constraints="numpy<2;packaging>=24"` |
| `show_object()` from `ocp_vscode` | Provided by the yacv sandbox. |
| Colors, multiple objects, highlights | `obj.color = (r,g,b,a)` + `show(a, b, highlight)` |
| Textures and images | Data URIs or files via yacv's `show(..., texture=...)`. |
| Keep examples in real `.py` files | `code-src="examples/part.py"` or a `yacv` fence with a `.py` URL |
| Editable sandbox inside the docs | `editor=0.9` with `runtime=viewer` and the upstream viewer |
| Additional pure-Python packages | `await micropip.install("bd_warehouse")` inside the snippet |
| Static export for fast pages | `yacv_server.export_all()` + a `yacv` fence |

## Optimized embedded viewer

The **default `viewer`** is a **headless, pruned yacv build** prepared for the
[b3d-live VS Code extension](https://codeberg.org/gllm/Open-VSX-yet-another-cad-viewer) and hosted
from this repository (`viewer/`):

- both side drawers start closed and the 3D scene fills the embed
- the playground runs headless: **Monaco is never loaded** and its assets are pruned from the build
- the Python bootstrap stubs four heavy/unused wheels (`threejs-materials` ~90 MB, `sympy`,
  `scikit-learn`, `IPython`), cutting a warm live bootstrap from roughly 21–24s to ~15s
- static/preview embeds run in mesh mode and never start Pyodide at all

Use it for embeds; **Edit** and **Fullscreen** use the in-page editor and the shared worker. The
**Open** action still points at the full upstream viewer if you want its Monaco playground:

These are the defaults, so nothing needs configuring:

```js
window.$docsify = {
  yacv: {
    viewer: 'https://gllmar.github.io/docsify-yacv/viewer/',
    openViewer: 'https://yeicor-3d.github.io/yet-another-cad-viewer/',
  },
};
```

Copy the `viewer/` directory into your static site and use `viewer: './viewer/'` for a same-origin,
offline-capable embed. The `editor` option is ignored by the headless viewer; use **Edit**,
**Fullscreen**, or the separate **Open** action.
Point `viewer` at the upstream URL if you need the in-iframe Monaco editor. See
[`viewer/NOTICE.md`](viewer/NOTICE.md) for provenance and licensing.

## Shared Python worker (default)

With `runtime: 'worker'` (the default), **one** Pyodide instance (build123d + OCP + yacv_server) per
`version`/`debug`/`constraints` combination serves the live embeds on the page. The viewers stay in
cheap mesh mode and receive GLBs from the worker; previews/posters remain visible while the first
example builds.

```js
// These are the defaults.
window.$docsify = {
  yacv: {
    viewer: 'https://gllmar.github.io/docsify-yacv/viewer/',
    openViewer: 'https://yeicor-3d.github.io/yet-another-cad-viewer/',
    runtime: 'worker',
    workerUrl: 'https://gllmar.github.io/docsify-yacv/viewer/yacv-worker.js',
  },
};
```

- **No self-hosting needed.** The plugin fetches the worker script (GitHub Pages allows CORS) and
  runs it from a stable `data:` SharedWorker. A cross-origin viewer receives GLBs through a
  `postMessage` bridge in `viewer/index.html`; a same-origin viewer uses its direct API.
- **Fallback:** if the worker cannot start (CSP, network) or the viewer has no bridge/API, the embed
  automatically reloads with the per-viewer runtime.
- First run bootstraps Pyodide (~12–20s warm cache); later runs with the same settings take
  **~0.5–1s**. Static/preview embeds never boot Python.
- While the worker boots or runs, the embed shows a staged progress strip — *Starting the Python
  runtime…*, *Installing build123d and the CAD kernel…*, *Running build123d…*, *Preparing the 3D
  model…* — with an elapsed timer. The poster/preview stays visible underneath, so the first
  12–20s never looks frozen.
- Workers are shared **per settings combination**: embeds with the same `version`, `debug` and
  `constraints` reuse one interpreter; a different combination gets its own shared worker. The
  version/debug examples in the demo are `auto-load=false`, so their extra workers only boot on
  **Run**.
- `SharedWorker` is used by default: same-origin worker scripts load directly; cross-origin scripts
  are fetched once and run from an identical `data:` URL in every tab, so the browser reuses one
  interpreter. Set `sharedWorker: false` to force a per-tab dedicated (Blob) worker.
- `workerWarmup` (default `true`) pre-boots the worker on idle for auto-load live embeds; preview-only
  embeds warm shortly after their preview/poster appears (or on pointer/focus intent).
- `maxLiveConcurrent` is bypassed in worker mode (each worker serializes its runs).
- Worker GLBs are cached in IndexedDB by code + settings. Repeat visits render unchanged
  snippets **without booting Pyodide at all**; set `cache: false` (or `cache=false` on a fence) for
  snippets whose output depends on time/randomness/files.
- Idle workers are stopped after `workerIdleMs` (30 min default) to release memory. Use
  `DocsifyYacv.clearCache()` / `clearResultCache()` to drop the IndexedDB cache after changing the
  worker or renderer implementation.
- CSP must allow `data:` workers (and `blob:` for the dedicated fallback), jsDelivr (Pyodide,
  Prism and the on-demand PUI stylesheet), and the worker script origin. Otherwise use
  `runtime: 'viewer'` or self-host a compatible worker. Copying `viewer/` + `yacv-worker.js` next to
  your docs gives a same-origin offline setup; set `puiCss: false` to avoid the hosted stylesheet.

## Time to interactive

Measured on the live demo with a warm browser cache (Chromium, M1-class machine):

| Embed | Time until the model is visible |
| ----- | ------------------------------- |
| Preview with `poster` (image) | **<0.5s**; interactive viewer on hover/tap |
| Static `yacv` model (GLB) | ~1s cold / ~0.3s warm with posters/preloads |
| Live build123d **with `preview`** | preview in ~1–3s; live geometry replaces it when the sandbox finishes |
| Live build123d **with `preview` + `auto-load=false`** | preview in ~1–3s; sandbox starts only on **Run build123d** |
| Live build123d, optimized viewer (per-viewer runtime) | **~15s** warm cache |
| Live build123d, shared worker, **first** example | ~12–20s boot (preview/poster visible meanwhile) |
| Live build123d, shared worker, **later** examples | **~0.5–1s** |
| Live build123d, shared worker, **cached repeat visit** | **no Pyodide boot** (IndexedDB GLB) |
| Live build123d, upstream viewer | ~21–30s (includes Monaco) |

The live sandbox cost is dominated by Pyodide boot plus installing/importing build123d, OCP and the
scientific Python stack — not by this plugin. The optimized `viewer/` build removes Monaco and stubs
unused wheels, which is where the ~6s improvement comes from. Practical mitigations:

- **Add a `preview` GLB.** Export the same model with `yacv_server.export_all()` and use the live
  model's variable name: `preview="assets/part.glb#name=part"`. yacv renders it immediately and
  replaces it when the sandbox output arrives.
- **Combine it with `auto-load=false`.** The preview still loads, and readers get a
  **Run build123d** button that starts the sandbox. This keeps pages fast and avoids ~20s of CPU
  for readers who only want to look at the model.
- **Prefer static GLBs** for anything that does not need to be executable.
- **Keep one or two live embeds per page.** Each live embed boots its own Pyodide instance.
- **Use `auto-load=false`** for optional live examples; readers opt in with a click.
- **Tune `lazyMargin`** (default `200px`): smaller values avoid starting off-screen sandboxes early.
- The plugin adds `preconnect`/`dns-prefetch` hints for the viewer, Pyodide CDN and (on live pages)
  PyPI/OCP.wasm origins.
- Static models are prefetched with `<link rel="preload" as="fetch">` when an embed is queued and
  the model is on a different origin than the viewer, overlapping the model download with the viewer
  app boot. Turn it off with `prefetchModels: false`.

## Static hosting

There is no build step. The repository root **is** the site:

```
index.html          docsify demo
README.md           demo home / this documentation
docsify-yacv.js     the plugin (committed IIFE, auto-registering)
docsify-yacv.esm.js ESM entry for npm/bundlers
viewer/             optimized headless yacv + shared Python worker (see viewer/NOTICE.md)
build123d.md        docs pages
models.md
reference.md
assets/             demo GLB and Python files
.nojekyll           serve files as-is on GitHub Pages
```

To publish the demo, set **Settings → Pages → Deploy from a branch → `main` / `(root)`**. There is
no workflow, no `npm install` and no build step: GitHub serves the committed files directly (the
root `.nojekyll` disables Jekyll). Any static host (Netlify, Codeberg Pages, S3, a local
`python -m http.server`) works the same way.

If you edit `src/`, regenerate the two committed artifacts with:

```bash
npm run build
```

## Development

```bash
npm install
npm run build         # docsify-yacv.js + docsify-yacv.esm.js
npm test              # unit tests (node:test)
npx playwright install chromium
npm run test:e2e      # docsify 5 + 4 in a real browser
npm run demo          # serves the repo root with CORS at http://localhost:8080/
npm run demo:models   # regenerate assets/*.glb
```

Project layout:

```
src/
  index.js       plugin entry (ESM, factory)
  iife.js        global + docsify auto-registration
  options.js     defaults, yacv setting schema
  parse.js       fence/attribute parsing, <yacv> normalization
  encode.js      gzip + base64url pg_code
  url.js         viewer URL construction
  mount.js       docsify hooks glue, DOM, lazy loading
  styles.js      injected stylesheet
scripts/         build + demo servers + demo model generator
test/unit/       node:test unit tests
test/e2e/        Playwright tests against a stub viewer
```

The CI workflow verifies that the committed `docsify-yacv.js` / `docsify-yacv.esm.js` are up to
date with `src/`.

## Compatibility

- docsify 5.x and newer.
- Modern browsers with `IntersectionObserver`; `CompressionStream` enables compact code URLs.
- No runtime dependencies.

## License

MIT. [Yet Another CAD Viewer](https://github.com/yeicor-3d/yet-another-cad-viewer) is MIT too;
build123d is Apache-2.0, OCP.wasm is LGPL-2.1 (loaded at runtime by the viewer).
