# Pharmakon Vox components

The [Pharmakon Vox assembly](https://codeberg.org/gllm/b3d-live-openvsx/src/branch/main/examples/av/pharmakon-vox)
is split into reusable component factories. These are the exported GLBs for
each component, so the same components can be inspected here without booting a
Python sandbox.

## Projection

```yacv height=440 title="Projection + PT-VMZ60U envelope" poster="assets/previews/assembly.png"
assets/components/projection.glb
```

## 2.0 audio

Two Genelec 8020D monitors outside the image, with the basic front-wall
bracket and wall-gap envelope.

```yacv height=440 title="2.0 audio + wall brackets"
assets/components/audio.glb
```

## Mirror floor

Eleven 2 × 4 ft DIBOND mirror tiles, 3.5 mm thick.

```yacv height=440 title="11-tile DIBOND mirror floor"
assets/components/mirror.glb
```

## Interactive lectern

Accessible frame, 16 × 13 in book at 15°, slim inspection-camera gooseneck
through a 10 mm screen-side hole.

```yacv height=440 title="Accessible lectern + book easel"
assets/components/lectern.glb
```

## ISO fastener kit

The shared metric fastener requests used by the assembly.

```yacv height=440 title="ISO fastener kit"
assets/components/fasteners.glb
```

The source factories and `study.json` BOM live in the b3d-live repository.

## Projector rigging

```yacv height=400 title="Peerless projector mount + pipe + cheeseborough"
assets/components/rigging.glb
```

Peerless universal mount envelope, 1-1/2 in NPS threaded pipe and cheeseborough.
Coordination geometry only; not a certified rigging design.
