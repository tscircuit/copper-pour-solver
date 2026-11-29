import { expect, test } from "bun:test"
import { CopperPourPipelineSolver } from "lib/index"
import { generateThermalReliefClearances } from "lib/solvers/copper-pour/generate-thermal-relief-clearances"
import {
  crossSectionFromPolygons,
  crossSectionToCopperPourIslands,
  subtractCrossSectionBlockers,
} from "lib/solvers/copper-pour/manifold-geometry-adapter"
import { initializeManifoldGeometry } from "lib/solvers/copper-pour/manifold-runtime"
import { normalizeRing } from "lib/solvers/copper-pour/polygon-ring"
import type { InputPolygonPad, InputProblem } from "lib/types"

test("concave C-shaped polygon pad keeps connected thermal relief spokes without extra cuts", async () => {
  await initializeManifoldGeometry()

  const cPadPoints = [
    { x: 0, y: 0 },
    { x: 4, y: 0 },
    { x: 4, y: 0.8 },
    { x: 0.8, y: 0.8 },
    { x: 0.8, y: 3.2 },
    { x: 4, y: 3.2 },
    { x: 4, y: 4 },
    { x: 0, y: 4 },
  ]
  const cPad: InputPolygonPad = {
    padId: "concave_c_pad",
    shape: "polygon",
    points: cPadPoints,
    layer: "top",
    connectivityKey: "net:GND",
    isSmtPad: true,
  }

  expect(generateThermalReliefClearances(cPad, 0.35, 0.25, 4)).toHaveLength(4)

  const singleSpokeProblem: InputProblem = {
    regionsForPour: [
      {
        shape: "rect",
        layer: "top",
        bounds: { minX: -4, minY: -4, maxX: 8, maxY: 8 },
        connectivityKey: "net:GND",
        padMargin: 0.35,
        traceMargin: 0.2,
        use_thermal_reliefs: true,
        thermal_relief_spoke_width: 0.25,
        thermal_relief_spoke_count: 1,
      },
    ],
    pads: [cPad],
  }

  const shapes = new CopperPourPipelineSolver(singleSpokeProblem).getOutput()
    .brep_shapes
  const pourOuter = crossSectionFromPolygons(
    shapes.map((shape) => shape.outer_ring.vertices),
  )
  const pourHoles = crossSectionFromPolygons(
    shapes.flatMap((shape) =>
      shape.inner_rings.map((innerRing) => innerRing.vertices),
    ),
  )
  const pourSection = subtractCrossSectionBlockers(pourOuter, [pourHoles])
  const padSection = crossSectionFromPolygons([
    normalizeRing(cPadPoints, "testPad"),
  ])
  const uncoveredPad = subtractCrossSectionBlockers(padSection, [pourSection])
  const connectedPadCopper = subtractCrossSectionBlockers(padSection, [
    uncoveredPad,
  ])

  expect(crossSectionToCopperPourIslands(connectedPadCopper).length).toBe(1)
})
