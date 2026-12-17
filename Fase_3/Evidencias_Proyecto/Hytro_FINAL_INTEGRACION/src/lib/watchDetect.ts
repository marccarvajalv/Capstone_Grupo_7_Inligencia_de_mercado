/**
 * On-device watch / wristwatch detector for Cuff Check Capstone demo.
 *
 * Models (TensorFlow.js, browser + Capacitor WebView):
 * 1) COCO-SSD — class `clock` (COCO has no separate “watch”; wristwatches often score here)
 * 2) MobileNet ImageNet — classes `digital watch`, `stopwatch`, `analog clock`, `digital clock`
 *
 * Detection is real inference on camera frames — not a UI toggle.
 */

import * as cocoSsd from '@tensorflow-models/coco-ssd'
import * as mobilenet from '@tensorflow-models/mobilenet'
import '@tensorflow/tfjs'

export const WATCH_DETECT_MODEL = 'hytro-watch-detect-tfjs-v1'

const IMAGENET_WATCH_LABELS = new Set([
  'digital watch',
  'stopwatch',
  'analog clock',
  'digital clock',
  'watch',
  'clock',
])

const COCO_WATCH_LABELS = new Set(['clock'])

/** Minimum score for COCO-SSD `clock` — lowered for Capstone demo reliability */
const COCO_MIN_SCORE = 0.15
/** Minimum probability among MobileNet top-k for watch-like labels */
const MOBILENET_MIN_PROB = 0.035

export type WatchDetection = {
  detected: boolean
  confidence: number
  label: string
  source: 'coco-ssd' | 'mobilenet' | 'none'
  model: string
}

export type WatchDetectModels = {
  coco: cocoSsd.ObjectDetection
  net: mobilenet.MobileNet
}

let loadPromise: Promise<WatchDetectModels> | null = null

export function loadWatchDetectModels(): Promise<WatchDetectModels> {
  if (!loadPromise) {
    loadPromise = Promise.all([
      cocoSsd.load({ base: 'mobilenet_v2' }),
      mobilenet.load({ version: 2, alpha: 1.0 }),
    ]).then(([coco, net]) => ({ coco, net }))
  }
  return loadPromise
}

function bestMobileNetWatch(
  preds: { className: string; probability: number }[],
): { label: string; confidence: number } | null {
  let best: { label: string; confidence: number } | null = null
  for (const p of preds) {
    const name = p.className.toLowerCase()
    const matched = [...IMAGENET_WATCH_LABELS].find((l) => name.includes(l))
    if (!matched) continue
    if (p.probability < MOBILENET_MIN_PROB) continue
    if (!best || p.probability > best.confidence) {
      best = { label: matched, confidence: p.probability }
    }
  }
  return best
}

/**
 * Run one inference pass on a live `<video>` element.
 */
export async function detectWatchInVideo(
  models: WatchDetectModels,
  video: HTMLVideoElement,
): Promise<WatchDetection> {
  if (!video.videoWidth || video.readyState < 2) {
    return {
      detected: false,
      confidence: 0,
      label: '',
      source: 'none',
      model: WATCH_DETECT_MODEL,
    }
  }

  const [cocoPreds, mobilePreds] = await Promise.all([
    models.coco.detect(video, 8, COCO_MIN_SCORE * 0.7),
    models.net.classify(video, 5),
  ])

  let bestCoco: { label: string; confidence: number } | null = null
  for (const d of cocoPreds) {
    const cls = d.class.toLowerCase()
    if (!COCO_WATCH_LABELS.has(cls)) continue
    if (d.score < COCO_MIN_SCORE) continue
    if (!bestCoco || d.score > bestCoco.confidence) {
      bestCoco = { label: 'clock', confidence: d.score }
    }
  }

  const bestMobile = bestMobileNetWatch(mobilePreds)

  // Prefer higher-confidence hit; either source is a real model prediction.
  if (bestCoco && bestMobile) {
    if (bestCoco.confidence >= bestMobile.confidence) {
      return {
        detected: true,
        confidence: bestCoco.confidence,
        label: bestCoco.label,
        source: 'coco-ssd',
        model: WATCH_DETECT_MODEL,
      }
    }
    return {
      detected: true,
      confidence: bestMobile.confidence,
      label: bestMobile.label,
      source: 'mobilenet',
      model: WATCH_DETECT_MODEL,
    }
  }
  if (bestCoco) {
    return {
      detected: true,
      confidence: bestCoco.confidence,
      label: bestCoco.label,
      source: 'coco-ssd',
      model: WATCH_DETECT_MODEL,
    }
  }
  if (bestMobile) {
    return {
      detected: true,
      confidence: bestMobile.confidence,
      label: bestMobile.label,
      source: 'mobilenet',
      model: WATCH_DETECT_MODEL,
    }
  }

  return {
    detected: false,
    confidence: 0,
    label: '',
    source: 'none',
    model: WATCH_DETECT_MODEL,
  }
}
