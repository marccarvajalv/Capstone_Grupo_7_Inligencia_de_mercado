export type Point2D = { x: number; y: number }

export type LimbSegmentGeometry = {
  proximal: Point2D
  distal: Point2D
  length: number
  ux: number
  uy: number
  px: number
  py: number
}

export type BlueBandDetection = {
  detected: boolean
  positionRatio: number | null
  startRatio: number | null
  endRatio: number | null
  center: Point2D | null
  confidence: number
  bluePixelRatio: number
}

function rgbToHsv(r: number, g: number, b: number) {
  const rn = r / 255
  const gn = g / 255
  const bn = b / 255
  const max = Math.max(rn, gn, bn)
  const min = Math.min(rn, gn, bn)
  const d = max - min

  let h = 0
  if (d !== 0) {
    if (max === rn) h = 60 * (((gn - bn) / d) % 6)
    else if (max === gn) h = 60 * ((bn - rn) / d + 2)
    else h = 60 * ((rn - gn) / d + 4)
  }
  if (h < 0) h += 360
  const s = max === 0 ? 0 : d / max
  return { h, s, v: max }
}

/**
 * Detector cromático deliberadamente acotado al prototipo físico azul de Hytro.
 * Busca píxeles azul/azul-marino únicamente dentro de una cápsula alrededor del
 * segmento anatómico proximal→distal entregado por MediaPipe.
 *
 * No pretende sustituir al detector general (YOLO). Su objetivo es demostrar el
 * flujo completo del MVP con el cuff físico disponible mientras el modelo general
 * sigue en entrenamiento.
 */
