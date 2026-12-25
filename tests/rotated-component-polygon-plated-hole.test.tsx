import { expect, test } from "bun:test"
import { checkCopperPourShorts } from "@tscircuit/checks"
import { Circuit } from "@tscircuit/core"
import type {
  AnyCircuitElement,
  PcbCopperPourBRep,
  SourceNet,
} from "circuit-json"
import {
  CopperPourPipelineSolver,
  convertCircuitJsonToInputProblem,
} from "lib/index"

const solvePourBRepElements = (
  circuitJson: AnyCircuitElement[],
  options: {
    layer: "top" | "bottom"
    netName: string
    padMargin: number
    traceMargin: number
    boardEdgeMargin?: number
    useThermalReliefs?: boolean
    thermalReliefSpokeWidth?: number
  },
): PcbCopperPourBRep[] => {
  const sourceNet = circuitJson.find(
    (elm): elm is SourceNet =>
      elm.type === "source_net" && elm.name === options.netName,
  )
  if (!sourceNet) {
    throw new Error(`Expected source_net "${options.netName}"`)
  }
  const inputProblem = convertCircuitJsonToInputProblem(circuitJson, {
    layer: options.layer,
    source_net_id: sourceNet.source_net_id,
    pad_margin: options.padMargin,
    trace_margin: options.traceMargin,
    board_edge_margin: options.boardEdgeMargin ?? 0.5,
    use_thermal_reliefs: options.useThermalReliefs,
    thermal_relief_spoke_width: options.thermalReliefSpokeWidth,
  })
  const output = new CopperPourPipelineSolver(inputProblem).getOutput()
  return output.brep_shapes.map((brep_shape, index) => ({
    type: "pcb_copper_pour",
    shape: "brep",
    pcb_copper_pour_id: `pcb_copper_pour_${options.layer}_${index}`,
    layer: options.layer,
    source_net_id: sourceNet.source_net_id,
    brep_shape,
    covered_with_solder_mask: true,
  }))
}

