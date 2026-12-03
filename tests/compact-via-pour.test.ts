import { expect, test } from "bun:test"
import { BooleanOperations, Box, Polygon } from "@flatten-js/core"
import { getPourPolygon } from "@tscircuit/circuit-json-util"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { CopperPourPipelineSolver, convertCircuitJsonToInputProblem } from "lib"

// The via supplies the endpoint of both wires. Neither wire repeats (0, 0).
const circuitJson: AnyCircuitElement[] = [
  {
    type: "pcb_board",
    pcb_board_id: "board",
    center: { x: 0, y: 0 },
    width: 12,
    height: 7,
    thickness: 1.6,
    num_layers: 2,
    material: "fr4",
  },
  {
    type: "source_net",
    source_net_id: "GND",
    name: "GND",
    member_source_group_ids: [],
    subcircuit_connectivity_map_key: "GND",
  },
  {
    type: "source_trace",
    source_trace_id: "signal",
    connected_source_net_ids: [],
    connected_source_port_ids: [],
    subcircuit_connectivity_map_key: "signal",
  },
  {
    type: "pcb_trace",
    pcb_trace_id: "trace",
    source_trace_id: "signal",
    route: [
      { route_type: "wire", layer: "top", x: -4, y: 0, width: 0.4 },
      { route_type: "via", x: 0, y: 0, from_layer: "top", to_layer: "bottom" },
      { route_type: "wire", layer: "bottom", x: 4, y: 0, width: 0.4 },
    ],
  },
  {
    type: "pcb_via",
    pcb_via_id: "via",
    pcb_trace_id: "trace",
    x: 0,
    y: 0,
    outer_diameter: 0.8,
    hole_diameter: 0.4,
    from_layer: "top",
    to_layer: "bottom",
    layers: ["top", "bottom"],
    subcircuit_connectivity_map_key: "signal",
  },
]

for (const layer of ["top", "bottom"] as const) {
  test(`ground pour overlaps the ${layer} wire at a via`, async () => {
    const input = convertCircuitJsonToInputProblem(circuitJson, {
      layer,
      source_net_id: "GND",
      trace_margin: 0.2,
      pad_margin: 0.2,
    })
    const { brep_shapes } = new CopperPourPipelineSolver(input).getOutput()
    expect(brep_shapes).toHaveLength(1)
    const pour = {
      type: "pcb_copper_pour",
      pcb_copper_pour_id: "ground",
      source_net_id: "GND",
      layer,
      shape: "brep",
      brep_shape: brep_shapes[0]!,
      covered_with_solder_mask: true,
    } as const
    // Board coordinates in mm. Each wire is 0.4 mm wide and centered on y = 0.
    const wire = new Polygon(
      layer === "top" ? new Box(-4, -0.2, 0, 0.2) : new Box(0, -0.2, 4, 0.2),
    )
    const overlap = BooleanOperations.intersect(
      getPourPolygon(pour),
      wire,
    ).area()
    const svg = convertCircuitJsonToPcbSvg([
      ...circuitJson,
      pour,
      {
        type: "pcb_note_text",
        pcb_note_text_id: "result",
        text:
          overlap > 0
            ? "GND shorts the signal"
            : "GND stays clear of the signal",
        anchor_position: { x: 0, y: 2.2 },
        anchor_alignment: "center",
        font: "tscircuit2024",
        font_size: 0.45,
        color: "#ffffff",
        layer,
      },
      {
        type: "pcb_note_text",
        pcb_note_text_id: "measurement",
        text: `${layer} wire overlap = ${overlap.toFixed(3)} mm²`,
        anchor_position: { x: 0, y: -2.1 },
        anchor_alignment: "center",
        font: "tscircuit2024",
        font_size: 0.36,
        color: "#ffffff",
        layer,
      },
    ])
    await expect(svg).toMatchSvgSnapshot(
      import.meta.path,
      `compact-via-pour-${layer}`,
    )

    // Reproduce the short until the converter preserves the via endpoint.
    expect(overlap).toBeCloseTo(1.365349, 6)
  })
}
