import { expect, test } from "bun:test"
import { CopperPourPipelineSolver, initializeManifoldGeometry } from "lib/index"
import type { InputProblem } from "lib/types"

test("preserves copper pour inside a concave polygon pad pocket when clearance closes its jaw gap", async () => {
  await initializeManifoldGeometry()

  const problem: InputProblem = {
    regionsForPour: [
      {
        shape: "rect",
        layer: "top",
        bounds: { minX: -5, minY: -5, maxX: 5, maxY: 5 },
        connectivityKey: "net:GND",
        padMargin: 0.2,
        traceMargin: 0.1,
        cutout_margin: 0.1,
      },
    ],
    pads: [
      {
        shape: "polygon",
        padId: "c-shield-pad",
        layer: "top",
        connectivityKey: "net:SIGNAL",
        isSmtPad: true,
        points: [
          { x: -3, y: -3 },
          { x: 3, y: -3 },
          { x: 3, y: -0.15 },
          { x: 2, y: -0.15 },
          { x: 2, y: -2 },
          { x: -2, y: -2 },
          { x: -2, y: 2 },
          { x: 2, y: 2 },
          { x: 2, y: 0.15 },
          { x: 3, y: 0.15 },
          { x: 3, y: 3 },
          { x: -3, y: 3 },
        ],
      },
      {
        shape: "rect",
        padId: "gnd-pocket-pad",
        layer: "top",
        connectivityKey: "net:GND",
        isSmtPad: true,
        bounds: { minX: -0.5, minY: -0.5, maxX: 0.5, maxY: 0.5 },
      },
    ],
  }

  const output = new CopperPourPipelineSolver(problem).getOutput()
  expect(output.brep_shapes).toHaveLength(2)

  const pocketIsland = output.brep_shapes.find((shape) =>
    shape.outer_ring.vertices.every((vertex) => Math.abs(vertex.x) < 2),
  )
  expect(pocketIsland).toBeDefined()
  if (!pocketIsland) return

  const pocketXs = pocketIsland.outer_ring.vertices.map((vertex) => vertex.x)
  const pocketYs = pocketIsland.outer_ring.vertices.map((vertex) => vertex.y)
  expect(Math.min(...pocketXs)).toBeCloseTo(-1.8, 3)
  expect(Math.max(...pocketXs)).toBeCloseTo(1.8, 3)
  expect(Math.min(...pocketYs)).toBeCloseTo(-1.8, 3)
  expect(Math.max(...pocketYs)).toBeCloseTo(1.8, 3)
})
