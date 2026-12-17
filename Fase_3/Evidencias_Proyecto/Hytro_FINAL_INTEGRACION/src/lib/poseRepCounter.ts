/**
 * On-device rep counter (pull-ups + push-ups) via MediaPipe Pose Landmarker Lite.
 * Push-ups require a floor plank (horizontal torso) — standing arm bends do not count.
 */

import {
  FilesetResolver,
  PoseLandmarker,
  type NormalizedLandmark,
} from '@mediapipe/tasks-vision'

export type RepExercise = 'pullup' | 'pushup' | 'burpee'
export type RepPhase = 'down' | 'up' | 'unknown'

export type RepFrameResult = {
  model: string
  exercise: RepExercise
  poseDetected: boolean
  phase: RepPhase
  elbowAngleDeg: number
  formOk: boolean
  /** Why form failed — for UI coaching */
  formHint: 'ok' | 'no_pose' | 'not_floor' | 'raise_arms' | 'need_plank' | 'need_stand'
  countedThisFrame: boolean
  reps: number
  confidence: number
  /** Normalized landmarks for skeleton overlay (null if none). */
  landmarks: NormalizedLandmark[] | null
}

type Landmark = NormalizedLandmark

export const POSE_REP_MODEL_ID = 'hytro-pose-rep-mediapipe-lite-v4'

const WASM_CDN =
  'https://cdn.jsdelivr.net/npm/@mediapipe/tasks-vision@0.10.21/wasm'
const MODEL_CDN =
  'https://storage.googleapis.com/mediapipe-models/pose_landmarker/pose_landmarker_lite/float16/1/pose_landmarker_lite.task'

/** Pull-up: hang (extended) vs flexed */
const PULLUP_DOWN = 150
const PULLUP_UP = 95
/**
 * Push-up phases use elbow angle + shoulder–wrist depth.
 * Thresholds are reachable from a side/¾ phone view (was too strict at 155/85).
 */
const PUSHUP_ELBOW_UP = 135
const PUSHUP_ELBOW_DOWN = 120
/** wristY - shoulderY: larger = higher plank */
const PUSHUP_DEPTH_UP = 0.045
const PUSHUP_DEPTH_DOWN = 0.03

const HOLD_MS_PULLUP = 180
const HOLD_MS_PUSHUP = 100
const HOLD_MS_BURPEE = 90
const MIN_REP_GAP_MS = 650
const MIN_REP_GAP_BURPEE_MS = 900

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

function visibilityOk(pts: Landmark[], min = 0.35): boolean {
  return pts.every((p) => (p.visibility ?? 1) >= min)
}

function avg(a: number, b: number) {
  return (a + b) / 2
}

function classifyPullup(landmarks: Landmark[]): {
  phase: RepPhase
  elbowAngleDeg: number
  formOk: boolean
  formHint: RepFrameResult['formHint']
  confidence: number
} {
  const lShoulder = landmarks[11]
  const rShoulder = landmarks[12]
  const lElbow = landmarks[13]
  const rElbow = landmarks[14]
  const lWrist = landmarks[15]
  const rWrist = landmarks[16]
  const lHip = landmarks[23]
  const rHip = landmarks[24]

  if (!visibilityOk([lShoulder, rShoulder, lElbow, rElbow, lWrist, rWrist, lHip, rHip], 0.3)) {
    return {
      phase: 'unknown',
      elbowAngleDeg: 180,
      formOk: false,
      formHint: 'no_pose',
      confidence: 0,
    }
  }

  const elbowAngleDeg = avg(
    angleDeg(lShoulder, lElbow, lWrist),
    angleDeg(rShoulder, rElbow, rWrist),
  )
  const wristY = avg(lWrist.y, rWrist.y)
  const shoulderY = avg(lShoulder.y, rShoulder.y)
  const hipY = avg(lHip.y, rHip.y)
  const formOk = wristY < hipY - 0.08 && wristY < shoulderY + 0.1

  let phase: RepPhase = 'unknown'
  if (formOk && elbowAngleDeg >= PULLUP_DOWN) phase = 'down'
  else if (formOk && elbowAngleDeg <= PULLUP_UP) phase = 'up'

  const confidence = Math.min(
    0.99,
    avg(avg(lWrist.visibility ?? 0.5, rWrist.visibility ?? 0.5), avg(lElbow.visibility ?? 0.5, rElbow.visibility ?? 0.5)),
  )
  return {
    phase,
    elbowAngleDeg,
    formOk,
    formHint: formOk ? 'ok' : 'raise_arms',
    confidence,
  }
}

