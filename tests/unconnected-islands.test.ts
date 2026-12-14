import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import { CopperPourPipelineSolver, convertCircuitJsonToInputProblem } from "lib"
import type { InputPad, InputPourRegion, InputProblem } from "lib/types"

const region: InputPourRegion = {
  shape: "rect",
  layer: "top",
  connectivityKey: "GND",
  bounds: { minX: -3, minY: -2, maxX: 3, maxY: 2 },
  padMargin: 0.2,
  traceMargin: 0.2,
}

const anchor = {
  shape: "circle" as const,
  padId: "ground-via",
  layer: "top",
  connectivityKey: "GND",
  x: -1.5,
  y: 0,
  radius: 0.1,
}

const divider: InputPad = {
  shape: "trace",
  padId: "signal-trace",
  layer: "top",
  connectivityKey: "SIGNAL",
  width: 0.2,
  segments: [
    { x: 0, y: -3 },
    { x: 0, y: 3 },
  ],
}

const solve = (pads: InputPad[], options: Partial<InputPourRegion> = {}) =>
  new CopperPourPipelineSolver({
    regionsForPour: [{ ...region, ...options }],
    pads: [divider, ...pads],
  }).getOutput().brep_shapes

test("a large unconnected island is removed in solid and crosshatched pours", () => {
  for (const crosshatch of [false, true]) {
    const shapes = solve([anchor], { crosshatch })
    expect(shapes).toHaveLength(1)
    expect(shapes[0]!.outer_ring.vertices.every((p) => p.x < 0)).toBe(true)
  }
})

test("separate anchored islands are both retained", () => {
  expect(
    solve([anchor, { ...anchor, padId: "second-via", x: 1.5 }]),
  ).toHaveLength(2)
})

test("anchors must physically contact copper on the same net and layer", () => {
  expect(solve([])).toHaveLength(0)
  expect(solve([{ ...anchor, layer: "bottom" }])).toHaveLength(0)
  expect(solve([{ ...anchor, connectivityKey: "VCC" }])).toHaveLength(0)
  expect(solve([{ ...anchor, x: -4 }])).toHaveLength(0)
  // An anchor enclosed entirely by a foreign-net clearance is in a hole,
  // even though it lies inside the pour's outer contour.
  expect(
    solve([
      anchor,
      { ...anchor, padId: "obstacle", radius: 0.5, connectivityKey: "VCC" },
    ]),
  ).toHaveLength(0)
  // A shared edge conducts; a single touching corner does not form an island.
  expect(
    solve([
      {
        ...anchor,
        shape: "rect",
        bounds: { minX: -4, minY: -0.1, maxX: -3, maxY: 0.1 },
      },
    ]),
  ).toHaveLength(1)
  expect(
    solve([
      {
        ...anchor,
        shape: "rect",
        bounds: { minX: -4, minY: -3, maxX: -3, maxY: -2 },
      },
    ]),
  ).toHaveLength(0)
})

test("the opt-out retains islands even when no physical anchors exist", () => {
  expect(solve([], { removeUnconnectedIslands: false })).toHaveLength(2)
})

const padShapes: InputPad[] = [
  anchor,
  {
    ...anchor,
    shape: "rect",
    bounds: { minX: -1.6, minY: -0.1, maxX: -1.4, maxY: 0.1 },
  },
  {
    ...anchor,
    shape: "rotated_rect",
    width: 0.3,
    height: 0.1,
    ccwRotation: 45,
  },
  { ...anchor, shape: "oval", width: 0.3, height: 0.1, ccwRotation: 45 },
  {
    ...anchor,
    shape: "pill",
    width: 0.3,
    height: 0.1,
    radius: 0.05,
    ccwRotation: 45,
  },
  {
    ...anchor,
    shape: "polygon",
    points: [
      { x: -1.6, y: -0.1 },
      { x: -1.4, y: -0.1 },
      { x: -1.5, y: 0.1 },
    ],
  },
  {
    ...anchor,
    shape: "trace",
    width: 0.1,
    segments: [
      { x: -1.6, y: 0 },
      { x: -1.4, y: 0 },
    ],
  },
  {
    ...anchor,
    shape: "tapered_trace",
    start: { x: -1.6, y: 0 },
    end: { x: -1.4, y: 0 },
    start_width: 0.1,
    end_width: 0.2,
    width_interpolation_mode: "linear",
  },
]

