# Reference

## Plugin options

With the auto-registering `docsify-yacv.js`, configure the plugin under `window.$docsify.yacv`:

```js
window.$docsify = {
  yacv: {
    version: 'stable',
    height: '460px',
    settings: { edgeWidth: 1, autoplay: true },
  },
};
```

When importing the ESM build (bundlers, npm), pass options to the factory instead. Factory options
win over `$docsify.yacv`, which wins over the defaults; the ESM entry does not auto-register, so add
it to `plugins`:

```js
import DocsifyYacv from 'docsify-yacv';

window.$docsify = {
  yacv: { version: 'stable' },
  plugins: [DocsifyYacv({ height: '460px' })],
};
```

| Option         | Type                | Default                                          | Description |
| -------------- | ------------------- | ------------------------------------------------ | ----------- |
| `viewer`       | `string`            | `https://gllmar.github.io/docsify-yacv/viewer/`  | Headless optimized yacv for embeds (absolute or relative). |
| `openViewer`   | `string`            | `https://yeicor-3d.github.io/yet-another-cad-viewer/` | Viewer used by the **Open** action (full upstream build with the editor). |
| `runtime`      | `'viewer' \| 'worker'` | `worker`                                     | Shared Pyodide per settings group, or Pyodide per embed. |
| `workerUrl`    | `string`            | `https://gllmar.github.io/docsify-yacv/viewer/yacv-worker.js` | Shared worker script (cross-origin is fetched and run from a stable `data:` SharedWorker). |
| `sharedWorker` | `boolean`           | `true`                                           | Use `SharedWorker` so all docs tabs share one interpreter. |
| `workerWarmup` | `boolean`           | `true`                                           | Pre-boot the shared worker on idle. |
| `cache`        | `boolean`           | `true`                                           | Cache worker GLBs in IndexedDB for repeat visits. |
| `workerIdleMs` | `number`            | `1800000`                                        | Stop an idle shared worker (`0` = never). |
| `height`       | `number \| string`  | `480px`                                          | Default viewer height. Numbers are pixels; `auto` uses a 4:3 area. |
| `title`        | `string`            | `''`                                             | Default toolbar title. |
| `poster`       | `string`            | `''`                                             | Poster image for preview-only (`auto-load=false`) embeds. |
| `version`      | `string`            | `stable`                                         | build123d version for live code (`stable`, `0.9.1`, `dev`, `pull/123/head`, ...). |
| `debug`        | `boolean`           | `false`                                          | Use OCP.wasm debug wheels. |
| `constraints`  | `string`            | `''`                                             | Pip constraints for the sandbox, newline or `;` separated, or a JSON mapping. |
| `editor`       | `number \| string`  | `0`                                              | Opacity of the in-iframe Monaco editor. `0` hides it (code is shown by docsify instead); `show` = `0.9`. Ignored by the headless viewer. |
| `lazy`         | `boolean`           | `true`                                           | Create the iframe only when the embed approaches the viewport. |
| `preloadViewer` | `boolean`          | `true`                                           | Preload viewer modules/styles from `viewer/manifest.json`. |
| `prefetchModels` | `boolean`         | `true`                                           | Preload GLB/GLTF bytes on a different origin than the viewer. |
| `liveEdit` | `boolean` | `true` | Enable the in-page code editor and fullscreen live view. |
| `autorun` | `boolean` | `false` | Re-run edited code automatically (900ms debounce). |
| `puiCss` | `string \| false` | hosted `vendor/pupitre-ui/pupitre-ui.css` | Pupitre UI stylesheet for the editor; `false` = plain textarea. |
| `lazyMargin`   | `string \| number`  | `200px`                                          | How far before the viewport a lazy embed starts loading. |
| `maxConcurrent` | `number`           | `2`                                              | Maximum iframes created at the same time (nearest first). |
| `maxLiveConcurrent` | `number`        | `2`                                              | Maximum loaded live build123d sandboxes. A sandbox holds the slot until unloaded or `liveSlotMs`. |
| `liveSlotMs`   | `number`            | `30000`                                          | How long a loaded live sandbox holds its live slot (`0` = until unloaded). |
| `unloadOffscreen` | `boolean \| 'static'` | `true`                                        | Remove far-offscreen iframes to free memory. `'static'` keeps live sandboxes alive. |
| `unloadMargin` | `string \| number`  | `100% 0px`                                       | How far outside the viewport an embed is unloaded. |
| `autoLoad`     | `boolean`           | `true`                                           | When `false`, show a **Load 3D viewer** button. With a `preview`/static model it instead loads the preview and shows a **Run build123d** button for the sandbox. |
| `chrome`       | `boolean`           | `true`                                           | Show the toolbar (title, badge, code toggle, reload, open). |
| `openInNewTab` | `boolean`           | `true`                                           | Show the **Open** action that opens the model in the full viewer. |
| `settings`     | `object`            | `{}`                                             | Extra yacv frontend settings applied to every embed. |
| `base`         | `string \| fn`      | docs page URL                                    | Base URL (or `src => url` function) for relative model/code paths. |

