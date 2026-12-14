import { expect, test } from "bun:test"
import type { AnyCircuitElement, BRepShape } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { CopperPourPipelineSolver } from "lib"
import type { InputProblem } from "lib/types"

// Two signal-via clearances meet above a U-shaped signal trace, trapping
// a pocket of GND copper. The only GND via is outside that pocket.
const problem: InputProblem = {
  regionsForPour: [
    {
      shape: "rect",
      layer: "top",
      bounds: { minX: -2, minY: -1.5, maxX: 2, maxY: 1.5 },
      connectivityKey: "GND",
      padMargin: 0.16,
      traceMargin: 0.16,
      board_edge_margin: 0.1,
    },
  ],
  pads: [
    ...[-0.35, 0.35].map((x, i) => ({
      shape: "circle" as const,
      padId: `signal-via-${i}`,
      layer: "top",
      connectivityKey: "SIGNAL",
      x,
      y: 0.15,
      radius: 0.2,
    })),
    {
      shape: "trace",
      padId: "signal-trace",
      layer: "top",
      connectivityKey: "SIGNAL",
      width: 0.12,
      segments: [
        { x: -0.35, y: 0.15 },
        { x: -0.35, y: -0.6 },
        { x: 0.35, y: -0.6 },
        { x: 0.35, y: 0.15 },
      ],
    },
    {
      shape: "circle",
      padId: "ground-via",
      layer: "top",
      connectivityKey: "GND",
      x: -1.3,
      y: 0,
      radius: 0.2,
    },
  ],
}

const solve = () =>
  new CopperPourPipelineSolver(problem).getOutput().brep_shapes

const render = (shapes: BRepShape[]) => {
  const copper: AnyCircuitElement[] = problem.pads.flatMap(
    (pad): AnyCircuitElement[] => {
      if (pad.shape === "circle")
        return [
          {
            type: "pcb_via",
            pcb_via_id: pad.padId,
            x: pad.x,
            y: pad.y,
            outer_diameter: pad.radius * 2,
            hole_diameter: 0.15,
            layers: ["top", "bottom"],
          },
        ]
      if (pad.shape === "trace")
        return [
          {
            type: "pcb_trace",
            pcb_trace_id: pad.padId,
            route: pad.segments.map((point) => ({
              route_type: "wire",
              ...point,
              width: pad.width,
              layer: "top",
            })),
          },
        ]
      return []
    },
  )
  return convertCircuitJsonToPcbSvg([
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center: { x: 0, y: 0 },
      width: 4,
      height: 3,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    ...copper,
    ...shapes.map((brep_shape, i) => ({
      type: "pcb_copper_pour" as const,
      pcb_copper_pour_id: `pour-${i}`,
      shape: "brep" as const,
      layer: "top" as const,
      covered_with_solder_mask: true,
      brep_shape,
    })),
    {
      type: "pcb_note_text",
      pcb_note_text_id: "status",
      text: `${shapes.length - 1} floating island(s); expected 0`,
      font_size: 0.16,
      font: "tscircuit2024",
      layer: "top",
      anchor_position: { x: 0, y: 1.15 },
      anchor_alignment: "center",
    },
    {
      type: "pcb_note_text",
      pcb_note_text_id: "ground-label",
      text: "GND",
      font_size: 0.14,
      font: "tscircuit2024",
      layer: "top",
      anchor_position: { x: -1.3, y: -0.45 },
      anchor_alignment: "center",
    },
  ])
}

test("visualize the pocket enclosed by signal vias and a trace", async () => {
  await expect(render(solve())).toMatchSvgSnapshot(import.meta.path)
})

test("remove floating copper while retaining the GND-connected island", () => {
  const shapes = solve()
  expect(shapes).toHaveLength(1)
  expect(shapes[0]!.outer_ring.vertices.some((p) => p.x < -1.3)).toBe(true)
})

test("the small pocket is retained when it contains a same-net via", () => {
  const input = structuredClone(problem)
  input.pads.push({
    shape: "circle",
    padId: "pocket-ground-via",
    layer: "top",
    connectivityKey: "GND",
    x: 0,
    y: -0.3,
    radius: 0.03,
  })
  expect(
    new CopperPourPipelineSolver(input).getOutput().brep_shapes,
  ).toHaveLength(2)
})
