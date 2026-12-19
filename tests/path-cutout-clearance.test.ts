import { expect, test } from "bun:test"
import type { AnyCircuitElement, BRepShape } from "circuit-json"
import {
  CopperPourPipelineSolver,
  convertCircuitJsonToInputProblem,
} from "lib/index"

const pointInRing = (
  point: { x: number; y: number },
  vertices: Array<{ x: number; y: number }>,
): boolean => {
  let inside = false
  for (let i = 0, j = vertices.length - 1; i < vertices.length; j = i++) {
    const xi = vertices[i]!.x
    const yi = vertices[i]!.y
    const xj = vertices[j]!.x
    const yj = vertices[j]!.y
    const intersects =
      yi > point.y !== yj > point.y &&
      point.x < ((xj - xi) * (point.y - yi)) / (yj - yi) + xi
    if (intersects) inside = !inside
  }
  return inside
}

const pointInPour = (
  point: { x: number; y: number },
  shapes: BRepShape[],
): boolean =>
  shapes.some(
    (shape) =>
      pointInRing(point, shape.outer_ring.vertices) &&
      !shape.inner_rings.some((hole) => pointInRing(point, hole.vertices)),
  )

const baseBoard = (): AnyCircuitElement[] => [
  {
    type: "pcb_board",
    pcb_board_id: "board_1",
    center: { x: 0, y: 0 },
    width: 20,
    height: 16,
    thickness: 1.6,
    num_layers: 2,
    material: "fr4",
  },
  {
    type: "source_net",
    source_net_id: "net_gnd",
    name: "GND",
    member_source_group_ids: [],
    subcircuit_connectivity_map_key: "net_gnd_key",
  },
]

test("continuous path pcb_cutout clears copper pour using cutout_margin (not trace_margin)", () => {
  const circuitJson: AnyCircuitElement[] = [
    ...baseBoard(),
    {
      type: "pcb_cutout",
      pcb_cutout_id: "cutout_slot_1",
      shape: "path",
      route: [
        { x: -4, y: 0 },
        { x: 4, y: 0 },
      ],
      slot_width: 1.0,
    },
  ]

  const inputProblem = convertCircuitJsonToInputProblem(circuitJson, {
    layer: "top",
    source_net_name: "GND",
    pad_margin: 0.1,
    trace_margin: 0.05,
    cutout_margin: 0.4,
  })
  const { brep_shapes: shapes } = new CopperPourPipelineSolver(
    inputProblem,
  ).getOutput()

  // Half-width = slot_width/2 (0.5) + cutout_margin (0.4) = 0.9mm.
  // Centerline and points inside the cutout_margin clearance band must be clear.
  expect(pointInPour({ x: 0, y: 0 }, shapes)).toBe(false)
  expect(pointInPour({ x: 0, y: 0.75 }, shapes)).toBe(false)
  expect(pointInPour({ x: 0, y: -0.75 }, shapes)).toBe(false)
  expect(pointInPour({ x: 4.75, y: 0 }, shapes)).toBe(false)

  // Just outside 0.9mm clearance band must still have copper.
  expect(pointInPour({ x: 0, y: 1.1 }, shapes)).toBe(true)
  expect(pointInPour({ x: 0, y: -1.1 }, shapes)).toBe(true)
})

test("multi-segment L-shaped path pcb_cutout clears both arms on top and bottom layers", () => {
  const circuitJson: AnyCircuitElement[] = [
    ...baseBoard(),
    {
      type: "pcb_cutout",
      pcb_cutout_id: "cutout_l_slot",
      shape: "path",
      route: [
        { x: -5, y: -2 },
        { x: 0, y: -2 },
        { x: 0, y: 4 },
      ],
      slot_width: 1.0,
    },
  ]

  for (const layer of ["top", "bottom"] as const) {
    const inputProblem = convertCircuitJsonToInputProblem(circuitJson, {
      layer,
      source_net_name: "GND",
      pad_margin: 0.2,
      trace_margin: 0.2,
      cutout_margin: 0.25,
    })
    const { brep_shapes: shapes } = new CopperPourPipelineSolver(
      inputProblem,
    ).getOutput()

    // Along horizontal arm, elbow, and vertical arm must be cleared
    expect(pointInPour({ x: -3, y: -2 }, shapes)).toBe(false)
    expect(pointInPour({ x: 0, y: -2 }, shapes)).toBe(false)
    expect(pointInPour({ x: 0, y: 2 }, shapes)).toBe(false)
    // Far from the L-slot must retain copper
    expect(pointInPour({ x: 6, y: 5 }, shapes)).toBe(true)
    expect(pointInPour({ x: -6, y: 5 }, shapes)).toBe(true)
  }
})

test("dashed path pcb_cutout clears each slot dash while preserving wide gaps", () => {
  const circuitJson: AnyCircuitElement[] = [
    ...baseBoard(),
    {
      type: "pcb_cutout",
      pcb_cutout_id: "cutout_dashed",
      shape: "path",
      route: [
        { x: -6, y: 0 },
        { x: 6, y: 0 },
      ],
      slot_width: 0.6,
      slot_length: 3.0,
      space_between_slots: 4.0,
    },
  ]

  const inputProblem = convertCircuitJsonToInputProblem(circuitJson, {
    layer: "top",
    source_net_name: "GND",
    pad_margin: 0.2,
    trace_margin: 0.2,
    cutout_margin: 0.2,
  })
  const { brep_shapes: shapes } = new CopperPourPipelineSolver(
    inputProblem,
  ).getOutput()

  // Dash 1 spans x in [-6, -3], gap spans (-3, 1) [4mm wide, clear of 0.5mm radius caps at -3 and 1],
  // dash 2 spans [1, 4].
  expect(pointInPour({ x: -4.5, y: 0 }, shapes)).toBe(false)
  expect(pointInPour({ x: 2.5, y: 0 }, shapes)).toBe(false)
  // Center of the 4mm gap (x = -1) is 2mm away from both dash endpoints (> 0.3 + 0.2 = 0.5mm)
  expect(pointInPour({ x: -1, y: 0 }, shapes)).toBe(true)
})
