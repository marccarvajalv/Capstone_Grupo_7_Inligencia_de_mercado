import {
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision'

export type GuidedExerciseId = 'pushup' | 'squat' | 'lunge' | 'plank'
export type GuidedPhase = 'up' | 'down' | 'hold' | 'unknown'
export type GuidedOrientation = 'front' | 'side' | 'diagonal' | 'unknown'
export type GuidedFeedback =
  | 'ready'
  | 'no_pose'
  | 'adjust_frame'
  | 'go_deeper'
  | 'keep_body_straight'
  | 'good_rep'
  | 'good_hold'

export interface GuidedFrameResult {
  exercise: GuidedExerciseId
  poseDetected: boolean
  ready: boolean
  formOk: boolean
  phase: GuidedPhase
  reps: number
  invalidReps: number
  countedThisFrame: boolean
  invalidThisFrame: boolean
  feedback: GuidedFeedback
  techniqueScore: number
  landmarks: NormalizedLandmark[] | null
  orientation: GuidedOrientation
}

type Landmark = NormalizedLandmark

const WASM_CDN = 'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm'
const MODEL_CDN =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

function angleDeg(a: Landmark, b: Landmark, c: Landmark): number {
  const abx = a.x - b.x
  const aby = a.y - b.y
  const cbx = c.x - b.x
  const cby = c.y - b.y
  const dot = abx * cbx + aby * cby
  const mag = Math.hypot(abx, aby) * Math.hypot(cbx, cby)
  if (mag < 1e-6) return 180
  const cos = Math.min(1, Math.max(-1, dot / mag))
  return (Math.acos(cos) * 180) / Math.PI
}

function visible(points: Landmark[], min = 0.35) {
  return points.every((p) => (p?.visibility ?? 0) >= min)
}

function avg(a: number, b: number) {
  return (a + b) / 2
}

function landmarkScore(points: Landmark[]) {
  return points.reduce((sum, p) => sum + (p?.visibility ?? 0), 0) / Math.max(1, points.length)
}

function detectOrientation(lm: Landmark[]): GuidedOrientation {
  const ls = lm[11]
  const rs = lm[12]
  const lh = lm[23]
  const rh = lm[24]
  if (!visible([ls, rs, lh, rh], 0.15)) return 'unknown'
  const shoulderWidth = Math.abs(ls.x - rs.x)
  const hipWidth = Math.abs(lh.x - rh.x)
  const torsoHeight = Math.max(0.08, Math.abs(avg(ls.y, rs.y) - avg(lh.y, rh.y)))
  const ratio = ((shoulderWidth + hipWidth) / 2) / torsoHeight
  if (ratio >= 0.58) return 'front'
  if (ratio <= 0.30) return 'side'
  return 'diagonal'
}

function bestSide(lm: Landmark[], includeElbowWrist = false) {
  const left = includeElbowWrist
    ? [lm[11], lm[13], lm[15], lm[23], lm[25], lm[27]]
    : [lm[11], lm[23], lm[25], lm[27]]
  const right = includeElbowWrist
    ? [lm[12], lm[14], lm[16], lm[24], lm[26], lm[28]]
    : [lm[12], lm[24], lm[26], lm[28]]
  return landmarkScore(left) >= landmarkScore(right) ? 'left' : 'right'
}

function classify(
  exercise: GuidedExerciseId,
  lm: Landmark[],
): { ready: boolean; formOk: boolean; phase: GuidedPhase; feedback: GuidedFeedback; midAttempt: boolean } {
  const ls = lm[11]
  const rs = lm[12]
  const le = lm[13]
  const re = lm[14]
  const lw = lm[15]
  const rw = lm[16]
  const lh = lm[23]
  const rh = lm[24]
  const lk = lm[25]
  const rk = lm[26]
  const la = lm[27]
  const ra = lm[28]

  // Use the best-visible side instead of requiring both sides. This makes
  // lateral/45° views substantially more robust on phones.
  if (exercise === 'pushup') {
    const side = bestSide(lm, true)
    const s = side === 'left' ? ls : rs
    const e = side === 'left' ? le : re
    const w = side === 'left' ? lw : rw
    const h = side === 'left' ? lh : rh
    const a = side === 'left' ? la : ra
    if (!visible([s, e, w, h, a], 0.22)) {
      return { ready: false, formOk: false, phase: 'unknown', feedback: 'adjust_frame', midAttempt: false }
    }
    const elbow = angleDeg(s, e, w)
    const body = angleDeg(s, h, a)
    const horizontal = Math.abs(s.y - h.y) < 0.24
    const formOk = body >= 148 && horizontal
    const phase: GuidedPhase = elbow <= 108 ? 'down' : elbow >= 145 ? 'up' : 'unknown'
    return {
      ready: true,
      formOk,
      phase,
      feedback: !formOk ? 'keep_body_straight' : phase === 'unknown' ? 'go_deeper' : 'ready',
      midAttempt: elbow < 138,
    }
  }

  if (exercise === 'squat') {
    const side = bestSide(lm)
    const s = side === 'left' ? ls : rs
    const h = side === 'left' ? lh : rh
    const k = side === 'left' ? lk : rk
    const a = side === 'left' ? la : ra
    if (!visible([s, h, k, a], 0.22)) {
      return { ready: false, formOk: false, phase: 'unknown', feedback: 'adjust_frame', midAttempt: false }
    }
    const knee = angleDeg(h, k, a)
    const torso = angleDeg(s, h, k)
    const formOk = torso >= 108
    const phase: GuidedPhase = knee <= 112 ? 'down' : knee >= 154 ? 'up' : 'unknown'
    return {
      ready: true,
      formOk,
      phase,
      feedback: !formOk ? 'keep_body_straight' : phase === 'unknown' ? 'go_deeper' : 'ready',
      midAttempt: knee < 142,
    }
  }

  if (exercise === 'lunge') {
    const side = bestSide(lm)
    const s = side === 'left' ? ls : rs
    const h = side === 'left' ? lh : rh
    const k = side === 'left' ? lk : rk
    const a = side === 'left' ? la : ra
    if (!visible([s, h, k, a], 0.22)) {
      return { ready: false, formOk: false, phase: 'unknown', feedback: 'adjust_frame', midAttempt: false }
    }
    const knee = angleDeg(h, k, a)
    const torso = angleDeg(s, h, k)
    const formOk = torso >= 105
    const phase: GuidedPhase = knee <= 108 ? 'down' : knee >= 148 ? 'up' : 'unknown'
    return {
      ready: true,
      formOk,
      phase,
      feedback: !formOk ? 'keep_body_straight' : phase === 'unknown' ? 'go_deeper' : 'ready',
      midAttempt: knee < 138,
    }
  }

  const side = bestSide(lm)
  const s = side === 'left' ? ls : rs
  const h = side === 'left' ? lh : rh
  const a = side === 'left' ? la : ra
  if (!visible([s, h, a], 0.22)) {
    return { ready: false, formOk: false, phase: 'unknown', feedback: 'adjust_frame', midAttempt: false }
  }
  const body = angleDeg(s, h, a)
  const horizontal = Math.abs(s.y - h.y) < 0.24
  const formOk = body >= 152 && horizontal
  return {
    ready: true,
    formOk,
    phase: 'hold',
    feedback: formOk ? 'good_hold' : 'keep_body_straight',
    midAttempt: false,
  }
}

export class GuidedPoseCounter {
  private landmarker: PoseLandmarker | null = null
  private exercise: GuidedExerciseId
  private reps = 0
  private invalidReps = 0
  private pendingBottom = false
  private sawAttempt = false
  private lastStable: GuidedPhase = 'unknown'
  private lastRepAt = 0
  private goodFrames = 0
  private totalFrames = 0
  private lastVideoTime = 0

  constructor(exercise: GuidedExerciseId) {
    this.exercise = exercise
  }

  async init() {
    const vision = await FilesetResolver.forVisionTasks(WASM_CDN)
    const opts = {
      runningMode: 'VIDEO' as const,
      numPoses: 1,
      minPoseDetectionConfidence: 0.55,
      minPosePresenceConfidence: 0.55,
      minTrackingConfidence: 0.55,
    }
    try {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_CDN, delegate: 'GPU' },
        ...opts,
      })
    } catch {
      this.landmarker = await PoseLandmarker.createFromOptions(vision, {
        baseOptions: { modelAssetPath: MODEL_CDN, delegate: 'CPU' },
        ...opts,
      })
    }
  }

  close() {
    this.landmarker?.close()
    this.landmarker = null
  }

  reset(exercise = this.exercise) {
    this.exercise = exercise
    this.reps = 0
    this.invalidReps = 0
    this.pendingBottom = false
    this.sawAttempt = false
    this.lastStable = 'unknown'
    this.lastRepAt = 0
    this.goodFrames = 0
    this.totalFrames = 0
    this.lastVideoTime = 0
  }

  process(video: HTMLVideoElement, timestampMs: number): GuidedFrameResult {
    const empty: GuidedFrameResult = {
      exercise: this.exercise,
      poseDetected: false,
      ready: false,
      formOk: false,
      phase: 'unknown',
      reps: this.reps,
      invalidReps: this.invalidReps,
      countedThisFrame: false,
      invalidThisFrame: false,
      feedback: 'no_pose',
      techniqueScore: this.totalFrames ? Math.round((this.goodFrames / this.totalFrames) * 100) : 0,
      landmarks: null,
      orientation: 'unknown',
    }
    if (!this.landmarker || !video.videoWidth || video.readyState < 2) return empty
    if (timestampMs <= this.lastVideoTime) timestampMs = this.lastVideoTime + 1
    this.lastVideoTime = timestampMs

    const result = this.landmarker.detectForVideo(video, timestampMs)
    const landmarks = result.landmarks?.[0]
    if (!landmarks?.length) return empty

    const c = classify(this.exercise, landmarks)
    const orientation = detectOrientation(landmarks)
    this.totalFrames += 1
    if (c.ready && c.formOk) this.goodFrames += 1

    let countedThisFrame = false
    let invalidThisFrame = false

    if (this.exercise !== 'plank' && c.ready) {
      if (c.midAttempt) this.sawAttempt = true

      if (c.formOk && c.phase === 'down') {
        this.pendingBottom = true
        this.lastStable = 'down'
      }

      if (c.phase === 'up') {
        if (
          c.formOk &&
          this.pendingBottom &&
          this.lastStable === 'down' &&
          timestampMs - this.lastRepAt >= 650
        ) {
          this.reps += 1
          countedThisFrame = true
          this.lastRepAt = timestampMs
          this.pendingBottom = false
          this.sawAttempt = false
        } else if (this.sawAttempt && !this.pendingBottom && timestampMs - this.lastRepAt >= 650) {
          this.invalidReps += 1
          invalidThisFrame = true
          this.lastRepAt = timestampMs
          this.sawAttempt = false
        }
        this.lastStable = 'up'
      }
    }

    const techniqueScore = this.totalFrames
      ? Math.max(0, Math.min(100, Math.round((this.goodFrames / this.totalFrames) * 100)))
      : 0

    return {
      exercise: this.exercise,
      poseDetected: true,
      ready: c.ready,
      formOk: c.formOk,
      phase: c.phase,
      reps: this.reps,
      invalidReps: this.invalidReps,
      countedThisFrame,
      invalidThisFrame,
      feedback: countedThisFrame ? 'good_rep' : c.feedback,
      techniqueScore,
      landmarks,
      orientation,
    }
  }
}

export async function createGuidedPoseCounter(exercise: GuidedExerciseId) {
  const counter = new GuidedPoseCounter(exercise)
  await counter.init()
  return counter
}
