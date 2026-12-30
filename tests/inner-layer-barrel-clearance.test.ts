import { expect, test } from "bun:test"
import { checkCopperPourShorts } from "@tscircuit/checks"
import type {
  AnyCircuitElement,
  LayerRef,
  PcbBoard,
  PcbCopperPourBRep,
  PcbPlatedHole,
  PcbVia,
  SourceNet,
} from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import {
  CopperPourPipelineSolver,
  convertCircuitJsonToInputProblem,
} from "lib/index"

const board: PcbBoard = {
  type: "pcb_board",
  pcb_board_id: "board",
  width: 12,
  height: 8,
  center: { x: 0, y: 0 },
  thickness: 1.6,
  material: "fr4",
  num_layers: 4,
}
const ground: SourceNet = {
  type: "source_net",
  source_net_id: "gnd",
  name: "GND",
  member_source_group_ids: [],
  subcircuit_connectivity_map_key: "gnd",
}
const via: PcbVia = {
  type: "pcb_via",
  pcb_via_id: "via",
  x: -2,
  y: 0,
  layers: ["top", "bottom"],
  outer_diameter: 1,
  hole_diameter: 0.4,
}
const hole: PcbPlatedHole = {
  type: "pcb_plated_hole",
  pcb_plated_hole_id: "hole",
  shape: "circle",
  x: 2,
  y: 0,
  layers: ["top", "bottom"],
  outer_diameter: 1.4,
  hole_diameter: 0.6,
}

function solve(layer: LayerRef, elements: AnyCircuitElement[]) {
  const input = convertCircuitJsonToInputProblem(elements, {
    layer,
    source_net_id: ground.source_net_id,
    pad_margin: 0.25,
    trace_margin: 0.15,
  })
  const shapes = new CopperPourPipelineSolver(input).getOutput().brep_shapes
  expect(shapes).toHaveLength(1)
  const pour: PcbCopperPourBRep = {
    type: "pcb_copper_pour",
    pcb_copper_pour_id: "pour",
    layer,
    shape: "brep",
    source_net_id: ground.source_net_id,
    brep_shape: shapes[0]!,
    covered_with_solder_mask: true,
  }
  return pour
}

test("through barrels clear both inner planes even when only their endpoints are listed", async () => {
  const elements = [board, ground, via, hole]
  const layers: LayerRef[] = ["top", "inner1", "inner2", "bottom"]
  for (const layer of ["inner1", "inner2"] as const) {
    const pour = solve(layer, elements)
    expect(checkCopperPourShorts([...elements, pour])).toEqual([])
    expect(pour.brep_shape.inner_rings).toHaveLength(2)
    expect(pour).toEqual(
      solve(layer, [board, ground, { ...via, layers }, { ...hole, layers }]),
    )
  }
  // The SVG renderer supports outer layers only. Display the actual inner1
  // B-Rep on top so both clearances are visible in the snapshot.
  const inner = solve("inner1", elements)
  await expect(
    convertCircuitJsonToPcbSvg([...elements, { ...inner, layer: "top" }]),
  ).toMatchSvgSnapshot(import.meta.path)
})

test("blind and buried barrels clear only the layers they cross", () => {
  const elements: AnyCircuitElement[] = [
    { ...board, num_layers: 6 },
    ground,
    { ...via, layers: ["inner2", "top"] },
    { ...hole, layers: ["inner2", "inner4"] },
  ]
  const layers: LayerRef[] = [
    "top",
    "inner1",
    "inner2",
    "inner3",
    "inner4",
    "bottom",
  ]
  expect(
    layers.map((layer) => solve(layer, elements).brep_shape.inner_rings.length),
  ).toEqual([1, 1, 2, 1, 1, 0])
})

test("same-net barrels remain connected on intermediate layers", () => {
  const pour = solve("inner1", [
    board,
    ground,
    { ...via, subcircuit_connectivity_map_key: "gnd" },
    { ...hole, pcb_port_id: "port" },
    {
      type: "pcb_port",
      pcb_port_id: "port",
      source_port_id: "pin",
      pcb_component_id: "component",
      x: hole.x,
      y: hole.y,
      layers: hole.layers,
    },
    {
      type: "source_trace",
      source_trace_id: "trace",
      connected_source_port_ids: ["pin"],
      connected_source_net_ids: ["gnd"],
    },
  ])
  expect(pour.brep_shape.inner_rings).toEqual([])
})
