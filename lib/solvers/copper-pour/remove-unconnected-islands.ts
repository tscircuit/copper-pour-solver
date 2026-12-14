import Flatbush from "flatbush"
import type { InputPad, InputPourRegion } from "lib/types"
import { composeCrossSections } from "./manifold-geometry-adapter"
import {
  type CrossSection,
  getCrossSection,
  runManifoldOperation,
} from "./manifold-runtime"
import { toScaledManifoldPolygons } from "./polygon-ring"
import { processObstaclesForPour } from "./process-obstacles"

// The pour island is one component. Sharing an edge merges it into at least
// one anchor component; touching at only a corner leaves the count unchanged.
const sharesCopperEdge = (island: CrossSection, anchor: CrossSection) => {
  const anchorIslands = anchor.decompose()
  const joined = island.add(anchor)
  const joinedIslands = joined.decompose()
  try {
    return joinedIslands.length <= anchorIslands.length
  } finally {
    for (const part of anchorIslands) part.delete()
    for (const part of joinedIslands) part.delete()
    joined.delete()
  }
}

/** Retain copper connected to a pad/via/trace on its net and layer. */
export const removeUnconnectedIslands = (
  sections: CrossSection[],
  regions: InputPourRegion[],
  pads: InputPad[],
): CrossSection[] => {
  const result = [...sections]
  const groups = new Map<string, number[]>()
  for (const [i, region] of regions.entries()) {
    const key = JSON.stringify([region.layer, region.connectivityKey])
    const indices = groups.get(key) ?? []
    indices.push(i)
    groups.set(key, indices)
  }

  for (const indices of groups.values()) {
    if (indices.every((i) => regions[i]!.removeUnconnectedIslands === false))
      continue
    const region = regions[indices[0]!]!
    // Zero margins produce physical copper bodies, rather than clearance
    // envelopes. This covers every supported pad and trace shape.
    const { polygonsToSubtract } = processObstaclesForPour(
      pads.filter(
        (pad) =>
          pad.layer === region.layer &&
          pad.connectivityKey === region.connectivityKey,
      ),
      undefined,
      { padMargin: 0, traceMargin: 0 },
    )
    const anchorPolygons = toScaledManifoldPolygons(polygonsToSubtract)
    if (anchorPolygons.length === 0) {
      for (const i of indices) {
        if (regions[i]!.removeUnconnectedIslands !== false)
          result[i] = getCrossSection().square([0, 0])
      }
      continue
    }
    runManifoldOperation("removeUnconnectedIslands", anchorPolygons, () => {
      // Only neighboring pours need unioning. Every physical pad/trace is
      // already an anchor for each island it touches, including outside bridges.
      const combined =
        indices.length === 1
          ? sections[indices[0]!]!
          : composeCrossSections(indices.map((i) => sections[i]!))
      const islands = combined.decompose()
      const anchorSections: CrossSection[] = []
      try {
        // Bounds and polygons both use scaled board-world coordinates. Index the
        // individual physical shapes, not the bounds of the entire net's copper.
        const anchorIndex = new Flatbush(anchorPolygons.length)
        for (const polygon of anchorPolygons) {
          let minX = Infinity
          let minY = Infinity
          let maxX = -Infinity
          let maxY = -Infinity
          for (const [x, y] of polygon) {
            minX = Math.min(minX, x)
            minY = Math.min(minY, y)
            maxX = Math.max(maxX, x)
            maxY = Math.max(maxY, y)
          }
          anchorIndex.add(minX, minY, maxX, maxY)
        }
        anchorIndex.finish()
        const connected: CrossSection[] = []
        const disconnected: CrossSection[] = []
        for (const island of islands) {
          const { min, max } = island.bounds()
          const hasAnchor = anchorIndex.search(...min, ...max).some((i) => {
            anchorSections[i] ??= getCrossSection().ofPolygons(
              [anchorPolygons[i]!],
              "Positive",
            )
            const contact = island.intersect(anchorSections[i]!)
            try {
              return (
                !contact.isEmpty() ||
                sharesCopperEdge(island, anchorSections[i]!)
              )
            } finally {
              contact.delete()
            }
          })
          if (hasAnchor) connected.push(island)
          else disconnected.push(island)
        }
        if (disconnected.length === 0) return
        if (indices.length === 1) {
          result[indices[0]!] = composeCrossSections(connected)
          return
        }

        const discarded = composeCrossSections(disconnected)
        try {
          for (const i of indices) {
            // Opted-out pours still conduct to neighboring same-net pours.
            if (regions[i]!.removeUnconnectedIslands !== false)
              result[i] = sections[i]!.subtract(discarded)
          }
        } finally {
          discarded.delete()
        }
      } finally {
        for (const anchor of anchorSections) anchor?.delete()
        for (const island of islands) island.delete()
        if (indices.length > 1) combined.delete()
      }
    })
  }
  return result
}