/**
 * Floor push-up: torso roughly horizontal; phase from elbow + shoulder depth.
 * At the bottom of a rep the torso tilts — keep formOk usable so DOWN still registers.
 */
function classifyPushup(landmarks: Landmark[]): {
  phase: RepPhase
  elbowAngleDeg: number
  formOk: boolean
  formHint: RepFrameResult['formHint']
  confidence: number
  depth: number
} {
  const lShoulder = landmarks[11]
  const rShoulder = landmarks[12]
  const lElbow = landmarks[13]
  const rElbow = landmarks[14]
  const lWrist = landmarks[15]
  const rWrist = landmarks[16]
  const lHip = landmarks[23]
  const rHip = landmarks[24]
  const lKnee = landmarks[25]
  const rKnee = landmarks[26]
  const lAnkle = landmarks[27]
  const rAnkle = landmarks[28]

  if (!visibilityOk([lShoulder, rShoulder, lElbow, rElbow, lWrist, rWrist, lHip, rHip], 0.28)) {
    return {
      phase: 'unknown',
      elbowAngleDeg: 180,
      formOk: false,
      formHint: 'no_pose',
      confidence: 0,
      depth: 0,
    }
  }

  const elbowAngleDeg = avg(
    angleDeg(lShoulder, lElbow, lWrist),
    angleDeg(rShoulder, rElbow, rWrist),
  )

  const shoulderY = avg(lShoulder.y, rShoulder.y)
  const hipY = avg(lHip.y, rHip.y)
  const wristY = avg(lWrist.y, rWrist.y)
  const kneeY = avg(lKnee.y, rKnee.y)
  const ankleY = avg(lAnkle.y, rAnkle.y)
  /** How high the shoulders sit above the hands (plank height). */
  const depth = wristY - shoulderY

  // Allow more tilt at the bottom of the push-up (was 0.12 — broke mid-rep).
  const torsoLevel = Math.abs(shoulderY - hipY) < 0.28
  const handsSupport = wristY >= shoulderY - 0.08
  const kneesVisible = (lKnee.visibility ?? 0) > 0.3 && (rKnee.visibility ?? 0) > 0.3
  const legsLevel = !kneesVisible || Math.abs(hipY - kneeY) < 0.32
  const anklesVisible = (lAnkle.visibility ?? 0) > 0.2 && (rAnkle.visibility ?? 0) > 0.2
  const standingStack = anklesVisible && ankleY - shoulderY > 0.5 && hipY - shoulderY > 0.22

  const formOk = torsoLevel && handsSupport && legsLevel && !standingStack

  let formHint: RepFrameResult['formHint'] = 'ok'
  if (!formOk) {
    if (standingStack || !torsoLevel) formHint = 'not_floor'
    else formHint = 'need_plank'
  }

  // Phase: either elbows bend enough OR shoulders drop toward the hands.
  const isUp =
    formOk && (elbowAngleDeg >= PUSHUP_ELBOW_UP || depth >= PUSHUP_DEPTH_UP)
  const isDown =
    formOk && (elbowAngleDeg <= PUSHUP_ELBOW_DOWN || depth <= PUSHUP_DEPTH_DOWN)

  let phase: RepPhase = 'unknown'
  if (isDown && !isUp) phase = 'down'
  else if (isUp && !isDown) phase = 'up'
  else if (isDown && isUp) {
    // Ambiguous mid band — prefer the clearer signal by depth.
    phase = depth <= (PUSHUP_DEPTH_UP + PUSHUP_DEPTH_DOWN) / 2 ? 'down' : 'up'
  }

  const confidence = Math.min(
    0.99,
    avg(avg(lElbow.visibility ?? 0.5, rElbow.visibility ?? 0.5), avg(lShoulder.visibility ?? 0.5, rShoulder.visibility ?? 0.5)),
  )
  return { phase, elbowAngleDeg, formOk, formHint, confidence, depth }
}

