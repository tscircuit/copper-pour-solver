import type { Point } from "@tscircuit/math-utils"
import type { PolygonRing } from "./polygon-ring"

export const getPolygonThermalReliefCenter = (polygon: PolygonRing): Point => {
  const xs = polygon.map((point) => point.x)
  const ys = polygon.map((point) => point.y)
  const bboxCenter = {
    x: (Math.min(...xs) + Math.max(...xs)) / 2,
    y: (Math.min(...ys) + Math.max(...ys)) / 2,
  }
  const uniqueYs = [...new Set(ys)].sort((a, b) => a - b)
  const candidates: Point[] = [bboxCenter]
  for (let yi = 0; yi + 1 < uniqueYs.length; yi++) {
    const yLow = uniqueYs[yi] ?? 0
    const yHigh = uniqueYs[yi + 1] ?? 0
    if (yHigh - yLow <= 1e-9) continue
    const scanY = (yLow + yHigh) / 2
    const crossings: number[] = []
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]
      const b = polygon[(i + 1) % polygon.length]
      if (!a || !b || a.y > scanY === b.y > scanY) continue
      const dy = b.y - a.y
      if (Math.abs(dy) > 1e-12) {
        crossings.push(a.x + ((scanY - a.y) * (b.x - a.x)) / dy)
      }
    }
    crossings.sort((a, b) => a - b)
    for (let xi = 0; xi + 1 < crossings.length; xi += 2) {
      candidates.push({
        x: ((crossings[xi] ?? 0) + (crossings[xi + 1] ?? 0)) / 2,
        y: scanY,
      })
    }
  }
  let bestCenter = polygon[0] ?? bboxCenter
  let bestClearance = -1
  for (let ci = 0; ci < candidates.length; ci++) {
    const candidate = candidates[ci] ?? bboxCenter
    let inside = false
    let edgeClearance = Number.POSITIVE_INFINITY
    for (let i = 0; i < polygon.length; i++) {
      const a = polygon[i]
      const b = polygon[(i + 1) % polygon.length]
      if (!a || !b) continue
      const dy = b.y - a.y
      if (
        a.y > candidate.y !== b.y > candidate.y &&
        Math.abs(dy) > 1e-12 &&
        candidate.x < ((b.x - a.x) * (candidate.y - a.y)) / dy + a.x
      ) {
        inside = !inside
      }
      const dx = b.x - a.x
      const lenSq = dx * dx + dy * dy
      const projection =
        lenSq > 1e-12
          ? Math.max(
              0,
              Math.min(
                1,
                ((candidate.x - a.x) * dx + (candidate.y - a.y) * dy) / lenSq,
              ),
            )
          : 0
      edgeClearance = Math.min(
        edgeClearance,
        Math.hypot(
          candidate.x - (a.x + projection * dx),
          candidate.y - (a.y + projection * dy),
        ),
      )
    }
    if (!inside || edgeClearance <= 1e-6) continue
    if (ci === 0) return candidate
    if (edgeClearance > bestClearance) {
      bestClearance = edgeClearance
      bestCenter = candidate
    }
  }
  return bestCenter
}
