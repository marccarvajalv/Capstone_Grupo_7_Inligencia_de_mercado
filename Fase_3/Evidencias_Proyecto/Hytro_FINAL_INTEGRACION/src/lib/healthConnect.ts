import { Capacitor } from '@capacitor/core'
import { Health } from '@capgo/capacitor-health'
import type { WearableProvider, WearableWorkout } from '../types'

export type HealthConnectProvider = Extract<WearableProvider, 'samsung' | 'xiaomi'>

export type HealthSnapshot = {
  provider: HealthConnectProvider
  connected: boolean
  heartRateBpm?: number
  heartRateAt?: string
  stepsToday?: number
  heartRateSource?: string
  stepsSource?: string
  stepsAuthorized?: boolean
  heartRateAuthorized?: boolean
  stepSamplesCount?: number
  message?: string
}

const providerTokens: Record<HealthConnectProvider, string[]> = {
  samsung: ['samsung', 'shealth', 'com.sec.android.app.shealth'],
  xiaomi: ['xiaomi', 'mi fitness', 'com.xiaomi.wearable'],
}

function belongsToProvider(
  sample: { sourceName?: string; sourceId?: string },
  provider: HealthConnectProvider,
): boolean {
  const haystack = `${sample.sourceName ?? ''} ${sample.sourceId ?? ''}`.toLowerCase()
  return providerTokens[provider].some((token) => haystack.includes(token))
}

function startOfTodayIso(): string {
  const d = new Date()
  d.setHours(0, 0, 0, 0)
  return d.toISOString()
}

export async function isHealthConnectAvailable() {
  if (!Capacitor.isNativePlatform() || Capacitor.getPlatform() !== 'android') {
    return { available: false, reason: 'Health Connect requiere Android nativo.' }
  }
  return Health.isAvailable()
}

export async function requestHealthConnectAccess() {
  const availability = await isHealthConnectAvailable()
  if (!availability.available) return availability

  await Health.requestAuthorization({
    read: ['steps', 'heartRate', 'sleep', 'workouts'],
    write: [],
  })
  return { available: true, reason: '' }
}

async function readAuthorizationStatus() {
  const status = await Health.checkAuthorization({ read: ['steps', 'heartRate'] })
  return {
    stepsAuthorized: status.readAuthorized.includes('steps'),
    heartRateAuthorized: status.readAuthorized.includes('heartRate'),
  }
}

export async function readProviderSnapshot(
  provider: HealthConnectProvider,
): Promise<HealthSnapshot> {
  const endDate = new Date().toISOString()
  const dayStart = startOfTodayIso()
  const hrStart = new Date(Date.now() - 24 * 60 * 60 * 1000).toISOString()

  const [auth, hrResult, stepsResult, aggregatedStepsResult] = await Promise.all([
    readAuthorizationStatus(),
    Health.readSamples({
      dataType: 'heartRate',
      startDate: hrStart,
      endDate,
      limit: 500,
      ascending: false,
    }),
    Health.readSamples({
      dataType: 'steps',
      startDate: dayStart,
      endDate,
      limit: 5000,
      ascending: true,
    }),
    Health.queryAggregated({
      dataType: 'steps',
      startDate: dayStart,
      endDate,
      bucket: 'day',
      aggregation: 'sum',
    }),
  ])

  const providerHr = hrResult.samples.filter((s) => belongsToProvider(s, provider))
  const providerSteps = stepsResult.samples.filter((s) => belongsToProvider(s, provider))

  const latestHr = providerHr
    .slice()
    .sort((a, b) => new Date(b.endDate).getTime() - new Date(a.endDate).getTime())[0]

  const providerStepsToday = Math.round(
    providerSteps.reduce((sum, sample) => sum + Number(sample.value || 0), 0),
  )
  const rawStepsToday = Math.round(
    stepsResult.samples.reduce((sum, sample) => sum + Number(sample.value || 0), 0),
  )
  const aggregatedStepsToday = Math.round(
    aggregatedStepsResult.samples.reduce((sum, sample) => sum + Number(sample.value || 0), 0),
  )

  // Health Connect recomienda el agregado para pasos. Si por alguna razón el plugin
  // devuelve el agregado vacío, usamos muestras crudas como diagnóstico/fallback.
  // El agregado sigue teniendo prioridad porque evita doble conteo entre orígenes.
  const stepsToday = aggregatedStepsToday > 0
    ? aggregatedStepsToday
    : providerStepsToday > 0
      ? providerStepsToday
      : rawStepsToday > 0
        ? rawStepsToday
        : undefined

  const noProviderData = !latestHr && stepsToday == null

  return {
    provider,
    connected: true,
    heartRateBpm: latestHr ? Math.round(Number(latestHr.value)) : undefined,
    heartRateAt: latestHr?.endDate,
    stepsToday,
    heartRateSource: latestHr?.sourceName || latestHr?.sourceId,
    stepsSource:
      aggregatedStepsToday > 0
        ? 'Health Connect · total agregado del día'
        : providerSteps[0]?.sourceName ||
          providerSteps[0]?.sourceId ||
          (rawStepsToday > 0 ? 'Health Connect · muestras crudas' : undefined),
    stepsAuthorized: auth.stepsAuthorized,
    heartRateAuthorized: auth.heartRateAuthorized,
    stepSamplesCount: stepsResult.samples.length,
    message: !auth.stepsAuthorized
      ? 'Hytro no tiene permiso para leer Pasos. Abre Health Connect y habilita Pasos para Hytro Precision.'
      : noProviderData
        ? provider === 'samsung'
          ? 'No hay pasos disponibles en Health Connect. Revisa Samsung Health > Ajustes > Health Connect, habilita Pasos y ejecuta Sincronizar ahora.'
          : 'No hay pasos disponibles en Health Connect. Revisa Mi Fitness > Health Connect y sincroniza el reloj/pulsera.'
        : undefined,
  }
}


