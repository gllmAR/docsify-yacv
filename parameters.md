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
