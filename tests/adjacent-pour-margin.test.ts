import { expect, test } from "bun:test"
import { CopperPourPipelineSolver } from "lib/index"
import type { InputPourRegion } from "lib/types"

test("a higher priority pour can reach a disjoint region through its margin", () => {
  const base: InputPourRegion = {
    shape: "rect",
    layer: "top",
    connectivityKey: "GND",
    bounds: { minX: 0, minY: 0, maxX: 2, maxY: 2 },
    padMargin: 0.1,
    traceMargin: 0.1,
  }
  const supply: InputPourRegion = {
    ...base,
    connectivityKey: "VCC",
    bounds: { minX: 2.1, minY: -1, maxX: 4, maxY: 3 },
    pourMargin: 0.3,
  }
  const output = new CopperPourPipelineSolver({
    pads: [],
    regionsForPour: [base, supply],
  }).getOutput()
  const [ground] = output.brep_shapes_by_region
  const xs = ground![0]!.outer_ring.vertices.map((p) => p.x)
  expect(Math.max(...xs)).toBeCloseTo(1.8, 6)
})
