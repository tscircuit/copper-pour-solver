import { getBoundsFromPoints, type Bounds } from "@tscircuit/math-utils"
import { BasePipelineSolver } from "@tscircuit/solver-utils"
import type { BRepShape } from "circuit-json"
import type { InputProblem, PipelineOutput } from "lib/types"
import { applyCrosshatch } from "./copper-pour/apply-crosshatch"
import { generateBRep } from "./copper-pour/generate-brep"
import { getBoardPolygon } from "./copper-pour/get-board-polygon"
import {
  crossSectionToCopperPourIslands,
  intersectCrossSections,
  offsetCrossSection,
  OFFSET_MITER_LIMIT,
  openCopper,
  removeTinyIslands,
  subtractBlockersFromPour,
  subtractCrossSectionBlockers,
} from "./copper-pour/manifold-geometry-adapter"
import { isManifoldGeometryInitialized } from "./copper-pour/manifold-runtime"
import { MANIFOLD_GEOMETRY_SCALE } from "./copper-pour/polygon-ring"
import { processObstaclesForPour } from "./copper-pour/process-obstacles"
import { removeUnconnectedIslands } from "./copper-pour/remove-unconnected-islands"

// Keep a grid unit for rounding at the clipping boundary. A mitered
// corner can extend farther than the requested normal offset.
function canOverlap({
  pour,
  blocker,
  offset = 0,
}: {
  pour: Bounds
  blocker: Bounds
  offset?: number
}): boolean {
  const margin = OFFSET_MITER_LIMIT * offset + 1 / MANIFOLD_GEOMETRY_SCALE
  return (
    pour.minX <= blocker.maxX + margin &&
    pour.maxX >= blocker.minX - margin &&
    pour.minY <= blocker.maxY + margin &&
    pour.maxY >= blocker.minY - margin
  )
}

export class CopperPourPipelineSolver extends BasePipelineSolver<InputProblem> {
  pipelineDef = []
  constructor(public input: InputProblem) {
    super(input)
  }

  override getSolverName(): string {
    return "CopperPourPipelineSolver"
  }

  override getOutput(): PipelineOutput {
    if (!isManifoldGeometryInitialized()) {
      throw new Error(
        "Manifold geometry has not been initialized. Call initializeManifoldGeometry() before solving copper pours.",
      )
    }

    const brep_shapes_by_region: BRepShape[][] = this.input.regionsForPour.map(
      () => [],
    )
    const solvedRegions: Array<{
      layer: string
      connectivityKey: string
      bounds: Bounds
      pourMargin: number
      section: ReturnType<typeof subtractBlockersFromPour>
    }> = []
    const finalSections: ReturnType<typeof subtractBlockersFromPour>[] = []

    // Later regions have higher priority, matching declaration/draw order.
    for (
      let regionIndex = this.input.regionsForPour.length - 1;
      regionIndex >= 0;
      regionIndex--
    ) {
      const region = this.input.regionsForPour[regionIndex]!
      const boardPolygon = getBoardPolygon(region)
      const bounds = getBoundsFromPoints(boardPolygon)
      if (!bounds) continue

      const padsForLayer = this.input.pads.filter(
        (p) => p.layer === region.layer,
      )

      const pourMargins = {
        padMargin: region.padMargin,
        traceMargin: region.traceMargin,
        board_edge_margin: region.board_edge_margin,
        cutoutMargin: region.cutout_margin,
        use_thermal_reliefs: region.use_thermal_reliefs,
        thermal_relief_spoke_width: region.thermal_relief_spoke_width,
        thermal_relief_spoke_count: region.thermal_relief_spoke_count,
      }
      const marginOutline = region.boardEdgeOutline ?? region.outline
      const { polygonsToSubtract, obstaclePolygons } = processObstaclesForPour(
        padsForLayer,
        region.connectivityKey,
        pourMargins,
        marginOutline,
      )

      const pourMargin =
        region.pourMargin ?? Math.max(region.padMargin, region.traceMargin)
      const higherPriorityPourBlockers = solvedRegions
        .filter(
          (solvedRegion) =>
            solvedRegion.layer === region.layer &&
            solvedRegion.connectivityKey !== region.connectivityKey &&
            canOverlap({
              pour: bounds,
              blocker: solvedRegion.bounds,
              offset: Math.max(pourMargin, solvedRegion.pourMargin),
            }),
        )
        .map((solvedRegion) =>
          offsetCrossSection(
            solvedRegion.section,
            Math.max(pourMargin, solvedRegion.pourMargin),
          ),
        )

      const pourWithoutComponentObstacles = subtractBlockersFromPour(
        boardPolygon,
        polygonsToSubtract.filter((poly) => {
          const box = getBoundsFromPoints(poly)
          return !box || canOverlap({ pour: bounds, blocker: box })
        }),
      )
      const boardOutline = region.boardOutline ?? region.boardEdgeOutline
      const boardSection = boardOutline?.length
        ? subtractBlockersFromPour(
            boardOutline,
            processObstaclesForPour([], undefined, pourMargins, boardOutline)
              .polygonsToSubtract,
          )
        : undefined
      const clippedPour = boardSection
        ? intersectCrossSections(pourWithoutComponentObstacles, boardSection)
        : pourWithoutComponentObstacles

      const solidPour = removeTinyIslands(
        openCopper({
          section: subtractCrossSectionBlockers(
            clippedPour,
            higherPriorityPourBlockers,
          ),
          minFeatureWidth: region.minFeatureWidth,
        }),
      )
      const finalPour = region.crosshatch
        ? applyCrosshatch({
            solidPour,
            hatchPitch: region.crosshatchPitch,
            hatchWidth: region.crosshatchWidth,
            padsForLayer,
            connectivityKey: region.connectivityKey,
            obstaclePolygons,
            higherPriorityPourBlockers,
          })
        : solidPour
      finalSections[regionIndex] = finalPour
      solvedRegions.push({
        bounds,
        layer: region.layer,
        connectivityKey: region.connectivityKey,
        pourMargin,
        // Reserve the solid region so lower-priority nets cannot fill hatch openings.
        section: solidPour,
      })
    }

    const connectedSections = removeUnconnectedIslands(
      finalSections,
      this.input.regionsForPour,
      this.input.pads,
    )
    for (const [i, section] of connectedSections.entries()) {
      brep_shapes_by_region[i] = generateBRep(
        crossSectionToCopperPourIslands(section),
      )
    }
    for (const section of new Set([
      ...finalSections,
      ...connectedSections,
      ...solvedRegions.map((region) => region.section),
    ]))
      section.delete()

    return {
      brep_shapes: brep_shapes_by_region.flat(),
      brep_shapes_by_region,
    }
  }
}
