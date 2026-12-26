import { expect, test } from "bun:test"
import type { AnyCircuitElement } from "circuit-json"
import {
  CopperPourPipelineSolver,
  convertCircuitJsonToInputProblem,
} from "lib/index"
import { runSolverAndRenderToSvg } from "./utils/run-solver-and-render-to-svg"

test("non-plated square holes receive copper-pour clearance", async () => {
  const clearance = 0.3
  const holeX = 3
  const holeY = -1
  const holeSize = 2

  const circuitJson = [
    {
      type: "pcb_board",
      pcb_board_id: "pcb_board_0",
      center: { x: 0, y: 0 },
      width: 16,
      height: 10,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "source_net",
      source_net_id: "source_net_0",
      name: "GND",
      member_source_group_ids: [],
      is_ground: true,
      subcircuit_connectivity_map_key: "unnamedsubcircuit1_connectivity_net0",
    },
    {
      type: "pcb_hole",
      pcb_hole_id: "pcb_hole_0",
      hole_shape: "square",
      hole_diameter: holeSize,
      x: holeX,
      y: holeY,
    },
  ] as AnyCircuitElement[]

  for (const layer of ["top", "bottom"] as const) {
    const input = convertCircuitJsonToInputProblem(circuitJson, {
      layer,
      source_net_name: "GND",
      pad_margin: clearance,
      trace_margin: clearance,
      cutout_margin: clearance,
    })
    expect(input.pads).toEqual([
      {
        shape: "rect",
        padId: "pcb_hole_0",
        layer,
        connectivityKey: "hole:pcb_hole_0",
        bounds: {
          minX: holeX - holeSize / 2,
          minY: holeY - holeSize / 2,
          maxX: holeX + holeSize / 2,
          maxY: holeY + holeSize / 2,
        },
      },
    ])

    const output = new CopperPourPipelineSolver(input).getOutput()
    expect(output.brep_shapes).toHaveLength(1)
    const clearanceRings = output.brep_shapes[0]!.inner_rings
    expect(clearanceRings).toHaveLength(1)
    const xs = clearanceRings[0]!.vertices.map((point) => point.x)
    const ys = clearanceRings[0]!.vertices.map((point) => point.y)
    expect(Math.min(...xs)).toBeCloseTo(holeX - holeSize / 2 - clearance)
    expect(Math.max(...xs)).toBeCloseTo(holeX + holeSize / 2 + clearance)
    expect(Math.min(...ys)).toBeCloseTo(holeY - holeSize / 2 - clearance)
    expect(Math.max(...ys)).toBeCloseTo(holeY + holeSize / 2 + clearance)
  }

  expect(
    runSolverAndRenderToSvg(circuitJson, {
      layer: "top",
      net_name: "GND",
      pad_margin: clearance,
      trace_margin: clearance,
      cutout_margin: clearance,
    }),
  ).toMatchSvgSnapshot(import.meta.path)
})
