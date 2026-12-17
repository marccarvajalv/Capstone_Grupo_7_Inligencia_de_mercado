import { Capacitor } from '@capacitor/core'
import type { WearableProvider } from '../types'

export type FitnessAvailability = 'live' | 'soon'

export type FitnessIntegration = {
  id: WearableProvider
  /** i18n key under settings.fitness.* */
  labelKey: string
  availability: FitnessAvailability
  /** How sync works when live */
  channel: 'health_connect' | 'share'
}

/** Capstone: 3 live exports; rest coming soon. */
export const FITNESS_INTEGRATIONS: FitnessIntegration[] = [
  {
    id: 'google_fit',
    labelKey: 'settings.fitnessGoogleFit',
    availability: 'live',
    channel: 'health_connect',
  },
  {
    id: 'samsung',
    labelKey: 'settings.fitnessSamsung',
    availability: 'live',
    channel: 'health_connect',
  },
  {
    id: 'xiaomi',
    labelKey: 'settings.fitnessXiaomi',
    availability: 'live',
    channel: 'health_connect',
  },
  {
    id: 'fitbit',
    labelKey: 'settings.fitnessFitbit',
    availability: 'live',
    channel: 'share',
  },
  {
    id: 'apple_health',
    labelKey: 'settings.fitnessAppleHealth',
    availability: 'soon',
    channel: 'share',
  },
  {
    id: 'oura',
    labelKey: 'settings.fitnessOura',
    availability: 'soon',
    channel: 'share',
  },
  {
    id: 'whoop',
    labelKey: 'settings.fitnessWhoop',
    availability: 'soon',
    channel: 'share',
  },
  {
    id: 'garmin',
    labelKey: 'settings.fitnessGarmin',
    availability: 'soon',
    channel: 'share',
  },
]

export function getFitnessIntegration(id: WearableProvider): FitnessIntegration {
  return (
    FITNESS_INTEGRATIONS.find((x) => x.id === id) ?? {
      id,
      labelKey: 'settings.fitnessUnknown',
      availability: 'soon',
      channel: 'share',
    }
  )
}

export function isLiveFitnessProvider(id: WearableProvider): boolean {
  return getFitnessIntegration(id).availability === 'live'
}

export type CameraRepWorkoutPayload = {
  exercise: 'pullup' | 'pushup' | 'burpee'
  exerciseLabel: string
  reps: number
  durationSeconds: number
  startedAt?: string
  endedAt?: string
}

export function buildWorkoutShareText(payload: CameraRepWorkoutPayload): string {
  const end = payload.endedAt ?? new Date().toISOString()
  const mins = Math.max(1, Math.round(payload.durationSeconds / 60))
  return [
    'Hytro Precision — workout',
    `${payload.exerciseLabel}: ${payload.reps} reps`,
    `Duration: ~${mins} min (${payload.durationSeconds}s)`,
    `Ended: ${end}`,
    '',
    'Synced from Hytro Precision Capstone (camera reps).',
  ].join('\n')
}

export function buildWorkoutCsv(payload: CameraRepWorkoutPayload): string {
  const end = payload.endedAt ?? new Date().toISOString()
  return [
    'app,exercise,reps,duration_seconds,ended_at',
    `Hytro Precision,${payload.exercise},${payload.reps},${payload.durationSeconds},${end}`,
  ].join('\n')
}

async function shareText(title: string, text: string): Promise<boolean> {
  try {
    if (Capacitor.isNativePlatform()) {
      const { Share } = await import('@capacitor/share')
      await Share.share({ title, text, dialogTitle: title })
      return true
    }
  } catch {
    /* fall through */
  }
  if (typeof navigator !== 'undefined' && typeof navigator.share === 'function') {
    try {
      await navigator.share({ title, text })
      return true
    } catch {
      /* user cancel or unsupported */
    }
  }
  try {
    await navigator.clipboard.writeText(text)
    return true
  } catch {
    return false
  }
}

/** Best-effort open Health Connect store listing on Android. */
function openHealthConnectHint(): void {
  if (!Capacitor.isNativePlatform()) return
  try {
    window.open(
      'https://play.google.com/store/apps/details?id=com.google.android.apps.healthdata',
      '_blank',
    )
  } catch {
    /* ignore */
  }
}

export type SyncResult = {
  attempted: WearableProvider[]
  shared: boolean
  messageKey:
    | 'pullup.fitnessSyncedShare'
    | 'pullup.fitnessSyncedClipboard'
    | 'pullup.fitnessNoneConnected'
    | 'pullup.fitnessShareFailed'
}

/**
 * Sync a camera-reps workout to every *connected* live integration.
 * Uses the system share sheet (Fitbit / Samsung Health / Google Fit can ingest text)
 * and optionally nudges Health Connect on Android for Google Fit + Samsung.
 */
export async function syncWorkoutToLiveIntegrations(
  payload: CameraRepWorkoutPayload,
  connectedProviders: WearableProvider[],
): Promise<SyncResult> {
  const liveConnected = connectedProviders.filter(isLiveFitnessProvider)
  if (liveConnected.length === 0) {
    return {
      attempted: [],
      shared: false,
      messageKey: 'pullup.fitnessNoneConnected',
    }
  }

  const text = buildWorkoutShareText(payload)
  const title = `Hytro · ${payload.exerciseLabel} × ${payload.reps}`
  const shared = await shareText(title, text)

  const wantsHealthConnect = liveConnected.some((p) => {
    const ch = getFitnessIntegration(p).channel
    return ch === 'health_connect'
  })
  if (wantsHealthConnect && Capacitor.isNativePlatform()) {
    // Non-blocking hint — share sheet is the primary path for Capstone
    openHealthConnectHint()
  }

  const usedClipboard =
    shared &&
    typeof navigator !== 'undefined' &&
    !Capacitor.isNativePlatform() &&
    typeof navigator.share !== 'function'

  return {
    attempted: liveConnected,
    shared,
    messageKey: shared
      ? usedClipboard
        ? 'pullup.fitnessSyncedClipboard'
        : 'pullup.fitnessSyncedShare'
      : 'pullup.fitnessShareFailed',
  }
}