for (const pad of padShapes) {
  test(`same-net ${pad.shape} copper anchors an island`, () => {
    const shapes = solve([pad])
    expect(shapes).toHaveLength(1)
    expect(shapes[0]!.outer_ring.vertices.every((p) => p.x < 0)).toBe(true)
  })
}

test("thermal reliefs keep the connected pad and spokes", () => {
  const shapes = solve([{ ...anchor, isPlatedHole: true }], {
    use_thermal_reliefs: true,
    thermal_relief_spoke_width: 0.1,
  })
  expect(shapes).toHaveLength(1)
  expect(shapes[0]!.inner_rings).toHaveLength(4)
  expect(shapes[0]!.outer_ring.vertices.every((p) => p.x < 0)).toBe(true)
})

test("touching and overlapping same-net regions conduct across a chain in either input order", () => {
  for (const overlap of [0, 0.1]) {
    const regionsForPour = [-3, -1, 1].map((x) => ({
      ...region,
      bounds: { minX: x, minY: -2, maxX: x + 2 + overlap, maxY: 2 },
    }))
    for (const regions of [regionsForPour, [...regionsForPour].reverse()]) {
      const output = new CopperPourPipelineSolver({
        regionsForPour: regions,
        pads: [anchor],
      }).getOutput()
      expect(
        output.brep_shapes_by_region.map((shapes) => shapes.length),
      ).toEqual([1, 1, 1])
      expect(output.brep_shapes).toHaveLength(3)
      for (const [i, shapes] of output.brep_shapes_by_region.entries()) {
        expect(
          Math.min(...shapes[0]!.outer_ring.vertices.map((p) => p.x)),
        ).toBeCloseTo(regions[i]!.bounds.minX)
      }
    }
    expect(
      new CopperPourPipelineSolver({ regionsForPour, pads: [] }).getOutput()
        .brep_shapes,
    ).toHaveLength(0)
  }
})

test("a same-net trace can connect both islands through copper outside a custom pour region", () => {
  const outline = [
    { x: -3, y: -2 },
    { x: -1, y: -2 },
    { x: -1, y: 1 },
    { x: 1, y: 1 },
    { x: 1, y: -2 },
    { x: 3, y: -2 },
    { x: 3, y: 2 },
    { x: -3, y: 2 },
  ]
  const shapes = solve(
    [
      {
        shape: "trace",
        padId: "bridge",
        layer: "top",
        connectivityKey: "GND",
        width: 0.1,
        segments: [
          { x: -1.5, y: 0 },
          { x: 1.5, y: 0 },
        ],
      },
    ],
    { outline },
  )
  expect(shapes).toHaveLength(2)
})

test("an opted-out neighboring region conducts but cannot anchor a floating group", () => {
  const regionsForPour = [
    {
      ...region,
      bounds: { minX: -3, minY: -2, maxX: 0, maxY: 2 },
      removeUnconnectedIslands: false,
    },
    { ...region, bounds: { minX: 0, minY: -2, maxX: 3, maxY: 2 } },
  ]
  const input: InputProblem = { regionsForPour, pads: [anchor] }
  expect(
    new CopperPourPipelineSolver(input)
      .getOutput()
      .brep_shapes_by_region.map((shapes) => shapes.length),
  ).toEqual([1, 1])
  input.pads = []
  expect(
    new CopperPourPipelineSolver(input)
      .getOutput()
      .brep_shapes_by_region.map((shapes) => shapes.length),
  ).toEqual([1, 0])
})

test("Circuit JSON conversion defaults to removal and forwards a per-region opt-out", () => {
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 6,
      height: 4,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "source_net",
      source_net_id: "gnd",
      name: "GND",
      member_source_group_ids: [],
      subcircuit_connectivity_map_key: "GND",
    },
  ]
  const options = {
    layer: "top" as const,
    source_net_name: "GND",
    pad_margin: 0.2,
    trace_margin: 0.2,
  }
  const input = convertCircuitJsonToInputProblem(circuitJson, [
    options,
    { ...options, removeUnconnectedIslands: false },
  ])
  expect(
    new CopperPourPipelineSolver(input)
      .getOutput()
      .brep_shapes_by_region.map((shapes) => shapes.length),
  ).toEqual([0, 1])
})