/**
 * Burpee: UP = standing upright, DOWN = hands/chest toward floor (squat+plank).
 * Count when standing → floor → standing again.
 */
function classifyBurpee(landmarks: Landmark[]): {
  phase: RepPhase
  elbowAngleDeg: number
  formOk: boolean
  formHint: RepFrameResult['formHint']
  confidence: number
} {
  const lShoulder = landmarks[11]
  const rShoulder = landmarks[12]
  const lElbow = landmarks[13]
  const rElbow = landmarks[14]
  const lWrist = landmarks[15]
  const rWrist = landmarks[16]
  const lHip = landmarks[23]
  const rHip = landmarks[24]
  const lKnee = landmarks[25]
  const rKnee = landmarks[26]
  const lAnkle = landmarks[27]
  const rAnkle = landmarks[28]

  if (!visibilityOk([lShoulder, rShoulder, lHip, rHip], 0.3)) {
    return {
      phase: 'unknown',
      elbowAngleDeg: 180,
      formOk: false,
      formHint: 'no_pose',
      confidence: 0,
    }
  }

  const elbowAngleDeg = visibilityOk([lElbow, rElbow, lWrist, rWrist], 0.25)
    ? avg(angleDeg(lShoulder, lElbow, lWrist), angleDeg(rShoulder, rElbow, rWrist))
    : 160

  const shoulderY = avg(lShoulder.y, rShoulder.y)
  const hipY = avg(lHip.y, rHip.y)
  const wristY = avg(lWrist.y, rWrist.y)
  const kneeY = avg(lKnee.y, rKnee.y)
  const ankleY = avg(lAnkle.y, rAnkle.y)
  const torsoSpan = hipY - shoulderY
  const torsoLevel = Math.abs(torsoSpan) < 0.18

  const anklesVisible = (lAnkle.visibility ?? 0) > 0.25 && (rAnkle.visibility ?? 0) > 0.25
  const kneesVisible = (lKnee.visibility ?? 0) > 0.25 && (rKnee.visibility ?? 0) > 0.25

  // Standing: clear vertical stack shoulders → hips → (knees/ankles).
  const standing =
    torsoSpan > 0.14 &&
    (!anklesVisible || ankleY > hipY + 0.06) &&
    (!kneesVisible || kneeY > hipY + 0.02) &&
    !torsoLevel

  // Floor / bottom: plank-like or hands planted near ground after squat.
  const handsLow = wristY > shoulderY - 0.02 && wristY > 0.45
  const floor =
    (torsoLevel && handsLow) ||
    (handsLow && torsoSpan < 0.12 && hipY > 0.4)

  let phase: RepPhase = 'unknown'
  if (standing && !floor) phase = 'up'
  else if (floor && !standing) phase = 'down'
  else if (floor && standing) phase = torsoLevel ? 'down' : 'up'

  const formOk = standing || floor
  let formHint: RepFrameResult['formHint'] = 'ok'
  if (!formOk) formHint = 'need_stand'

  const confidence = Math.min(
    0.99,
    avg(lShoulder.visibility ?? 0.5, rHip.visibility ?? 0.5),
  )
  return { phase, elbowAngleDeg, formOk, formHint, confidence }
}

