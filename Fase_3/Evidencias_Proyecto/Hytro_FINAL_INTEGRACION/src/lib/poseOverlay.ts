import { DrawingUtils, PoseLandmarker, type NormalizedLandmark } from '@mediapipe/tasks-vision'

export type OverlayStyle = {
  formOk: boolean
  phase: 'down' | 'up' | 'unknown'
  mirrored: boolean
}

/**
 * Draw MediaPipe pose landmarks + connectors on a canvas matching the video.
 */
export function drawPoseOverlay(
  canvas: HTMLCanvasElement,
  video: HTMLVideoElement,
  landmarks: NormalizedLandmark[] | null,
  style: OverlayStyle,
) {
  const w = video.clientWidth || video.videoWidth
  const h = video.clientHeight || video.videoHeight
  if (!w || !h) return

  if (canvas.width !== w || canvas.height !== h) {
    canvas.width = w
    canvas.height = h
  }

  const ctx = canvas.getContext('2d')
  if (!ctx) return
  ctx.clearRect(0, 0, w, h)

  if (!landmarks?.length) return

  // Mirror landmarks to match CSS scaleX(-1) on front camera.
  const pts = style.mirrored
    ? landmarks.map((p) => ({ ...p, x: 1 - p.x }))
    : landmarks

  const color = style.formOk
    ? style.phase === 'down'
      ? '#00D4FF'
      : style.phase === 'up'
        ? '#00E676'
        : '#00E676'
    : '#FF4B4B'

  const drawingUtils = new DrawingUtils(ctx)
  drawingUtils.drawConnectors(pts, PoseLandmarker.POSE_CONNECTIONS, {
    color,
    lineWidth: 3,
  })
  drawingUtils.drawLandmarks(pts, {
    color: '#FFFFFF',
    fillColor: color,
    lineWidth: 1,
    radius: (data) => {
      const i = typeof data.index === 'number' ? data.index : 0
      // Emphasize wrists / elbows / shoulders / hips / ankles
      const key = new Set([11, 12, 13, 14, 15, 16, 23, 24, 25, 26, 27, 28])
      return key.has(i) ? 6 : 3
    },
  })

  // Labels on key joints
  const labels: [number, string][] = [
    [11, 'L·sh'],
    [12, 'R·sh'],
    [13, 'L·elb'],
    [14, 'R·elb'],
    [15, 'L·wri'],
    [16, 'R·wri'],
    [23, 'L·hip'],
    [24, 'R·hip'],
  ]
  ctx.font = 'bold 11px sans-serif'
  ctx.fillStyle = color
  ctx.strokeStyle = 'rgba(0,0,0,0.7)'
  ctx.lineWidth = 3
  for (const [idx, text] of labels) {
    const p = pts[idx]
    if (!p || (p.visibility ?? 1) < 0.35) continue
    const x = p.x * w
    const y = p.y * h
    ctx.strokeText(text, x + 8, y - 6)
    ctx.fillText(text, x + 8, y - 6)
  }
}
