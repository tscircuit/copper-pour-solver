import { expect, test } from "bun:test"
import { CopperPourPipelineSolver, initializeManifoldGeometry } from "lib/index"
import type { InputPourRegion } from "lib/types"

test("applies board_edge_margin only along boardEdgeOutline for rectangular bounds regions", async () => {
  await initializeManifoldGeometry()

  const boardEdgeOutline = [
    { x: 0, y: 0 },
    { x: 10, y: 0 },
    { x: 10, y: 10 },
    { x: 0, y: 10 },
  ]
  const baseRegion: InputPourRegion = {
    shape: "rect",
    layer: "top",
    bounds: { minX: 0, minY: 0, maxX: 5, maxY: 10 },
    connectivityKey: "net:GND",
    padMargin: 0.2,
    traceMargin: 0.2,
    board_edge_margin: 1,
  }

  const leftVertices =
    new CopperPourPipelineSolver({
      regionsForPour: [{ ...baseRegion, boardEdgeOutline }],
      pads: [],
    }).getOutput().brep_shapes[0]?.outer_ring.vertices ?? []
  const rightVertices =
    new CopperPourPipelineSolver({
      regionsForPour: [
        {
          ...baseRegion,
          bounds: { minX: 5, minY: 0, maxX: 10, maxY: 10 },
          boardEdgeOutline,
        },
      ],
      pads: [],
    }).getOutput().brep_shapes[0]?.outer_ring.vertices ?? []

  expect(Math.min(...leftVertices.map((vertex) => vertex.x))).toBeCloseTo(1, 5)
  expect(Math.max(...leftVertices.map((vertex) => vertex.x))).toBeCloseTo(5, 5)
  expect(Math.min(...leftVertices.map((vertex) => vertex.y))).toBeCloseTo(1, 5)
  expect(Math.max(...leftVertices.map((vertex) => vertex.y))).toBeCloseTo(9, 5)

  expect(Math.min(...rightVertices.map((vertex) => vertex.x))).toBeCloseTo(5, 5)
  expect(Math.max(...rightVertices.map((vertex) => vertex.x))).toBeCloseTo(9, 5)

  const standaloneVertices =
    new CopperPourPipelineSolver({
      regionsForPour: [baseRegion],
      pads: [],
    }).getOutput().brep_shapes[0]?.outer_ring.vertices ?? []
  expect(Math.min(...standaloneVertices.map((vertex) => vertex.x))).toBeCloseTo(
    1,
    5,
  )
  expect(Math.max(...standaloneVertices.map((vertex) => vertex.x))).toBeCloseTo(
    4,
    5,
  )
})
