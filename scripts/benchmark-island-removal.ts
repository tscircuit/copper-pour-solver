import { resolve } from "node:path"
import type { AnyCircuitElement } from "circuit-json"
import type { InputPad, InputProblem } from "../lib/types"

// Run this script against a checkout before/after the fix using the same Bun
// version and dependencies. Conversion and WASM startup are outside the timer.
const checkout = resolve(process.argv[2] ?? ".")
const samples = Number(process.argv[3] ?? 7)
const api: typeof import("../lib") = await import(`${checkout}/lib/index.ts`)
await api.initializeManifoldGeometry()

const stm32 = (await Bun.file(
  new URL(
    "../tests/assets/tsci_AnasSarkiz.STM32F746G-DISCO.circuit.json",
    import.meta.url,
  ),
).json()) as AnyCircuitElement[]
const rp2040 = (await Bun.file(
  new URL(
    "../tests/repro04-rp2040-motor-controller/rp2040-motor-controller.circuit.json",
    import.meta.url,
  ),
).json()) as AnyCircuitElement[]

const fragmented: InputProblem = {
  regionsForPour: [
    {
      shape: "rect",
      layer: "top",
      connectivityKey: "GND",
      bounds: { minX: 0, minY: 0, maxX: 40, maxY: 40 },
      padMargin: 0.2,
      traceMargin: 0.2,
    },
  ],
  pads: [],
}
for (let cell = 1; cell < 20; cell++) {
  const divider: InputPad = {
    shape: "trace",
    padId: `vertical-${cell}`,
    layer: "top",
    connectivityKey: "SIGNAL",
    width: 0.1,
    segments: [
      { x: cell * 2, y: -1 },
      { x: cell * 2, y: 41 },
    ],
  }
  fragmented.pads.push(divider, {
    ...divider,
    padId: `horizontal-${cell}`,
    segments: [
      { x: -1, y: cell * 2 },
      { x: 41, y: cell * 2 },
    ],
  })
}
for (let x = 0; x < 20; x++) {
  for (let y = 0; y < 20; y++) {
    if ((x + y) % 4 !== 0) continue
    fragmented.pads.push({
      shape: "circle",
      padId: `ground-${x}-${y}`,
      connectivityKey: "GND",
      layer: "top",
      x: x * 2 + 1,
      y: y * 2 + 1,
      radius: 0.12,
    })
  }
}
const cases: Array<{ name: string; input: InputProblem }> = [
  ...(["top", "bottom"] as const).map((layer) => ({
    name: `stm32_${layer}`,
    input: api.convertCircuitJsonToInputProblem(stm32, {
      layer,
      source_net_name: "GND",
      pad_margin: 0.2,
      trace_margin: 0.2,
    }),
  })),
  {
    name: "rp2040_top",
    input: api.convertCircuitJsonToInputProblem(rp2040, {
      layer: "top",
      source_net_name: "GND",
      pad_margin: 0.2,
      trace_margin: 0.2,
      board_edge_margin: 0.3,
    }),
  },
  { name: "400_islands", input: fragmented },
  {
    name: "400_islands_crosshatched",
    input: {
      ...fragmented,
      regionsForPour: fragmented.regionsForPour.map((region) => ({
        ...region,
        crosshatch: true,
        crosshatchPitch: 0.5,
        crosshatchWidth: 0.15,
      })),
    },
  },
]

for (const { name, input } of cases) {
  const solve = () => new api.CopperPourPipelineSolver(input).getOutput()
  for (let warmup = 0; warmup < 2; warmup++) solve()
  const times: number[] = []
  let output = solve()
  for (let sample = 0; sample < samples; sample++) {
    const start = performance.now()
    output = solve()
    times.push(performance.now() - start)
  }
  times.sort((a, b) => a - b)
  console.log(
    JSON.stringify({
      name,
      pads: input.pads.length,
      samples,
      median_ms: Number(times[Math.floor(times.length / 2)]!.toFixed(3)),
      min_ms: Number(times[0]!.toFixed(3)),
      max_ms: Number(times.at(-1)!.toFixed(3)),
      islands: output.brep_shapes.length,
    }),
  )
}