const workoutLabels: Record<string, string> = {
  walking: 'Caminata',
  running: 'Carrera',
  runningTreadmill: 'Cinta / treadmill',
  cycling: 'Ciclismo',
  bikingStationary: 'Bicicleta estática',
  strengthTraining: 'Entrenamiento de fuerza',
  traditionalStrengthTraining: 'Fuerza tradicional',
  functionalStrengthTraining: 'Fuerza funcional',
  weightlifting: 'Levantamiento de pesas',
  calisthenics: 'Calistenia',
  burpee: 'Burpees',
  swimming: 'Natación',
  swimmingPool: 'Natación en piscina',
  hiking: 'Senderismo',
  stairClimbing: 'Escaleras',
  highIntensityIntervalTraining: 'HIIT',
  crossTraining: 'Cross training',
  yoga: 'Yoga',
  pilates: 'Pilates',
  other: 'Entrenamiento',
}

export function wearableWorkoutLabel(workoutType: string) {
  return workoutLabels[workoutType] ?? workoutType.replace(/([a-z])([A-Z])/g, '$1 $2')
}

export async function readProviderWorkouts(
  provider: HealthConnectProvider,
  days = 30,
): Promise<WearableWorkout[]> {
  const endDate = new Date()
  const startDate = new Date(endDate.getTime() - days * 24 * 60 * 60 * 1000)
  const result = await Health.queryWorkouts({
    startDate: startDate.toISOString(),
    endDate: endDate.toISOString(),
  })

  return result.workouts
    .filter((workout) => belongsToProvider(workout, provider))
    .map((workout) => {
      const platformId = workout.platformId || `${workout.workoutType}:${workout.startDate}`
      const energy = Number(workout.totalEnergyBurned)
      const distance = Number(workout.totalDistance)
      return {
        id: `${provider}:${platformId}`,
        provider,
        platformId: workout.platformId,
        workoutType: workout.workoutType,
        exerciseName: wearableWorkoutLabel(workout.workoutType),
        startDate: workout.startDate,
        endDate: workout.endDate,
        durationSeconds: Math.max(0, Math.round(Number(workout.duration) || 0)),
        totalEnergyBurned: Number.isFinite(energy) && energy > 0 ? energy : undefined,
        totalDistanceMeters: Number.isFinite(distance) && distance > 0 ? distance : undefined,
        sourceName: workout.sourceName,
        sourceId: workout.sourceId,
        importedAt: new Date().toISOString(),
      } satisfies WearableWorkout
    })
    .sort((a, b) => new Date(b.startDate).getTime() - new Date(a.startDate).getTime())
}

export async function connectAndReadProvider(provider: HealthConnectProvider) {
  const access = await requestHealthConnectAccess()
  if (!access.available) {
    return {
      provider,
      connected: false,
      message: access.reason || 'Health Connect no está disponible.',
    } satisfies HealthSnapshot
  }
  return readProviderSnapshot(provider)
}

export async function openHealthConnectSettings() {
  await Health.openHealthConnectSettings()
}