## Fence attributes

Attributes follow the fence language, space separated. Values with spaces must be quoted.
Flag attributes (`debug`, `open`, `yacv` when combined with `python`) need no value.

````markdown
```build123d height="60vh" title="My part" version=dev editor=0.8 debug constraints="numpy<2" autoplay=false
from build123d import *
show(Box(10, 10, 10))
```
````

| Attribute         | Aliases                    | Description |
| ----------------- | -------------------------- | ----------- |
| `height`          |                            | Stage height (number = px, CSS length, or `auto`). |
| `title`           |                            | Toolbar title. |
| `version`         | `b3d-version`              | build123d version for this embed. |
| `debug`           |                            | Use debug wheels (flag or `true`/`false`). |
| `constraints`     |                            | Pip constraints (`;` or `\n` separated). |
| `editor`          |                            | Editor opacity (`0`..`1`, `show`, `hide`). |
| `code`            | `show-code`                | Show/hide the source panel (`show`, `hide`, `true`, `false`). |
| `code-src`        |                            | External `.py` file to execute (instead of inline code). |
| `models`          | `src`, `preload`          | Static model URL(s) to load, comma separated. |
| `sheet` / `sheets` | | Static SVG/PNG drawing sheet URL(s), comma separated; enables the Sheet selector. |
| `preview`         |                           | Static GLB shown while live code boots (use `#name=<variable>` to let yacv replace it). |
| `poster`          |                           | Image shown instantly for preview-only embeds; hover/tap loads the viewer. |
| `lazy`            |                            | Override the global lazy setting. |
| `auto-load`       | `autoload`                 | Override the global auto-load setting. |
| `chrome`          |                            | Override the global toolbar setting. |
| `open`            |                            | `false` hides the **Open** action. |
| `viewer`          |                            | Override the viewer URL for this embed. |
| `runtime`         |                            | `viewer` or `worker` for this embed (workers are shared per settings). |
| `cache`           |                            | `false` disables the IndexedDB result cache for this embed. |
| `editable`        | `live-edit`, `edit-code`   | Enable/disable the in-page editor for this live embed. |
| `autorun`         | `run-on-change`            | Re-run edited code after a 900ms pause. |
| `pui-css`         |                            | Override the Pupitre UI stylesheet URL (or `false` for plain textarea). |

Any [yacv setting](#yacv-settings) can also be used as an attribute (case-insensitive, dashes and
underscores are ignored): `edgeWidth=2`, `autoplay=false`, `pg_opacity_loaded=0.5`, ...

## Fence languages

