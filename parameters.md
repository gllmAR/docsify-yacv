# Interactive parameters

A live snippet can expose numeric controls with a JSON-compatible
`PARAMETERS` list. The plugin parses it, renders a hideable **Parameters**
panel, and reruns the same worker with `_B3D_LIVE_PARAMS` injected. The viewer
iframe stays alive in worker mode, so the camera and scene context remain while
the model changes.

```build123d height=440 title="Parametric plate"
PARAMETERS = [
  {"name": "width", "label": "Width", "type": "int",
   "min": 20, "max": 80, "step": 2, "default": 44},
  {"name": "height", "label": "Height", "type": "int",
   "min": 10, "max": 50, "step": 1, "default": 26},
  {"name": "hole", "label": "Hole diameter", "type": "float",
   "min": 3, "max": 16, "step": 0.5, "default": 7, "unit": "mm"}
]

from build123d import *

values = globals().get("_B3D_LIVE_PARAMS", {})
width = float(values.get("width", 44))
height = float(values.get("height", 26))
hole = float(values.get("hole", 7))

with BuildPart() as plate:
    Box(width, height, 5)
    with Locations((0, 0, 2.5)):
        Cylinder(hole / 2, 8, mode=Mode.SUBTRACT)

show(plate)
```

Use **Params −** in the toolbar or **Hide** in the panel to release the space.
The panel is intentionally a planning control, not a full CAD parameter table.

The same convention is used by b3d-live, so a component preview and a docsify
embed share the parameter interface.

## L-bracket with linked dimensions

This example uses the object form and five independent controls. Length,
height, width, thickness and hole diameter all rebuild the same bracket.

```build123d height=440 title="Parametric L-bracket"
PARAMETERS = {
  "schema": "b3d-params/1",
  "id": "docsify-l-bracket",
  "parameters": [
    {"id": "length", "label": "Base length", "type": "integer",
     "minimum": 50, "maximum": 180, "step": 5, "default": 100, "unit": "mm"},
    {"id": "height", "label": "Upright height", "type": "number",
     "minimum": 20, "maximum": 100, "step": 1, "default": 55, "unit": "mm"},
    {"id": "width", "label": "Width", "type": "number",
     "minimum": 20, "maximum": 80, "step": 1, "default": 40, "unit": "mm"},
    {"id": "thickness", "label": "Thickness", "type": "number",
     "minimum": 3, "maximum": 12, "step": 0.5, "default": 6, "unit": "mm"},
    {"id": "hole", "label": "Hole diameter", "type": "number",
     "minimum": 3, "maximum": 16, "step": 0.5, "default": 6, "unit": "mm"}
  ]
}

from build123d import *

values = globals().get("B3D_PARAMS", {})
length = float(values.get("length", 100))
height = float(values.get("height", 55))
width = float(values.get("width", 40))
thickness = float(values.get("thickness", 6))
hole = float(values.get("hole", 6))

with BuildPart() as bracket:
    Box(length, width, thickness, align=(Align.MIN, Align.CENTER, Align.MIN))
    Box(thickness, width, height + thickness,
        align=(Align.MIN, Align.CENTER, Align.MIN))
    with Locations((length / 2, 0, thickness / 2)):
        Cylinder(hole / 2, thickness + 2, mode=Mode.SUBTRACT)
    with Locations((thickness / 2, 0, thickness + height / 2)):
        Cylinder(hole / 2, thickness + 2, mode=Mode.SUBTRACT)

show(bracket)
```

## Mirror run

The same idea drives a strip of DIBOND mirror tiles. Change `tiles` and the
run length changes; `depth` and `gap` remain independent parameters.

```build123d height=400 title="Parametric mirror run"
# /// b3d-params
# {
#   "schema": "b3d-params/1",
#   "parameters": [
#     {"id": "tiles", "type": "integer", "minimum": 4, "maximum": 20,
#      "step": 1, "default": 11},
#     {"id": "depth", "label": "Mirror depth", "type": "number",
#      "minimum": 0.4, "maximum": 1.6, "step": 0.1, "default": 1.2192,
#      "unit": "m"},
#     {"id": "gap", "label": "Tile gap", "type": "number",
#      "minimum": 0, "maximum": 0.02, "step": 0.001, "default": 0.0015,
#      "unit": "m"}
#   ]
# }
# ///

from build123d import *

values = globals().get("B3D_PARAMS", {})
tiles = int(values.get("tiles", 11))
depth = float(values.get("depth", 1.2192))
gap = float(values.get("gap", 0.0015))
tile_width = 2 * 0.3048
height = 0.0035

parts = []
for index in range(tiles):
    x = index * (tile_width + gap)
    parts.append(Pos(x, 0, 0) * Box(tile_width, depth, height,
                                    align=(Align.MIN, Align.CENTER, Align.MIN)))

show(Compound(children=parts))
```

## Projector/lens select

An enum parameter becomes a real PUI `<select>` instead of a slider.

```build123d height=380 title="Projector lens / throw"
PARAMETERS = {
  "schema": "b3d-params/1",
  "parameters": [
    {"id": "lens", "label": "Projector lens", "type": "enum",
     "choices": ["0.65:1 wide", "1.09:1 standard", "1.77:1 long"],
     "default": "0.65:1 wide"},
    {"id": "width", "label": "Image width", "type": "number",
     "minimum": 2.0, "maximum": 8.0, "step": 0.1,
     "default": 6.706, "unit": "m"}
  ]
}

from build123d import *

values = globals().get("B3D_PARAMS", {})
lens = str(values.get("lens", "0.65:1 wide"))
width = float(values.get("width", 6.706))
height = width * 9 / 16
throw = float(lens.split(":")[0]) * width

screen = Box(width, 0.02, height)
screen.color = (0.30, 0.55, 0.95, 1.0)
projector = Pos(throw, 0, 2.0) * Box(0.35, 0.40, 0.13)
projector.color = (0.10, 0.10, 0.11, 1.0)

show(Compound(children=[screen, projector]))
```

The select updates `B3D_PARAMS["lens"]` and reruns the model; the viewer camera
is preserved in worker mode.