export class PoseRepCounter {
  private landmarker: PoseLandmarker | null = null
  private reps = 0
  private lastStable: RepPhase = 'unknown'
  private pendingBottom = false
  private lastVideoTime = -1
  private exercise: RepExercise = 'pullup'
  private phaseSince = 0
  private lastRepAt = 0
  private heldPhase: RepPhase = 'unknown'
  /** Once a floor plank UP is seen, keep counting even if form flickers mid-rep. */
  private floorLocked = false

  constructor(exercise: RepExercise = 'pullup') {
    this.exercise = exercise
  }

  get count() {
    return this.reps
  }

  get currentExercise() {
    return this.exercise
  }

  get landmarkerInstance() {
    return this.landmarker
  }

  setExercise(exercise: RepExercise) {
    if (this.exercise === exercise) return
    this.exercise = exercise
    this.reset()
  }

  reset() {
    this.reps = 0
    this.lastStable = 'unknown'
    this.pendingBottom = false
    this.phaseSince = 0
    this.lastRepAt = 0
    this.heldPhase = 'unknown'
    this.floorLocked = false
  }

  async init(): Promise<void> {
    if (this.landmarker) return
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

  processVideoFrame(video: HTMLVideoElement, timestampMs: number): RepFrameResult {
    const empty: RepFrameResult = {
      model: POSE_REP_MODEL_ID,
      exercise: this.exercise,
      poseDetected: false,
      phase: 'unknown',
      elbowAngleDeg: 180,
      formOk: false,
      formHint: 'no_pose',
      countedThisFrame: false,
      reps: this.reps,
      confidence: 0,
      landmarks: null,
    }
    if (!this.landmarker || !video.videoWidth || video.readyState < 2) return empty
    if (timestampMs <= this.lastVideoTime) timestampMs = this.lastVideoTime + 1
    this.lastVideoTime = timestampMs

    const result = this.landmarker.detectForVideo(video, timestampMs)
    const landmarks = result.landmarks?.[0]
    if (!landmarks?.length) return empty

    let countedThisFrame = false
    let reportedPhase: RepPhase = 'unknown'
    let elbowAngleDeg = 180
    let formOk = false
    let formHint: RepFrameResult['formHint'] = 'no_pose'
    let confidence = 0

    if (this.exercise === 'pullup') {
      const c = classifyPullup(landmarks)
      elbowAngleDeg = c.elbowAngleDeg
      formOk = c.formOk
      formHint = c.formHint
      confidence = c.confidence
      const phase = c.phase

      if (phase !== 'unknown' && formOk) {
        if (phase !== this.heldPhase) {
          this.heldPhase = phase
          this.phaseSince = timestampMs
        }
      } else {
        this.heldPhase = 'unknown'
        this.phaseSince = timestampMs
      }
      const held =
        phase !== 'unknown' && formOk && timestampMs - this.phaseSince >= HOLD_MS_PULLUP

      if (!formOk || !held) {
        reportedPhase = this.lastStable !== 'unknown' ? this.lastStable : phase
      } else if (phase === 'up') {
        this.pendingBottom = true
        this.lastStable = 'up'
        reportedPhase = 'up'
      } else if (phase === 'down') {
        if (
          this.pendingBottom &&
          this.lastStable === 'up' &&
          timestampMs - this.lastRepAt >= MIN_REP_GAP_MS
        ) {
          this.reps += 1
          countedThisFrame = true
          this.pendingBottom = false
          this.lastRepAt = timestampMs
        }
        this.lastStable = 'down'
        reportedPhase = 'down'
      }
    } else if (this.exercise === 'burpee') {
      const c = classifyBurpee(landmarks)
      elbowAngleDeg = c.elbowAngleDeg
      formOk = c.formOk
      formHint = c.formHint
      confidence = c.confidence
      const phase = c.phase

      if (formOk && phase === 'up') this.floorLocked = true
      const active = formOk || (this.floorLocked && formHint !== 'no_pose')

      if (phase !== 'unknown' && active) {
        if (phase !== this.heldPhase) {
          this.heldPhase = phase
          this.phaseSince = timestampMs
        }
      } else if (!active) {
        this.heldPhase = 'unknown'
        this.phaseSince = timestampMs
      }
      const held =
        phase !== 'unknown' &&
        active &&
        timestampMs - this.phaseSince >= HOLD_MS_BURPEE

      reportedPhase = phase !== 'unknown' ? phase : this.lastStable

      if (held) {
        // Stand (UP) → floor (DOWN) → stand (UP) = 1 burpee
        if (phase === 'down') {
          this.pendingBottom = true
          this.lastStable = 'down'
          reportedPhase = 'down'
        } else if (phase === 'up') {
          if (
            this.pendingBottom &&
            this.lastStable === 'down' &&
            timestampMs - this.lastRepAt >= MIN_REP_GAP_BURPEE_MS
          ) {
            this.reps += 1
            countedThisFrame = true
            this.pendingBottom = false
            this.lastRepAt = timestampMs
          }
          this.lastStable = 'up'
          reportedPhase = 'up'
        }
      } else if (this.lastStable !== 'unknown') {
        reportedPhase = this.lastStable
      }

      formOk = active
      if (formOk && formHint !== 'no_pose') formHint = 'ok'
    } else {
      const c = classifyPushup(landmarks)
      elbowAngleDeg = c.elbowAngleDeg
      formOk = c.formOk
      formHint = c.formHint
      confidence = c.confidence
      const phase = c.phase

      // Lock floor once we see a real plank UP — then tolerate brief form glitches mid-rep.
      if (formOk && phase === 'up') this.floorLocked = true
      const active = formOk || (this.floorLocked && formHint !== 'no_pose')

      if (phase !== 'unknown' && active) {
        if (phase !== this.heldPhase) {
          this.heldPhase = phase
          this.phaseSince = timestampMs
        }
      } else if (!active) {
        this.heldPhase = 'unknown'
        this.phaseSince = timestampMs
      }
      const held =
        phase !== 'unknown' &&
        active &&
        timestampMs - this.phaseSince >= HOLD_MS_PUSHUP

      // Still show last phase / coaching even if hold not met yet.
      reportedPhase = phase !== 'unknown' ? phase : this.lastStable

      if (held) {
        if (phase === 'down') {
          this.pendingBottom = true
          this.lastStable = 'down'
          reportedPhase = 'down'
        } else if (phase === 'up') {
          if (
            this.pendingBottom &&
            this.lastStable === 'down' &&
            timestampMs - this.lastRepAt >= MIN_REP_GAP_MS
          ) {
            this.reps += 1
            countedThisFrame = true
            this.pendingBottom = false
            this.lastRepAt = timestampMs
          }
          this.lastStable = 'up'
          reportedPhase = 'up'
        }
      } else if (this.lastStable !== 'unknown') {
        reportedPhase = this.lastStable
      }

      // For UI: formOk green when floor-locked and tracking, even mid-descent.
      formOk = active && (c.formOk || this.floorLocked)
      if (formOk) formHint = 'ok'
    }

    return {
      model: POSE_REP_MODEL_ID,
      exercise: this.exercise,
      poseDetected: true,
      phase: reportedPhase,
      elbowAngleDeg,
      formOk,
      formHint,
      countedThisFrame,
      reps: this.reps,
      confidence,
      landmarks,
    }
  }
}

export async function createPoseRepCounter(
  exercise: RepExercise = 'pullup',
): Promise<PoseRepCounter> {
  const c = new PoseRepCounter(exercise)
  await c.init()
  return c
}

export async function createPullupRepCounter() {
  return createPoseRepCounter('pullup')
}