test("rotated component hole_with_polygon_pad receives rotated pour clearance without shorting", async () => {
  const clearance = 0.3
  const circuit = new Circuit()
  circuit.add(
    <board width={16} height={12} routingDisabled>
      <net name="GND" isGroundNet />
      <net name="VCC" isPowerNet />
      <chip
        name="J1"
        pcbX={-3}
        pcbY={0.5}
        pcbRotation={90}
        connections={{ pin1: "net.VCC" }}
        footprint={
          <footprint>
            <platedhole
              shape="hole_with_polygon_pad"
              holeShape="circle"
              holeDiameter={0.8}
              holeOffsetX={0}
              holeOffsetY={0}
              pcbX={0}
              pcbY={0}
              portHints={["pin1"]}
              padOutline={[
                { x: -2, y: -0.6 },
                { x: 2, y: -0.6 },
                { x: 2, y: 0.6 },
                { x: -2, y: 0.6 },
              ]}
            />
          </footprint>
        }
      />
      <chip
        name="J2"
        pcbX={3}
        pcbY={-0.5}
        pcbRotation={45}
        connections={{ pin1: "net.VCC" }}
        footprint={
          <footprint>
            <platedhole
              shape="hole_with_polygon_pad"
              holeShape="circle"
              holeDiameter={0.8}
              holeOffsetX={0}
              holeOffsetY={0}
              pcbX={0}
              pcbY={0}
              portHints={["pin1"]}
              padOutline={[
                { x: -1.8, y: -0.5 },
                { x: 1.8, y: -0.5 },
                { x: 1.8, y: 0.5 },
                { x: -1.8, y: 0.5 },
              ]}
            />
          </footprint>
        }
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()
  const platedHoles = circuitJson.filter(
    (elm) => elm.type === "pcb_plated_hole",
  )
  expect(platedHoles).toHaveLength(2)
  for (const platedHole of platedHoles) {
    if (platedHole.shape !== "hole_with_polygon_pad") {
      throw new Error("Expected hole_with_polygon_pad")
    }
    expect(platedHole.ccw_rotation).toBeUndefined()
  }

  for (const layer of ["top", "bottom"] as const) {
    const pours = solvePourBRepElements(circuitJson, {
      layer,
      netName: "GND",
      padMargin: clearance,
      traceMargin: clearance,
    })
    expect(pours).toHaveLength(1)
    expect(checkCopperPourShorts([...circuitJson, ...pours])).toEqual([])

    const j1Ring = pours[0]!.brep_shape.inner_rings.find((ring) =>
      ring.vertices.every((vertex) => vertex.x < 0),
    )
    expect(j1Ring).toBeDefined()
    const xs = j1Ring!.vertices.map((vertex) => vertex.x)
    const ys = j1Ring!.vertices.map((vertex) => vertex.y)
    expect(Math.min(...xs)).toBeCloseTo(-3 - 0.6 - clearance, 3)
    expect(Math.max(...xs)).toBeCloseTo(-3 + 0.6 + clearance, 3)
    expect(Math.min(...ys)).toBeCloseTo(0.5 - 2 - clearance, 3)
    expect(Math.max(...ys)).toBeCloseTo(0.5 + 2 + clearance, 3)

    const j2Ring = pours[0]!.brep_shape.inner_rings.find((ring) =>
      ring.vertices.every((vertex) => vertex.x > 0),
    )
    expect(j2Ring).toBeDefined()
    const rad45 = Math.PI / 4
    const halfSpan45 =
      1.8 * Math.sin(rad45) +
      0.5 * Math.cos(rad45) +
      clearance * (Math.sin(rad45) + Math.cos(rad45))
    const j2Ys = j2Ring!.vertices.map((vertex) => vertex.y)
    expect(Math.max(...j2Ys)).toBeCloseTo(-0.5 + halfSpan45, 3)
    expect(Math.min(...j2Ys)).toBeCloseTo(-0.5 - halfSpan45, 3)
  }
})

test("component rotation fallback is independent of element order and respects explicit ccw_rotation", async () => {
  const clearance = 0.3
  const circuit = new Circuit()
  circuit.add(
    <board width={12} height={10} routingDisabled>
      <net name="GND" isGroundNet />
      <net name="VCC" isPowerNet />
      <chip
        name="J1"
        pcbRotation={90}
        connections={{ pin1: "net.VCC" }}
        footprint={
          <footprint>
            <platedhole
              shape="hole_with_polygon_pad"
              holeShape="circle"
              holeDiameter={0.8}
              holeOffsetX={0}
              holeOffsetY={0}
              pcbX={0}
              pcbY={0}
              portHints={["pin1"]}
              padOutline={[
                { x: -1.5, y: -0.5 },
                { x: 1.5, y: -0.5 },
                { x: 1.5, y: 0.5 },
                { x: -1.5, y: 0.5 },
              ]}
            />
          </footprint>
        }
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const circuitJson = circuit.getCircuitJson()
  const reversedCircuitJson = [...circuitJson].reverse()

  const forwardInput = convertCircuitJsonToInputProblem(circuitJson, {
    layer: "top",
    source_net_name: "GND",
    pad_margin: clearance,
    trace_margin: clearance,
  })
  const reversedInput = convertCircuitJsonToInputProblem(reversedCircuitJson, {
    layer: "top",
    source_net_name: "GND",
    pad_margin: clearance,
    trace_margin: clearance,
  })
  expect(reversedInput.pads).toEqual(forwardInput.pads)
  expect(reversedInput.pads[0]).toMatchObject({
    shape: "polygon",
    points: [
      { x: expect.closeTo(0.5), y: expect.closeTo(-1.5) },
      { x: expect.closeTo(0.5), y: expect.closeTo(1.5) },
      { x: expect.closeTo(-0.5), y: expect.closeTo(1.5) },
      { x: expect.closeTo(-0.5), y: expect.closeTo(-1.5) },
    ],
  })

  const explicitZeroJson = structuredClone(circuitJson).map((elm) =>
    elm.type === "pcb_plated_hole" && elm.shape === "hole_with_polygon_pad"
      ? { ...elm, ccw_rotation: 0 }
      : elm,
  )
  const explicitZeroInput = convertCircuitJsonToInputProblem(explicitZeroJson, {
    layer: "top",
    source_net_name: "GND",
    pad_margin: clearance,
    trace_margin: clearance,
  })
  expect(explicitZeroInput.pads[0]).toMatchObject({
    shape: "polygon",
    points: [
      { x: expect.closeTo(-1.5), y: expect.closeTo(-0.5) },
      { x: expect.closeTo(1.5), y: expect.closeTo(-0.5) },
      { x: expect.closeTo(1.5), y: expect.closeTo(0.5) },
      { x: expect.closeTo(-1.5), y: expect.closeTo(0.5) },
    ],
  })
})

test("same-net rotated component hole_with_polygon_pad aligns thermal relief clearances with rotated pad", async () => {
  const airGap = 0.3
  const circuit = new Circuit()
  circuit.add(
    <board width={12} height={10} routingDisabled>
      <net name="GND" isGroundNet />
      <chip
        name="J1"
        pcbRotation={90}
        connections={{ pin1: "net.GND" }}
        footprint={
          <footprint>
            <platedhole
              shape="hole_with_polygon_pad"
              holeShape="circle"
              holeDiameter={0.8}
              holeOffsetX={0}
              holeOffsetY={0}
              pcbX={0}
              pcbY={0}
              portHints={["pin1"]}
              padOutline={[
                { x: -2, y: -0.5 },
                { x: 2, y: -0.5 },
                { x: 2, y: 0.5 },
                { x: -2, y: 0.5 },
              ]}
            />
          </footprint>
        }
      />
    </board>,
  )
  await circuit.renderUntilSettled()
  const pours = solvePourBRepElements(circuit.getCircuitJson(), {
    layer: "top",
    netName: "GND",
    padMargin: airGap,
    traceMargin: airGap,
    useThermalReliefs: true,
    thermalReliefSpokeWidth: 0.25,
  })
  expect(pours).toHaveLength(1)
  const cutoutVertices = pours[0]!.brep_shape.inner_rings.flatMap(
    (ring) => ring.vertices,
  )
  expect(cutoutVertices.length).toBeGreaterThan(0)
  const maxAbsX = Math.max(...cutoutVertices.map((v) => Math.abs(v.x)))
  const maxAbsY = Math.max(...cutoutVertices.map((v) => Math.abs(v.y)))
  expect(maxAbsX).toBeCloseTo(0.5 + airGap, 2)
  expect(maxAbsY).toBeCloseTo(2 + airGap, 2)
})
