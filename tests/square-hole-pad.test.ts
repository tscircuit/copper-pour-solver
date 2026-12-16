import { expect, test } from "bun:test"
import { convertCircuitJsonToInputProblem } from "lib/circuit-json/convert-circuit-json-to-input-problem"
import type { AnyCircuitElement } from "circuit-json"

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
    subcircuit_connectivity_map_key: "net_gnd",
  },
  {
    type: "pcb_hole",
    pcb_hole_id: "pcb_hole_0",
    hole_shape: "square",
    hole_diameter: 3,
    x: 2,
    y: 1,
  },
] as unknown as AnyCircuitElement[]

test("a square non-plated hole becomes a pad the pour keeps clear of", () => {
  const inputProblem = convertCircuitJsonToInputProblem(circuitJson, {
    layer: "top",
    source_net_id: "source_net_0",
    pad_margin: 0.2,
    trace_margin: 0.2,
  })

  const pad = inputProblem.pads.find(
    (p: any) => p.padId === "pcb_hole_0",
  ) as any
  expect(pad).toBeDefined()
  expect(pad.shape).toBe("rect")
  expect(pad.bounds).toEqual({ minX: 0.5, minY: -0.5, maxX: 3.5, maxY: 2.5 })
})
