import type { InputPillPad } from "lib/types"
import { getPillAxisRotation, rotatedBoxToPolygon } from "./polygon-primitives"
import type { PolygonRing } from "./polygon-ring"

type FootprintAxisKey = string

const AXIS_BUCKET_SCALE = 1_000
const ROW_GEOMETRY_TOLERANCE_MM = 5e-4

export const bridgePillPadClearances = (
  pads: InputPillPad[],
  pourConnectivityKey: string,
  margin: number,
): PolygonRing[] => {
  const rowsByFootprintAndAxis = new Map<
    FootprintAxisKey,
    { axis: number; pads: InputPillPad[] }
  >()
  for (const pad of pads) {
    if (!pad.isSmtPad || !pad.pcbComponentId) continue
    const rotation = getPillAxisRotation(pad.width, pad.height, pad.ccwRotation)
    const wrappedRotation = ((rotation % 180) + 180) % 180
    const axisBucket =
      Math.round(wrappedRotation * AXIS_BUCKET_SCALE) %
      (180 * AXIS_BUCKET_SCALE)
    const axis = axisBucket === 0 ? 0 : wrappedRotation
    const key: FootprintAxisKey = `${axisBucket}:${pad.pcbComponentId}`
    const group = rowsByFootprintAndAxis.get(key) ?? { axis, pads: [] }
    group.pads.push(pad)
    rowsByFootprintAndAxis.set(key, group)
  }

  const bridges: PolygonRing[] = []
  for (const { axis, pads: alignedPads } of rowsByFootprintAndAxis.values()) {
    const angle = (axis * Math.PI) / 180
    const cos = Math.cos(angle)
    const sin = Math.sin(angle)
    const orderedPads = alignedPads
      .map((pad) => ({
        pad,
        along: pad.x * cos + pad.y * sin,
        across: -pad.x * sin + pad.y * cos,
      }))
      .sort((a, b) => a.across - b.across)

    for (const [index, current] of orderedPads.entries()) {
      const { pad } = current
      const length = Math.max(pad.width, pad.height)
      if (
        pad.connectivityKey === pourConnectivityKey ||
        length <= 2 * pad.radius
      ) {
        continue
      }

      const clearanceDiameter = 2 * (pad.radius + margin)
      const currentBridgeHalfSpan = length / 2 + margin
      for (let next = index + 1; next < orderedPads.length; next++) {
        const candidate = orderedPads[next]!
        const pitch = candidate.across - current.across
        if (pitch >= clearanceDiameter) break
        const neighbor = candidate.pad
        const neighborLength = Math.max(neighbor.width, neighbor.height)
        const alongDelta = Math.abs(candidate.along - current.along)
        const neighborHalfSpan =
          neighborLength / 2 +
          (neighbor.connectivityKey === pourConnectivityKey ? 0 : margin)
        if (alongDelta >= currentBridgeHalfSpan + neighborHalfSpan) {
          continue
        }

        // Any pad overlapping the row's along-corridor interrupts adjacent
        // bridging, even when shifted or extended inward toward a center pad.
        if (
          alongDelta <= ROW_GEOMETRY_TOLERANCE_MM &&
          neighbor.connectivityKey !== pourConnectivityKey &&
          Math.abs(neighbor.radius - pad.radius) <= ROW_GEOMETRY_TOLERANCE_MM &&
          Math.abs(neighborLength - length) <= ROW_GEOMETRY_TOLERANCE_MM &&
          pitch > 2 * Math.max(pad.radius, neighbor.radius)
        ) {
          // Together with the two capsules, this rectangle forms their convex
          // hull. The added area removes the teeth at the overlapping end caps.
          bridges.push(
            rotatedBoxToPolygon(
              { x: (pad.x + neighbor.x) / 2, y: (pad.y + neighbor.y) / 2 },
              Math.min(length, neighborLength) + 2 * margin,
              pitch,
              axis,
            ),
          )
        }
        break
      }
    }
  }

  return bridges
}