| Language | Meaning |
| -------- | ------- |
| `build123d`, `b3d`, `b123d`, `yacv-build123d`, `yacv-b3d`, `yacv-py`, `yacv-python` | Body is build123d/Python source, executed in the sandbox. |
| `python yacv` / `py b3d` | Same, but keeps the `python` language for editors/Prism. |
| `yacv`, `yacv-model`, `yacv-models` | Body is a list of `.glb`/`.gltf`/`.py` URLs. Bodies that look like Python are auto-detected as live code. |

## The `<yacv>` element

Use it when you need a code file, a script tag, or attribute names that are awkward in a fence.
Options are the same as fence attributes.

```html
<yacv src="assets/models/assembly.glb" height="420" title="Assembly"></yacv>

<yacv src="examples/knob.py" code="show" editor="0.9"></yacv>

<yacv height="420" title="Inline">

<script type="text/x-python">
from build123d import *
show(Box(10, 20, 30))
</script>

</yacv>
```

> **Blank lines matter.** Markdown only keeps the script content raw if the `<script>` line starts a
> fresh HTML block. The plugin inserts the necessary blank lines automatically; adding them yourself
> is still recommended so the Markdown also renders sanely without the plugin.

A `src` ending in `.py` is treated as source code; any other `src` is a model. `models` accepts a
comma separated list. Inner `<script type="text/x-python">` blocks are concatenated.

## yacv settings

