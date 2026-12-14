import type { InputPad, InputPourRegion } from "lib/types"
import {
  composeCrossSections,
  crossSectionFromPolygons,
  intersectCrossSections,
} from "./manifold-geometry-adapter"
import type { CrossSection } from "./manifold-runtime"
import { processObstaclesForPour } from "./process-obstacles"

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
    const anchors = crossSectionFromPolygons(polygonsToSubtract)
    // Union before decomposing so adjacent/overlapping same-net regions and
    // physical traces can carry a connection through multiple pour islands.
    const combined = composeCrossSections([
      anchors,
      ...indices.map((i) => sections[i]!),
    ])
    const islands = combined.decompose()
    const connected: CrossSection[] = []
    try {
      for (const island of islands) {
        const contact = intersectCrossSections(island, anchors)
        try {
          if (!contact.isEmpty()) connected.push(island)
        } finally {
          contact.delete()
        }
      }
      const retained = composeCrossSections(connected)
      try {
        for (const i of indices) {
          // Opted-out pours still conduct to neighboring same-net pours.
          if (regions[i]!.removeUnconnectedIslands !== false)
            result[i] = intersectCrossSections(sections[i]!, retained)
        }
      } finally {
        retained.delete()
      }
    } finally {
      for (const island of islands) island.delete()
      combined.delete()
      anchors.delete()
    }
  }
  return result
}
