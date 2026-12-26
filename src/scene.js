import { site } from './yard.js'

const origin = [0, 0, 0]
const up = [0, 0, 1]
let yard

export function getYard() {
  return yard ??= site()
}

// Load the detailed renderer only on compatible devices. The lightweight
// renderer uses the same geometry and local coordinate system.
export async function createScene(canvas) {
  if (!navigator.gpu) throw new Error('WebGPU unavailable')
  const { TwField } = await import('./tw/surface.js')
  const objects = getYard()
  // Keep the complete yard in the shadow pass, including objects behind the eye.
  const field = new TwField(canvas, objects.trees, objects(origin, origin, up))
  try {
    await field.init()
  } catch (error) {
    field.close()
    throw error
  }
  return {
    render({ eye, target, fov, s, wind }) {
      field.render({ eye, target, fov, s, wind: wind ?? s.wind, list: field.list, origin, up })
    },
    hasColor: () => field.hasColor(),
    close() {
      field.close()
    }
  }
}
