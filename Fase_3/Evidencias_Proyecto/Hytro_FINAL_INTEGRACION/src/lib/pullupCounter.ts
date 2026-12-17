/**
 * Compatibility re-exports — implementation lives in poseRepCounter.ts
 * (pull-ups + push-ups).
 */
export {
  createPoseRepCounter as createPullupRepCounter,
  createPoseRepCounter,
  PoseRepCounter as PullupRepCounter,
  POSE_REP_MODEL_ID as PULLUP_MODEL_ID,
  type RepPhase as PullupPhase,
  type RepFrameResult as PullupFrameResult,
} from './poseRepCounter'