These are forwarded to the viewer. See the
[yacv documentation](https://github.com/yeicor-3d/yet-another-cad-viewer) for details.

| Setting | Type | Description |
| ------- | ---- | ----------- |
| `loadHelpers` | boolean | Load the edges/vertices helper models. |
| `edgeWidth` | number | Edge line width in pixels (`0` = basic GL lines). |
| `autoplay` | boolean | Play GLTF animations. |
| `arModes` | string | `model-viewer` AR modes. |
| `zoomSensitivity`, `orbitSensitivity`, `panSensitivity` | number | Camera control sensitivity. |
| `exposure`, `shadowIntensity`, `environment`, `environmentIntensity`, `skybox` | mixed | Lighting and background. |
| `displayLoadingEveryMs`, `monitorEveryMs`, `monitorOpenTimeoutMs` | number | Loading/update polling timings. |
| `pg_version`, `pg_debug`, `pg_constraints` | mixed | Playground settings (usually set with `version`, `debug`, `constraints`). |
| `pg_opacity_loading`, `pg_opacity_loaded` | number | Editor opacity (usually set with `editor`). |

`preload` and `pg_code` are managed by the plugin; use `models` and code fences instead.

## Behaviour

1. On every docsify `doneEach`, new `<pre data-lang>` blocks and `<yacv>` elements inside
   `.markdown-section` are upgraded. Navigation re-processes the page from scratch.
2. **Live code** is gzip-compressed with the browser's `CompressionStream` and base64url-encoded
   into the iframe hash (yacv's `pg_code`). The viewer then installs build123d + OCP.wasm in a
   Pyodide worker and executes the code. If `CompressionStream` is unavailable, raw source is
   passed instead.
3. **Static models** become repeated `preload` hash parameters. Relative URLs resolve against
   `base` (the docs page by default).
4. The iframe is created on first intersection (or immediately when `lazy=false`), never
   re-created on scroll. `Reload` recreates it; navigating away destroys it.
5. The docsify source block is kept and reused as the code panel; `code=hide` collapses it behind a
   **Show code** button. Fetched/`<script>` sources get a generated code panel with a copy button.
6. `Open` opens the viewer URL (including compressed code) in a new tab. For live code it uses an
   editor opacity of `0.9` (unless you configured `editor`), so readers can edit and re-run the
   example there. `Reload` resets the embedded iframe.
7. `preview`, `src`, `models` and `preload` are all passed as yacv `preload` parameters. The viewer
   renders them while the sandbox boots; a live model with the same `#name=` replaces its preview.
8. Iframes are started through a nearest-first queue (`maxConcurrent`). Live embeds additionally
   acquire one of `maxLiveConcurrent` slots, released on unload or after `liveSlotMs`. Far-offscreen
   iframes are removed (`unloadOffscreen`) and recreated when they approach the viewport again.

## Embed chrome and the yacv sidebars

The viewer is the full yacv application, not a minimal model widget. On landscape embeds (width >
height) yacv opens its **Models** and **Tools** sidebars by default; close them with the X buttons in
their toolbars to give the model the full width. This is yacv's own layout logic and is
independent of this plugin.

With the default `editor=0`, yacv moves its Monaco editor off-screen; a slim **Playground** toolbar
may remain visible at the top of the iframe, from which readers can bring the editor back. Set
`editor=0.9` to show the editor directly, or rely on the docsify code panel plus the **Open**
action.

## Optimized viewer build

The default `viewer` is a prebuilt headless yacv (see
[`viewer/NOTICE.md`](viewer/NOTICE.md)). Compared with the upstream viewer:

- no Monaco assets/requests (the playground runs headless)
- drawers start closed, the 3D scene fills the frame
- fast Python bootstrap (mock `threejs-materials`, `sympy`, `scikit-learn`, `IPython`)
- mesh/static embeds never bootstrap Pyodide

These are the defaults. To self-host, copy `viewer/` and use:

```js
window.$docsify = {
  yacv: {
    viewer: './viewer/',
    openViewer: 'https://yeicor-3d.github.io/yet-another-cad-viewer/',
  },
};
```

Set `viewer` to the upstream URL if you need the in-page Monaco editor (`editor` option).

## Viewer preloading

`viewer/manifest.json` lists the viewer's main modules and stylesheet. When the first embed is
created, the plugin fetches the manifest and injects `modulepreload` / style preload links, so the
viewer bundle starts downloading before the iframe exists. Regenerate the manifest after replacing
the viewer build:

```bash
npm run viewer:manifest
```

Set `preloadViewer: false` if you do not want to preload the viewer.

## Interactive parameters

A live snippet can expose a JSON-compatible `PARAMETERS` list:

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
```

The plugin renders a hideable **Parameters** panel and injects
`_B3D_LIVE_PARAMS` into the source for every run. In worker mode, changing a
value keeps the iframe and camera alive and replaces only the worker's models.
Use **Params − / Params +** or the panel **Hide** action. This is the same
convention used by b3d-live. See [Interactive parameters](parameters.md).

## Live editing and fullscreen

Every live code panel gets an **Edit** action when `liveEdit` is enabled (default). The editor is a
Pupitre UI code-editor surface: a transparent textarea over a Prism-highlighted layer, with line
numbers and Python colors. `Ctrl/⌘+Enter` runs; **Reset** restores the original source; **Done**
returns to the read-only view. `autorun` (global or per fence) re-runs 900ms after typing stops.

The toolbar **Fullscreen** action promotes the existing embed to a fixed viewport grid — code on
the left, the same viewer iframe on the right. The iframe is not moved or recreated, so the loaded
model, camera and shared worker stay alive. `Escape` or **Exit** returns to the page. The fullscreen
surface is ours; it never navigates to the external playground. The toolbar code toggle
hides/shows the editor pane to maximize the viewer, and Escape also works while focus is inside the
vendored viewer iframe (it forwards the key to the docs page). Run buttons are disabled while a run
is in flight.

```markdown
```build123d title="Live knob" autorun
from build123d import *
show(Box(10, 10, 10))
```
```

The editor is loaded on demand. The stylesheet defaults to the hosted
`vendor/pupitre-ui/pupitre-ui.css`; set `puiCss: false` to use a plain textarea, or point `puiCss`
at a self-hosted copy. Prism's Python grammar is loaded only if the docs theme did not provide it.

## Model prefetching

When a static embed is queued, the plugin adds
`<link rel="preload" as="fetch" crossorigin="anonymous">` for each GLB/GLTF URL **on a different
origin than the viewer** (the default: docs-hosted models, hosted viewer). The model starts
downloading while the viewer application boots; the viewer's own CORS fetch then reuses the HTTP
cache entry. Models served from the viewer's own origin are skipped because their credentials mode
would not match the preload. Disable with:

```js
window.$docsify = { yacv: { prefetchModels: false } };
```

## Shared worker runtime

`runtime: 'worker'` is the default. One Pyodide instance per `version`/`debug`/`constraints`
combination executes all matching live code. Viewers run in mesh mode and receive GLB bytes through
their same-origin API or the cross-origin `postMessage` bridge in `viewer/index.html`.

```js
// Defaults
window.$docsify = {
  yacv: {
    viewer: 'https://gllmar.github.io/docsify-yacv/viewer/',
    openViewer: 'https://yeicor-3d.github.io/yet-another-cad-viewer/',
    runtime: 'worker',
    workerUrl: 'https://gllmar.github.io/docsify-yacv/viewer/yacv-worker.js',
  },
};
```

Requirements and limits:

- the worker script may be cross-origin: it is fetched (CORS) and run from a stable `data:` URL,
  so a `SharedWorker` is reused by every docs tab; same-origin scripts load directly. Pyodide and
  the bootstrap are fetched from their CDNs;
- `sharedWorker: false` forces a per-tab dedicated (Blob) worker;
- boot and run milestones are shown as a staged progress strip over the poster/placeholder:
  `runtime` → `packages` → `code` → `export`, with an elapsed timer (Pyodide has no byte-level
  progress API, so these are real milestones, not a time estimate);
- the viewer may be cross-origin: models are delivered via the postMessage bridge; a viewer without
  a bridge/API triggers an automatic fallback to the per-viewer runtime;
- the worker boots once per settings group (~12–20s warm cache), then runs are ~0.5–1s;
- each run is isolated (user globals are removed), and `yacv.clear()` runs before the snippet;
- `workerWarmup: true` (default) pre-boots on idle for auto-load live embeds; preview-only embeds
  warm shortly after their preview/poster or on pointer/focus intent; `false` disables it;
- `maxLiveConcurrent` is ignored in worker mode;
- worker GLBs are cached in IndexedDB keyed by code + settings; repeat visits render unchanged
  snippets without booting Pyodide. Disable with `cache: false` for nondeterministic code;
- idle workers are stopped after `workerIdleMs` (30 min default); use `DocsifyYacv.clearCache()`
  after changing worker/renderer behavior;
- CSP must allow `data:` workers (and `blob:` for the fallback), jsDelivr (Pyodide, Prism and the
  PUI stylesheet when hosted), and the worker script origin. Otherwise use
  `runtime: 'viewer'` or self-host.

## Time to interactive

Measured on the live demo with a warm cache (Chromium, M1-class machine):

| Embed | Model visible |
| ----- | ------------- |
| Preview with `poster` (image) | **<0.5s**; viewer on intent |
| Static GLB (`yacv` fence) | ~1s cold / ~0.3s warm |
| Live build123d + `preview` GLB | ~1s, replaced by live geometry when the sandbox finishes |
| Live build123d + `preview` + `auto-load=false` | ~1s; sandbox starts on **Run build123d** |
| Live build123d, shared worker, first example | ~12–20s boot (preview visible) |
| Live build123d, shared worker, later examples | **~0.5–1s** |
| Live build123d, per-viewer runtime | **~15s** |
| Live build123d, upstream viewer | ~21–30s (includes Monaco) |

The live cost is Pyodide boot plus installing/importing build123d, OCP.wasm and the scientific
Python stack. It is not caused by this plugin and cannot be removed from the docs side.

Practical improvements:

- Add `preview="assets/part.glb#name=part"` (name = the variable passed to `show()`). yacv renders
  the static model immediately and replaces it when the live output arrives.
- Prefer static GLBs for heavy or non-executable models.
- Keep one or two live embeds per page: each iframe boots its own Pyodide instance, although wheels
  are reused from the browser cache.
- Use `auto-load=false` for optional live examples. With a preview model, the preview is still
  shown and a **Run build123d** button starts the sandbox on demand.
- Lower `lazyMargin` if a page has many embeds; off-screen sandboxes then start later.
- The plugin adds `preconnect`/`dns-prefetch` hints for the viewer origin, jsDelivr and (for live
  embeds) the PyPI/OCP.wasm origins.

## Performance and limits

- The **first** live embed in a browser session downloads Pyodide and the OCP WASM wheels
  (tens of MB). Later embeds on the same page/origin reuse the browser HTTP cache, but each iframe
  runs its own Pyodide instance.
- Keep `lazy` enabled on long pages.
- Use a single `yacv` fence with several models instead of several fences when the models belong
  together: one viewer app, one GPU context.
- The plugin serializes iframe creation (`maxConcurrent`, default 2, closest embed first) and
  unloads far-offscreen viewers by default. Live embeds restart when scrolled back; use
  `unloadOffscreen: 'static'` to keep them alive.
- `maxConcurrent` limits iframe startup; `maxLiveConcurrent` limits loaded live sandboxes. A live
  sandbox keeps its slot until it is unloaded or `liveSlotMs` elapses, so several visible live
  examples take turns booting instead of thrashing the CPU. Set `maxLiveConcurrent: 1` to serialize
  them; if you disable `unloadOffscreen`, raise it to at least the number of live embeds that can be
  on screen together.
- The sandbox editor is heavy (Monaco). The default `editor=0` avoids loading it visibly, and the
  docsify code block already gives readers the source.
- WebAssembly, `CompressionStream` and `IntersectionObserver` are required for the full experience;
  without `CompressionStream` long code may hit URL length limits in older browsers.

## Security and privacy

Embeds are iframes served by the configured viewer origin (GitHub Pages by default). That origin
receives the model/code payload in the URL **fragment**, which is not sent to the server, but the
viewer app and its dependencies are loaded from it. The Python code runs inside the viewer's
Pyodide sandbox in the visitor's browser; it does not run on your server and is not uploaded.

Self-host the viewer if you need a fully first-party, offline-capable or CORS-free setup.

## Styling

The embed inherits the page text color. Override these custom properties on `.yacv-embed`:

```css
.yacv-embed {
  --yacv-border: rgba(128, 128, 128, 0.35);
  --yacv-border-soft: rgba(128, 128, 128, 0.22);
  --yacv-tint: rgba(128, 128, 128, 0.09);
  --yacv-tint-strong: rgba(128, 128, 128, 0.18);
  --yacv-radius: 10px;
  --yacv-font: system-ui, sans-serif;
  --yacv-mono: ui-monospace, monospace;
}
```

Styles are injected once (`#docsify-yacv-styles`) and do not depend on a docsify theme. The plugin
targets docsify 5.x and newer.

## Troubleshooting

| Symptom | Fix |
| ------- | --- |
| Viewer stays on **No model loaded** | Check the browser console inside the iframe. A Python error is also printed there and in the playground output. |
| `Failed to fetch ... .py` | Python files must be same-origin or CORS-enabled. |
| Models never appear with a static embed | Model URLs need CORS (including `HEAD`). See [hosting and CORS](models.md?id=hosting-and-cors). |
| Iframe is blank or refuses to connect | The viewer origin may send `X-Frame-Options`/CSP `frame-ancestors`. Self-host a viewer that allows framing. |
| `pg_code` error in the iframe console | Your build123d version string is invalid, or a constraint is unsatisfiable. Try `version=stable` without constraints. |
| Layout jumps when scrolling | Give embeds an explicit `height`; lazy loading reserves space from the start. |
