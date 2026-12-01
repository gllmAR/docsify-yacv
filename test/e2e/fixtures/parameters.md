# Parameters

```build123d height=260 title="Parameter test"
PARAMETERS = [
  {"name":"width","label":"Width","type":"int","min":20,"max":80,"step":2,"default":44},
  {"name":"hole","label":"Hole","type":"float","min":3,"max":16,"step":0.5,"default":7,"unit":"mm"}
]

from build123d import *
values = globals().get("_B3D_LIVE_PARAMS", {})
width = float(values.get("width", 44))
hole = float(values.get("hole", 7))
show(Box(width, 20, 4) - Cylinder(hole / 2, 8, mode=Mode.SUBTRACT))
```
