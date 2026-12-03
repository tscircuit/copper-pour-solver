import { expect, test } from "bun:test"
import { Point } from "@flatten-js/core"
import { getPourPolygon } from "@tscircuit/circuit-json-util"
import { convertCircuitJsonToPcbSvg } from "circuit-to-svg"
import { Fragment } from "react"
import { Circuit } from "@tscircuit/core"
import type { PcbKeepoutOutline } from "circuit-json"
import { runSolverAndRenderToSvg } from "./utils/run-solver-and-render-to-svg"

test("top copper around an open keepout and its round ends", async () => {
  // The JSX keepout element only supports rectangles and circles.
  const keepout: PcbKeepoutOutline = {
    type: "pcb_keepout",
    pcb_keepout_id: "open-outline",
    shape: "outline",
    layers: ["top"],
    stroke_width: 0.6,
    outline: [
      { x: -2, y: -1.5 },
      { x: 2, y: -1.5 },
      { x: 2, y: 1.5 },
      { x: -2, y: 1.5 },
    ],
  }

  const circuit = new Circuit()
  circuit.add(
    <board width={12} height={7} routingDisabled>
      <net name="GND" isGroundNet />
      {keepout.outline.slice(1).map((end, i) => (
        <Fragment key={i}>
          <pcbnoteline
            x1={keepout.outline[i]!.x}
            y1={keepout.outline[i]!.y}
            x2={end.x}
            y2={end.y}
            strokeWidth={0.025}
            color="#ffffff"
          />
        </Fragment>
      ))}
      <pcbnotetext
        text="White line marks the 0.6 mm keepout centerline"
        pcbY={2.65}
        fontSize={0.4}
      />
    </board>,
  )
  await circuit.renderUntilSettled()

  const svg = runSolverAndRenderToSvg(
    [...circuit.getCircuitJson(), keepout],
    {
      layer: "top",
      net_name: "GND",
      pad_margin: 0.2,
      trace_margin: 0.2,
    },
    (elements) => {
      const copper = elements
        .filter((e) => e.type === "pcb_copper_pour")
        .map(getPourPolygon)
      const hasCopper = (x: number, y: number) =>
        copper.some((p) => p.contains(new Point(x, y)))
      // Both curved probes are 0.2995 mm from a vertex, inside the 0.30 mm radius.
      expect({
        stroke: hasCopper(2, 0),
        cap: hasCopper(-2.298, 1.53),
        join: hasCopper(2.298, 1.53),
        openSide: hasCopper(-2, 0),
        outside: hasCopper(2.36, 0),
      }).toEqual({
        stroke: false,
        cap: false,
        join: false,
        openSide: true,
        outside: true,
      })
      return convertCircuitJsonToPcbSvg(elements)
    },
  )
  await expect(svg).toMatchSvgSnapshot(import.meta.path, "open-outline-keepout")
})
