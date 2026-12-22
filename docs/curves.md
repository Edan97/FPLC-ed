# The chromatogram sent to BDB

Share to BDB and Save to account send, inside the `reading`, a member `curves`: a few channels as
vectors on one shared, regular volume axis, so that BDB can draw the run without keeping the export.
It is derived from the export alone (`js/bdb/curves.js`), so the same export gives byte-identical
`curves` every time, whatever the person has set. It is never built for the tour's example run.
Nothing the page computes or draws uses it: areas, baselines and figures come from the full-resolution
curves.

```json
"curves": {
  "axis": {"unit": "ml", "start": 0.0, "step": 0.0125, "count": 4000},
  "column_volume_ml": 1.0,
  "channels": [
    {"kind": "uv", "nm": 280, "unit": "mAU", "values": [2.01, 2.03, null]},
    {"kind": "uv", "nm": 254, "unit": "mAU", "values": []},
    {"kind": "conductivity", "unit": "mS/cm", "values": []},
    {"kind": "conc_b", "unit": "%", "values": []},
    {"kind": "ph", "unit": "pH", "values": []},
    {"kind": "delta_column_pressure", "unit": "MPa", "values": []}
  ]
}
```

(The `values` are shortened here; each holds exactly `count` entries.)

- The volume at index i is `start + i x step`. `count` is 4,000 (`CURVE_POINTS`), or the number of points
  of the run's finest channel when that is fewer (never under 2). `start` is the smallest volume any sent
  channel records and the axis ends at the largest, so `step = (end - start) / (count - 1)`.
- Each channel is put on the axis by linear interpolation between its own neighbouring recorded points,
  in volume. A grid point outside the channel's recorded range is `null`; nothing is carried forward.
  UNICORN records channels at different rates, so no raw index is shared. Every curve of an export has
  volume recorded against it, so no time-to-volume mapping is needed.
- Values are rounded to 6 significant figures.
- Kinds, by the UNICORN curve name: `uv` from `UV n_<nm>` (one channel per wavelength; the lowest
  channel number if two record the same wavelength), `conductivity` from `Cond`, `conc_b` from `Conc B`,
  `ph` from `pH`, `delta_column_pressure` from `DeltaC pressure`. Order: uv by ascending wavelength,
  then conductivity, conc_b, ph, delta_column_pressure. Pre-column, post-column, system and sample
  pressure, flow, temperature and the rest are not sent. A run without a pH probe or a delta-column
  pressure has no such channel.
- Units are converted to those shown: UV from AU, conductivity from uS/cm or S/m, pressure from bar,
  kPa, Pa or psi. A channel whose unit is not recognised is left out, and the page says so beside the
  result of the share.
- `column_volume_ml` is the column volume the export states (from its column information), else null.
- A reading whose export has none of these channels has no `curves` member.

If BDB refuses a share and its answer names `curves` (a BDB older than this), the page says that; it
does not retry without them. A full reading (six channels, 4,000 points) is about 200 kB of JSON.
