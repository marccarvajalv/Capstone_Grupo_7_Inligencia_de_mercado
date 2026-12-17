import {
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision'

export type PoseLandmark = NormalizedLandmark & { presence?: number }

export type PoseDetection = {
  landmarks: PoseLandmark[]
  worldLandmarks?: PoseLandmark[]
}

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm'
const POSE_MODEL =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_full/float16/1/pose_landmarker_full.task'

let poseLandmarkerPromise: Promise<PoseLandmarker> | null = null

async function getPoseLandmarker() {
  if (!poseLandmarkerPromise) {
    poseLandmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks(WASM_CDN)
      return PoseLandmarker.createFromOptions(vision, {
        baseOptions: {
          modelAssetPath: POSE_MODEL,
          delegate: 'CPU',
        },
        runningMode: 'IMAGE',
        numPoses: 1,
        minPoseDetectionConfidence: 0.65,
        minPosePresenceConfidence: 0.65,
        minTrackingConfidence: 0.65,
        outputSegmentationMasks: false,
      })
    })()
  }
  return poseLandmarkerPromise
}

export async function detectPoseFromCanvas(canvas: HTMLCanvasElement): Promise<PoseDetection | null> {
  const detector = await getPoseLandmarker()
  const result = detector.detect(canvas)
  const landmarks = result?.landmarks?.[0] as PoseLandmark[] | undefined
  if (!landmarks?.length) return null
  return {
    landmarks,
    worldLandmarks: result?.worldLandmarks?.[0] as PoseLandmark[] | undefined,
  }
}

export function resetPoseLandmarker() {
  poseLandmarkerPromise = null
}
