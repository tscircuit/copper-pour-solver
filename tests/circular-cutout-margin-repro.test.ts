import { expect, test } from "bun:test"
import { distance, pointToSegmentDistance } from "@tscircuit/math-utils"
import type { AnyCircuitElement } from "circuit-json"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { runSolverAndRenderToSvg } from "./utils/run-solver-and-render-to-svg"

test("circular cutout clearance falls below the requested margin between vertices", async () => {
  // One SW1 opening from the pocket audio player, translated to the origin.
  const radius = 0.4500118
  const center = { x: 0, y: 0 }
  const cutoutMargin = 0.3
  const circuitJson: AnyCircuitElement[] = [
    {
      type: "pcb_board",
      pcb_board_id: "board",
      center,
      width: 5,
      height: 3.6,
      thickness: 1.6,
      num_layers: 2,
      material: "fr4",
    },
    {
      type: "source_net",
      source_net_id: "gnd",
      name: "GND",
      member_source_group_ids: [],
      subcircuit_connectivity_map_key: "gnd",
    },
    {
      type: "pcb_cutout",
      pcb_cutout_id: "sw1_opening",
      shape: "circle",
      center,
      radius,
    },
  ]

  const svg = runSolverAndRenderToSvg(
    circuitJson,
    {
      net_name: "GND",
      layer: "bottom",
      pad_margin: 0.2,
      trace_margin: 0.2,
      cutout_margin: cutoutMargin,
    },
    (solved) => {
      const pour = solved.find((element) => element.type === "pcb_copper_pour")
      if (pour?.shape !== "brep") throw new Error("Expected a solved GND pour")
      expect(pour.brep_shape.inner_rings).toHaveLength(1)
      const vertices = pour.brep_shape.inner_rings[0]!.vertices
      const vertexGap =
        Math.min(...vertices.map((point) => distance(center, point))) - radius
      const edgeGap =
        Math.min(
          ...vertices.map((start, i) =>
            pointToSegmentDistance(
              center,
              start,
              vertices[(i + 1) % vertices.length]!,
            ),
          ),
        ) - radius

      // The vertices meet the margin, but the straight edges between them do not.
      expect(vertexGap).toBeCloseTo(cutoutMargin, 6)
      expect(edgeGap).toBeLessThan(cutoutMargin - 1e-6)

      const notes: AnyCircuitElement[] = [
        { text: "SW1 circular cutout and GND pour", y: 1.37 },
        { text: `Requested ${cutoutMargin.toFixed(3)} mm`, y: 1.05 },
        { text: `At corners ${vertexGap.toFixed(6)} mm`, y: -1.05 },
        { text: `Between corners ${edgeGap.toFixed(6)} mm`, y: -1.37 },
      ].map(({ text, y }) => ({
        type: "pcb_note_text",
        pcb_note_text_id: `note_${y}`,
        text,
        anchor_position: { x: 0, y },
        anchor_alignment: "center",
        font: "tscircuit2024",
        font_size: 0.16,
        layer: "top",
        color: "#ffffff",
      }))
      return convertCircuitJsonToPcbSvg([...solved, ...notes], {
        layer: "bottom",
      })
    },
  )
  await expect(svg).toMatchSvgSnapshot(import.meta.path)
})