export function detectBlueBandOnSegment(
  canvas: HTMLCanvasElement,
  geometry: LimbSegmentGeometry,
): BlueBandDetection {
  const ctx = canvas.getContext('2d', { willReadFrequently: true })
  if (!ctx || geometry.length <= 0) {
    return { detected: false, positionRatio: null, startRatio: null, endRatio: null, center: null, confidence: 0, bluePixelRatio: 0 }
  }

  const { proximal, distal, length, ux, uy, px, py } = geometry
  // Ancho suficientemente grande para cubrir el brazo y el broche sin analizar toda la imagen.
  const roiHalfWidth = Math.max(24, length * 0.30)
  const pad = roiHalfWidth + 4
  const minX = Math.max(0, Math.floor(Math.min(proximal.x, distal.x) - pad))
  const maxX = Math.min(canvas.width - 1, Math.ceil(Math.max(proximal.x, distal.x) + pad))
  const minY = Math.max(0, Math.floor(Math.min(proximal.y, distal.y) - pad))
  const maxY = Math.min(canvas.height - 1, Math.ceil(Math.max(proximal.y, distal.y) + pad))
  const cropWidth = Math.max(1, maxX - minX + 1)
  const cropHeight = Math.max(1, maxY - minY + 1)
  const image = ctx.getImageData(minX, minY, cropWidth, cropHeight)

  const bins = 64
  const histogram = new Float32Array(bins)
  const xSum = new Float64Array(bins)
  const ySum = new Float64Array(bins)
  const weightSum = new Float64Array(bins)
  let blueSamples = 0
  let roiSamples = 0

  // Mantiene el análisis liviano incluso si la cámara entrega 4K.
  const step = Math.max(1, Math.round(Math.max(cropWidth, cropHeight) / 420))

  for (let cy = 0; cy < cropHeight; cy += step) {
    const y = minY + cy
    for (let cx = 0; cx < cropWidth; cx += step) {
      const x = minX + cx
      const vx = x - proximal.x
      const vy = y - proximal.y
      const along = vx * ux + vy * uy
      const t = along / length
      // Banda ligeramente fuera del segmento sigue siendo visible cerca de hombro/codo.
      if (t < -0.04 || t > 1.06) continue
      const perpendicular = Math.abs(vx * px + vy * py)
      if (perpendicular > roiHalfWidth) continue
      roiSamples += 1

      const index = (cy * cropWidth + cx) * 4
      const r = image.data[index]
      const g = image.data[index + 1]
      const b = image.data[index + 2]
      const { h, s, v } = rgbToHsv(r, g, b)

      // Azul real y azul marino del cuff. Se exige saturación para no confundir piel/sombras grises.
      const isBlue = h >= 190 && h <= 255 && s >= 0.34 && v >= 0.12
      // Filtro adicional sencillo: canal azul debe dominar al rojo.
      const blueDominance = b - r
      if (!isBlue || blueDominance < 12) continue

      blueSamples += 1
      const clampedT = Math.min(0.999999, Math.max(0, t))
      const bin = Math.min(bins - 1, Math.floor(clampedT * bins))
      const weight = 0.45 + s * 0.35 + Math.min(1, Math.max(0, blueDominance / 120)) * 0.20
      histogram[bin] += weight
      xSum[bin] += x * weight
      ySum[bin] += y * weight
      weightSum[bin] += weight
    }
  }

  if (!roiSamples) {
    return { detected: false, positionRatio: null, startRatio: null, endRatio: null, center: null, confidence: 0, bluePixelRatio: 0 }
  }

  const bluePixelRatio = blueSamples / roiSamples
  // Suavizado para favorecer una franja real en vez de un píxel aislado.
  const smooth = new Float32Array(bins)
  for (let i = 0; i < bins; i += 1) {
    smooth[i] = (histogram[i - 1] ?? 0) * 0.25 + histogram[i] * 0.5 + (histogram[i + 1] ?? 0) * 0.25
  }

  let peak = 0
  let peakBin = -1
  for (let i = 0; i < bins; i += 1) {
    if (smooth[i] > peak) {
      peak = smooth[i]
      peakBin = i
    }
  }

  // Umbral relativo al muestreo: suficiente azul agrupado para ser compatible con una correa.
  const minBlueRatio = 0.0035
  const minPeak = Math.max(3.2, Math.sqrt(roiSamples) * 0.16)
  if (peakBin < 0 || bluePixelRatio < minBlueRatio || peak < minPeak) {
    return {
      detected: false,
      positionRatio: null,
      startRatio: null,
      endRatio: null,
      center: null,
      confidence: Math.min(0.49, bluePixelRatio / minBlueRatio * 0.45),
      bluePixelRatio,
    }
  }

  // Agrupa los bins vecinos que pertenecen a la misma franja azul.
  const clusterThreshold = peak * 0.34
  let left = peakBin
  let right = peakBin
  while (left > 0 && smooth[left - 1] >= clusterThreshold) left -= 1
  while (right < bins - 1 && smooth[right + 1] >= clusterThreshold) right += 1

  let totalWeight = 0
  let weightedT = 0
  let weightedX = 0
  let weightedY = 0
  for (let i = left; i <= right; i += 1) {
    const w = weightSum[i]
    if (!w) continue
    const t = (i + 0.5) / bins
    totalWeight += w
    weightedT += t * w
    weightedX += xSum[i]
    weightedY += ySum[i]
  }

  if (!totalWeight) {
    return { detected: false, positionRatio: null, startRatio: null, endRatio: null, center: null, confidence: 0, bluePixelRatio }
  }

  const positionRatio = weightedT / totalWeight
  // Bordes aproximados de la franja azul proyectados sobre el segmento anatómico.
  // Esto permite validar la banda completa y no solo su centro.
  const startRatio = Math.max(0, left / bins)
  const endRatio = Math.min(1, (right + 1) / bins)
  const center = { x: weightedX / totalWeight, y: weightedY / totalWeight }
  const ratioScore = Math.min(1, bluePixelRatio / 0.025)
  const peakScore = Math.min(1, peak / Math.max(minPeak * 3.0, 1))
  const confidence = Math.min(0.99, 0.52 + ratioScore * 0.25 + peakScore * 0.22)

  return { detected: true, positionRatio, startRatio, endRatio, center, confidence, bluePixelRatio }
}
