import type { Point } from "@tscircuit/math-utils"
import type {
  InputCircularPad,
  InputOvalPad,
  InputPad,
  InputPillPad,
  InputPolygonPad,
  InputRectPad,
  InputRotatedRectPad,
} from "lib/types"
import {
  crossSectionFromPolygons,
  crossSectionToCopperPourIslands,
  offsetPolygon,
  subtractCrossSectionBlockers,
} from "./manifold-geometry-adapter"
import { getPolygonThermalReliefCenter } from "./get-polygon-thermal-relief-center"
import {
  boxToPolygon,
  circleToPolygon,
  ovalToPolygon,
  pillToPolygon,
  rotatedBoxToPolygon,
  segmentToPolygon,
} from "./polygon-primitives"
import { normalizeRing, type PolygonRing } from "./polygon-ring"

type SupportedThermalReliefPad =
  | InputCircularPad
  | InputOvalPad
  | InputPillPad
  | InputPolygonPad
  | InputRectPad
  | InputRotatedRectPad

const getPadCenter = (pad: SupportedThermalReliefPad): Point => {
  if (pad.shape === "rect") {
    return {
      x: (pad.bounds.minX + pad.bounds.maxX) / 2,
      y: (pad.bounds.minY + pad.bounds.maxY) / 2,
    }
  }
  if (pad.shape === "polygon") {
    return getPolygonThermalReliefCenter(
      normalizeRing(pad.points, "generateThermalReliefClearances.polygonPad"),
    )
  }
  return { x: pad.x, y: pad.y }
}

const getPadRotation = (pad: SupportedThermalReliefPad): number => {
  if (
    pad.shape === "rotated_rect" ||
    pad.shape === "pill" ||
    pad.shape === "oval"
  ) {
    return pad.ccwRotation
  }
  return 0
}

const padToPolygons = (
  pad: SupportedThermalReliefPad,
  margin: number,
): PolygonRing[] => {
  if (pad.shape === "circle") {
    return [circleToPolygon({ x: pad.x, y: pad.y }, pad.radius + margin)]
  }

  if (pad.shape === "pill") {
    return [
      pillToPolygon(
        { x: pad.x, y: pad.y },
        pad.width + margin * 2,
        pad.height + margin * 2,
        pad.radius + margin,
        pad.ccwRotation,
      ),
    ]
  }

  if (pad.shape === "oval") {
    const polygon = ovalToPolygon(
      { x: pad.x, y: pad.y },
      pad.width,
      pad.height,
      pad.ccwRotation,
    )
    return margin > 0 ? offsetPolygon(polygon, margin, "Round") : [polygon]
  }

  if (pad.shape === "rect") {
    return [
      boxToPolygon(
        pad.bounds.minX - margin,
        pad.bounds.minY - margin,
        pad.bounds.maxX + margin,
        pad.bounds.maxY + margin,
      ),
    ]
  }

  if (pad.shape === "polygon") {
    const polygon = normalizeRing(
      pad.points,
      "generateThermalReliefClearances.polygonPad",
    )
    return margin > 0 ? offsetPolygon(polygon, margin, "Round") : [polygon]
  }

  return [
    rotatedBoxToPolygon(
      { x: pad.x, y: pad.y },
      pad.width + margin * 2,
      pad.height + margin * 2,
      pad.ccwRotation,
    ),
  ]
}

const isSupportedThermalReliefPad = (
  pad: InputPad,
): pad is SupportedThermalReliefPad =>
  pad.shape === "circle" ||
  pad.shape === "oval" ||
  pad.shape === "pill" ||
  pad.shape === "polygon" ||
  pad.shape === "rect" ||
  pad.shape === "rotated_rect"

export const generateThermalReliefClearances = (
  pad: InputPad,
  airGap: number,
  thermal_relief_spoke_width: number | undefined,
  thermal_relief_spoke_count = 4,
): PolygonRing[] => {
  if (!isSupportedThermalReliefPad(pad) || airGap <= 0) return []

  if (
    typeof thermal_relief_spoke_width !== "number" ||
    !Number.isFinite(thermal_relief_spoke_width) ||
    thermal_relief_spoke_width <= 0
  ) {
    throw new Error("thermal_relief_spoke_width must be greater than 0")
  }
  if (
    !Number.isInteger(thermal_relief_spoke_count) ||
    thermal_relief_spoke_count < 1
  ) {
    throw new Error("thermal_relief_spoke_count must be a positive integer")
  }

  const padPolygons = padToPolygons(pad, 0)
  const clearancePolygons = padToPolygons(pad, airGap)
  const center = getPadCenter(pad)
  const spokeLength =
    Math.max(
      ...clearancePolygons
        .flatMap((polygon) => polygon)
        .map((point) => Math.hypot(point.x - center.x, point.y - center.y)),
    ) + thermal_relief_spoke_width
  const baseRotation = (getPadRotation(pad) * Math.PI) / 180
  const spokes: PolygonRing[] = []
  const clearanceSection = crossSectionFromPolygons(clearancePolygons)
  const clearanceRings =
    pad.shape === "polygon"
      ? crossSectionToCopperPourIslands(clearanceSection).flatMap((island) => [
          island.outerRing,
          ...island.innerRings,
        ])
      : []

  for (let i = 0; i < thermal_relief_spoke_count; i++) {
    const angle = baseRotation + (i / thermal_relief_spoke_count) * Math.PI * 2
    const dirX = Math.cos(angle)
    const dirY = Math.sin(angle)
    let rayLength = spokeLength
    if (clearanceRings.length > 0) {
      const rayHits: number[] = []
      for (const ring of clearanceRings) {
        for (let ei = 0; ei < ring.length; ei++) {
          const a = ring[ei]
          const b = ring[(ei + 1) % ring.length]
          if (!a || !b) continue
          const ex = b.x - a.x
          const ey = b.y - a.y
          const denom = dirX * ey - dirY * ex
          if (Math.abs(denom) <= 1e-12) continue
          const rx = a.x - center.x
          const ry = a.y - center.y
          const rayT = (rx * ey - ry * ex) / denom
          const edgeU = (rx * dirY - ry * dirX) / denom
          if (rayT > 1e-6 && edgeU >= -1e-9 && edgeU <= 1 + 1e-9) {
            rayHits.push(rayT)
          }
        }
      }
      rayHits.sort((a, b) => a - b)
      const firstHit = rayHits[0]
      const secondHit = rayHits.find(
        (hit) => firstHit !== undefined && hit - firstHit > 1e-5,
      )
      if (firstHit !== undefined && secondHit !== undefined) {
        rayLength = (firstHit + secondHit) / 2
      }
    }
    spokes.push(
      segmentToPolygon(
        center,
        {
          x: center.x + dirX * rayLength,
          y: center.y + dirY * rayLength,
        },
        thermal_relief_spoke_width,
      ),
    )
  }

  const connectedCopperSection = crossSectionFromPolygons([
    ...padPolygons,
    ...spokes,
  ])
  const clearanceWithSpokes = subtractCrossSectionBlockers(clearanceSection, [
    connectedCopperSection,
  ])

  return crossSectionToCopperPourIslands(clearanceWithSpokes).map(
    ({ outerRing }) => outerRing,
  )
}
