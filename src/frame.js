// Sample a few points in the final color buffer. Alpha is opaque even on a
// failed frame, so it must never count as light. No image is retained.
// A night yard is mostly near black, so the points reach the sky, the porch and the lawn.
export const points = [.08,.22,.4,.5,.6,.78,.92].flatMap(y=>[.12,.35,.5,.65,.88].map(x=>[x,y]))
export function hasColor(bytes) {
  return bytes.some((value,i)=>i%4!==3 && value>3)
}

export async function checkOutput(gpu){
  const texture=gpu.context.getCurrentTexture()
  const buffer=gpu.device.createBuffer({
    size:points.length*4,usage:GPUBufferUsage.COPY_DST|GPUBufferUsage.MAP_READ
  })
  try {
    const encoder=gpu.device.createCommandEncoder()
    for(const [i,[x,y]] of points.entries()){
      encoder.copyTextureToBuffer(
        {texture,origin:[Math.floor(x*texture.width),Math.floor(y*texture.height),0]},
        {buffer,offset:i*4},[1,1,1])
    }
    gpu.queue.submit([encoder.finish()])
    await buffer.mapAsync(GPUMapMode.READ)
    return hasColor(new Uint8Array(buffer.getMappedRange()))
  } finally {
    buffer.destroy()
  }
}
