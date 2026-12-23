import { expect, test } from "bun:test"
import type { Point } from "@tscircuit/math-utils"
import { CopperPourPipelineSolver } from "lib/index"
import type { InputProblem } from "lib/types"

test("extended same-net pad shifted along row interrupts clearance bridges", () => {
  const inputProblem: InputProblem = {
    regionsForPour: [
      {
        shape: "rect",
        layer: "top",
        bounds: { minX: -3, minY: -2, maxX: 3, maxY: 2 },
        connectivityKey: "net_gnd",
        padMargin: 0.25,
        traceMargin: 0.2,
        board_edge_margin: 0.2,
      },
    ],
    pads: [
      {
        shape: "pill",
        padId: "sig_pin_1",
        pcbComponentId: "qfn_u1",
        connectivityKey: "net_sig1",
        layer: "top",
        isSmtPad: true,
        x: -2,
        y: -0.375,
        width: 0.28,
        height: 0.8,
        radius: 0.14,
        ccwRotation: 270,
      },
      {
        shape: "pill",
        padId: "gnd_pin_2_extended",
        pcbComponentId: "qfn_u1",
        connectivityKey: "net_gnd",
        layer: "top",
        isSmtPad: true,
        x: -1.6,
        y: 0,
        width: 0.28,
        height: 1.4,
        radius: 0.14,
        ccwRotation: 270,
      },
      {
        shape: "pill",
        padId: "sig_pin_3",
        pcbComponentId: "qfn_u1",
        connectivityKey: "net_sig2",
        layer: "top",
        isSmtPad: true,
        x: -2,
        y: 0.375,
        width: 0.28,
        height: 0.8,
        radius: 0.14,
        ccwRotation: 270,
      },
    ],
  }

  const { brep_shapes } = new CopperPourPipelineSolver(inputProblem).getOutput()
  expect(brep_shapes).toHaveLength(1)

  const probe: Point = { x: -1.38, y: 0 }
  let insideAnyHole = false
  for (const ring of brep_shapes[0]!.inner_rings) {
    let insideRing = false
    for (
      let i = 0, j = ring.vertices.length - 1;
      i < ring.vertices.length;
      j = i++
    ) {
      const a = ring.vertices[i]!
      const b = ring.vertices[j]!
      if (
        a.y > probe.y !== b.y > probe.y &&
        probe.x < ((b.x - a.x) * (probe.y - a.y)) / (b.y - a.y) + a.x
      ) {
        insideRing = !insideRing
      }
    }
    if (insideRing) {
      insideAnyHole = true
      break
    }
  }

  expect(insideAnyHole).toBe(false)
})

test("bridging tolerates quantized rotated pad coordinates and 0/180 degree wraparound", () => {
  const rotation = 37.25
  const radians = (rotation * Math.PI) / 180
  const cos = Math.cos(radians)
  const sin = Math.sin(radians)
  const quantizedY = [-0.25, 0.25].map((localY) => ({
    x: Math.round((-localY * sin - 1) * 1e4) / 1e4,
    y: Math.round(localY * cos * 1e4) / 1e4,
  }))

  const rotatedInput: InputProblem = {
    regionsForPour: [
      {
        shape: "rect",
        layer: "top",
        bounds: { minX: -3, minY: -2, maxX: 3, maxY: 2 },
        connectivityKey: "net_gnd",
        padMargin: 0.25,
        traceMargin: 0.2,
        board_edge_margin: 0.2,
      },
    ],
    pads: [
      {
        shape: "pill",
        padId: "rot_pin_1",
        pcbComponentId: "rot_u1",
        connectivityKey: "net_sig1",
        layer: "top",
        isSmtPad: true,
        x: quantizedY[0]!.x,
        y: quantizedY[0]!.y,
        width: 0.28,
        height: 0.8,
        radius: 0.14,
        ccwRotation: 270 + rotation,
      },
      {
        shape: "pill",
        padId: "rot_pin_2",
        pcbComponentId: "rot_u1",
        connectivityKey: "net_sig2",
        layer: "top",
        isSmtPad: true,
        x: quantizedY[1]!.x,
        y: quantizedY[1]!.y,
        width: 0.2801,
        height: 0.7999,
        radius: 0.1401,
        ccwRotation: 270 + rotation,
      },
      {
        shape: "pill",
        padId: "wrap_pin_1",
        pcbComponentId: "wrap_u1",
        connectivityKey: "net_sig3",
        layer: "top",
        isSmtPad: true,
        x: 1,
        y: -0.25,
        width: 0.28,
        height: 0.8,
        radius: 0.14,
        ccwRotation: 90,
      },
      {
        shape: "pill",
        padId: "wrap_pin_2",
        pcbComponentId: "wrap_u1",
        connectivityKey: "net_sig4",
        layer: "top",
        isSmtPad: true,
        x: 1,
        y: 0.25,
        width: 0.28,
        height: 0.8,
        radius: 0.14,
        ccwRotation: -90 - 1e-12,
      },
    ],
  }

  const { brep_shapes } = new CopperPourPipelineSolver(rotatedInput).getOutput()
  expect(brep_shapes).toHaveLength(1)
  expect(brep_shapes[0]!.inner_rings).toHaveLength(2)

  const rotatedVoid = brep_shapes[0]!.inner_rings.find((ring) =>
    ring.vertices.some((point) => point.x < 0),
  )!
  const wrapVoid = brep_shapes[0]!.inner_rings.find((ring) =>
    ring.vertices.some((point) => point.x > 0),
  )!
  expect(rotatedVoid).toBeDefined()
  expect(wrapVoid).toBeDefined()

  const rotatedCrossings: number[] = []
  for (let i = 0; i < rotatedVoid.vertices.length; i++) {
    const rawStart = rotatedVoid.vertices[i]!
    const rawEnd = rotatedVoid.vertices[(i + 1) % rotatedVoid.vertices.length]!
    const startLocal = {
      x: (rawStart.x + 1) * cos + rawStart.y * sin - 1,
      y: -(rawStart.x + 1) * sin + rawStart.y * cos,
    }
    const endLocal = {
      x: (rawEnd.x + 1) * cos + rawEnd.y * sin - 1,
      y: -(rawEnd.x + 1) * sin + rawEnd.y * cos,
    }
    if (startLocal.y > 0 !== endLocal.y > 0) {
      rotatedCrossings.push(
        startLocal.x -
          (startLocal.y * (endLocal.x - startLocal.x)) /
            (endLocal.y - startLocal.y),
      )
    }
  }
  expect(Math.max(...rotatedCrossings)).toBeCloseTo(-0.35, 2)
  expect(Math.min(...rotatedCrossings)).toBeCloseTo(-1.65, 2)

  const wrapCrossings: number[] = []
  for (let i = 0; i < wrapVoid.vertices.length; i++) {
    const startPt = wrapVoid.vertices[i]!
    const endPt = wrapVoid.vertices[(i + 1) % wrapVoid.vertices.length]!
    if (startPt.y > 0 !== endPt.y > 0) {
      wrapCrossings.push(
        startPt.x - (startPt.y * (endPt.x - startPt.x)) / (endPt.y - startPt.y),
      )
    }
  }
  expect(Math.max(...wrapCrossings)).toBeCloseTo(1.65, 2)
  expect(Math.min(...wrapCrossings)).toBeCloseTo(0.35, 2)
})
