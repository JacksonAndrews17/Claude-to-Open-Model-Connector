/** Looks at the graphics chip before a large download is offered. It takes well under a second. */
export interface Graphics {
  /** What the larger model needs: half-precision numbers and large buffers. */
  fits: boolean;
  /** Billions of multiply-and-adds a second, and gigabytes of its own memory copied a second. */
  sums: number; copies: number;
}
const GB = 2 ** 30, CALLS = 4096, ROUNDS = 2048;
const WORK = `enable f16;
@group(0) @binding(0) var<storage, read_write> out: array<vec4<f16>>;
@compute @workgroup_size(64) fn main(@builtin(global_invocation_id) id: vec3<u32>) {
  var a = vec4<f16>(f16(id.x % 7u), 1.0h, 2.0h, 3.0h) * 0.1h; var b = a.wzyx; let k = vec4<f16>(0.5h);
  for (var i = 0u; i < ${ROUNDS / 2}u; i++) { a = fma(b, k, a * k); b = fma(a, k, b * k); }
  out[id.x] = a + b;
}`;
export async function graphics(): Promise<Graphics | undefined> {
  const chip = await navigator.gpu?.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null);
  if (!chip) return undefined;
  const none = { fits: false, sums: 0, copies: 0 };
  if (!chip.features.has('shader-f16') || chip.info?.isFallbackAdapter || chip.limits.maxBufferSize < GB || chip.limits.maxStorageBufferBindingSize < GB) return none;
  const device = await chip.requestDevice({ requiredFeatures: ['shader-f16'] }).catch(() => null);
  if (!device) return none;
  try {
    const out = device.createBuffer({ size: CALLS * 64 * 8, usage: GPUBufferUsage.STORAGE }), size = 128 * 2 ** 20, [a, b] = [0, 1].map(() => device.createBuffer({ size, usage: GPUBufferUsage.COPY_SRC | GPUBufferUsage.COPY_DST })) as [GPUBuffer, GPUBuffer];
    const pipeline = await device.createComputePipelineAsync({ layout: 'auto', compute: { module: device.createShaderModule({ code: WORK }) } }), group = device.createBindGroup({ layout: pipeline.getBindGroupLayout(0), entries: [{ binding: 0, resource: { buffer: out } }] });
    const time = async (fill: (e: GPUCommandEncoder) => void) => { const e = device.createCommandEncoder(); fill(e); const t = performance.now(); device.queue.submit([e.finish()]); await device.queue.onSubmittedWorkDone(); return (performance.now() - t) / 1000 };
    const sums = (times: number) => time(e => { const p = e.beginComputePass(); p.setPipeline(pipeline); p.setBindGroup(0, group); for (let i = 0; i < times; i++) p.dispatchWorkgroups(CALLS); p.end() });
    const copies = (times: number) => time(e => { for (let i = 0; i < times; i++) e.copyBufferToBuffer(i % 2 ? a : b, 0, i % 2 ? b : a, 0, size) });
    // The first round wakes the chip up. A slow chip is known after it, and a quick one gets enough work to be measured.
    const first = await sums(1) + await copies(1), times = first > .5 ? 1 : 8;
    const s = await sums(times), c = await copies(times);
    return { fits: true, sums: times * CALLS * 64 * ROUNDS * 4 / s / 1e9, copies: times * size / c / 1e9 };
  } catch { return none } finally { device.destroy() }
}
