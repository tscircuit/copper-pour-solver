import { expect, test } from "bun:test"
import { initializeManifoldGeometry } from "../lib"
import {
  crossSectionFromPolygon,
  openCopper,
  crossSectionToCopperPourIslands,
} from "../lib/solvers/copper-pour/manifold-geometry-adapter"

test("a narrow bridge separates without adding copper outside the original pour", async () => {
  await initializeManifoldGeometry()
  const points: Array<[number, number]> = [
    [0, 0],
    [1, 0],
    [1, 0.48],
    [2, 0.48],
    [2, 0],
    [3, 0],
    [3, 1],
    [2, 1],
    [2, 0.52],
    [1, 0.52],
    [1, 1],
    [0, 1],
  ]
  const section = crossSectionFromPolygon(points.map(([x, y]) => ({ x, y })))
  expect(openCopper({ section })).toBe(section)
  const trimmed = openCopper({ section, minFeatureWidth: 0.1 })
  expect(crossSectionToCopperPourIslands(trimmed)).toHaveLength(2)
  expect(trimmed.subtract(section).isEmpty()).toBe(true)
  expect(() => openCopper({ section, minFeatureWidth: -1 })).toThrow()
})
