# b3d-params/1 — CAD Parameter Interface

`b3d-params/1` is a small, host-neutral manifest for exposing a CAD model's
parameters to a preview host. It is intentionally closer to a typed interface
description than to a shader UI blob.

## Goals

- one manifest for b3d-live, docsify-yacv, CLIs and future catalogues;
- typed defaults, ranges, units and UI controls;
- the host owns values; the model owns geometry;
- metadata is never executed as Python;
- values are injected as `B3D_PARAMS`;
- the same manifest can be validated, exported and cached.

## Inline form

The canonical single-file form is a comment block:

```python
# /// b3d-params
# {
#   "schema": "b3d-params/1",
#   "id": "pharmakon-vox",
#   "revision": 1,
#   "parameters": [
#     {
#       "id": "tiles",
#       "label": "2 ft divisions",
#       "type": "integer",
#       "minimum": 4,
#       "maximum": 20,
#       "step": 1,
#       "default": 11,
#       "unit": "count",
#       "control": "slider"
#     }
#   ]
# }
# ///
```

The existing Python list form remains supported as legacy shorthand:

```python
PARAMETERS = [
  {"name": "tiles", "type": "int", "min": 4, "max": 20, "step": 1,
   "default": 11}
]
```

## Object form

A Python object is also accepted when the model needs to keep the manifest
in normal module scope:

```python
PARAMETERS = {
  "schema": "b3d-params/1",
  "parameters": [...]
}
```

## Binding

The host injects values before the module runs:

```python
values = globals().get("B3D_PARAMS", {})
tiles = int(values.get("tiles", 11))
```

`_B3D_LIVE_PARAMS` is a compatibility alias to `B3D_PARAMS`.

## Parameter fields

| Field | Required | Description |
|---|---|---|
| `id` / `name` | yes | stable identifier, `[A-Za-z_][A-Za-z0-9_]*` |
| `type` | no | `integer`, `number`, `boolean`, `string`, `enum` |
| `label` | no | display label |
| `default` | yes | default value |
| `minimum` / `min` | no | numeric lower bound |
| `maximum` / `max` | no | numeric upper bound |
| `step` | no | slider/input step |
| `unit` | no | SI display unit (`m`, `mm`, `deg`, `count`, …) |
| `control` | no | `slider`, `number`, `select`, `toggle`, `text`, `length`, `angle` |
| `choices` | no | enum options |
| `group` | no | PUI section/group id |
| `order` | no | display order |
| `help` | no | short help text |

## Manifest fields

| Field | Required | Description |
|---|---|---|
| `schema` | yes | `"b3d-params/1"` |
| `id` | no | interface id |
| `revision` | no | interface revision; increment on breaking change |
| `parameters` | yes | parameter array |
| `groups` | no | group metadata |
| `presets` | no | named value maps |

## Host rules

1. Parse metadata without executing Python.
2. Validate the manifest; invalid entries are reported, not silently applied.
3. Normalize values to their type and bounds.
4. Inject `B3D_PARAMS`; keep `_B3D_LIVE_PARAMS` for compatibility.
5. Keep the viewer iframe/camera alive when rerunning in worker mode.
6. Unknown fields are ignored; unknown controls fall back to `number`/`text`.
7. Host UI is Pupitre UI: `pui-section`, `pui-field`, `pui-caption`,
   `pui-control-row`, `pui-unit`, `pui-actions`, `pui-button`.

## Shared implementation

The intended package is:

```text
@gllm/b3d-params
  parseManifest
  validateManifest
  normalizeValues
  withParameters
  standalonePartPy
  interfaceHash
```

Both hosts use that core and render the same PUI controls. The host adapters
remain separate: VS Code webview vs docsify embed.

## Compatibility

- v0 list: supported.
- v1 object: supported.
- v1 inline comment block: supported.
- Renaming an `id` is a breaking interface change.
- Additive fields are backwards-compatible.

See [`b3d-params-1.schema.json`](b3d-params-1.schema.json).
