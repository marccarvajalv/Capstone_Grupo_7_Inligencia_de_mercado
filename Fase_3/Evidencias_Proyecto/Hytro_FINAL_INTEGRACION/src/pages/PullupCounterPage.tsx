import { useCallback, useEffect, useRef, useState } from 'react'
import { Link, useLocation, useSearchParams } from 'react-router-dom'
import { SwitchCamera } from 'lucide-react'
import { Button } from '../components/ui'
import { useI18n } from '../i18n'
import { syncWorkoutToLiveIntegrations } from '../lib/fitnessIntegrations'
import { cn } from '../lib/utils'
import type { RepExercise } from '../lib/poseRepCounter'
import { useApp } from '../store/AppContext'

type PoseRepCounter = Awaited<
  ReturnType<(typeof import('../lib/poseRepCounter'))['createPoseRepCounter']>
>
type RepFrameResult = ReturnType<PoseRepCounter['processVideoFrame']>
type RepPhase = RepFrameResult['phase']
type WatchDetectModels = Awaited<
  ReturnType<(typeof import('../lib/watchDetect'))['loadWatchDetectModels']>
>
type WatchDetection = Awaited<
  ReturnType<(typeof import('../lib/watchDetect'))['detectWatchInVideo']>
>

type Facing = 'user' | 'environment'
type GateStage = 'watch' | 'armed' | 'counting'

export function PullupCounterPage() {
  const { t } = useI18n()
  const { state, markFitnessSynced } = useApp()
  const [params] = useSearchParams()
  const location = useLocation()
  const sessionStartedAt = useRef<number>(Date.now())
  const [fitnessMsg, setFitnessMsg] = useState<string | null>(null)
  const initialExercise: RepExercise = (() => {
    const q = params.get('exercise')
    if (q === 'burpee' || location.pathname.includes('/burpees')) return 'burpee'
    if (q === 'pushup' || location.pathname.includes('/pushups')) return 'pushup'
    return 'pullup'
  })()

  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const counterRef = useRef<PoseRepCounter | null>(null)
  const watchModelsRef = useRef<WatchDetectModels | null>(null)
  const watchApiRef = useRef<typeof import('../lib/watchDetect') | null>(null)
  const flashTimer = useRef(0)
  const stageRef = useRef<GateStage>('watch')
  const watchUnlockedRef = useRef(false)
  const facingRef = useRef<Facing>('user')
  const drawOverlayRef = useRef<typeof import('../lib/poseOverlay')['drawPoseOverlay'] | null>(
    null,
  )

  const [facing, setFacing] = useState<Facing>('user')
  const [exercise, setExercise] = useState<RepExercise>(initialExercise)
  const [camError, setCamError] = useState(false)
  const [switchingCam, setSwitchingCam] = useState(false)
  const [watchStatus, setWatchStatus] = useState<'loading' | 'ready' | 'error'>('loading')
  const [poseStatus, setPoseStatus] = useState<'idle' | 'loading' | 'ready' | 'error'>('idle')
  const [stage, setStage] = useState<GateStage>('watch')
  const [watchHit, setWatchHit] = useState<WatchDetection | null>(null)
  const [frame, setFrame] = useState<RepFrameResult | null>(null)
  const [flash, setFlash] = useState(false)
  const [starting, setStarting] = useState(false)

  useEffect(() => {
    stageRef.current = stage
  }, [stage])

  useEffect(() => {
    facingRef.current = facing
  }, [facing])

  const attachStream = useCallback(async (mode: Facing) => {
    streamRef.current?.getTracks().forEach((tr) => tr.stop())
    streamRef.current = null
    const s = await navigator.mediaDevices.getUserMedia({
      video: { facingMode: { ideal: mode }, width: { ideal: 960 }, height: { ideal: 1280 } },
      audio: false,
    })
    streamRef.current = s
    if (videoRef.current) {
      videoRef.current.srcObject = s
      await videoRef.current.play()
    }
  }, [])

  const flipCamera = async () => {
    if (switchingCam) return
    setSwitchingCam(true)
    setCamError(false)
    const next: Facing = facing === 'user' ? 'environment' : 'user'
    try {
      await attachStream(next)
      setFacing(next)
    } catch {
      try {
        await attachStream(facing)
      } catch {
        setCamError(true)
      }
    } finally {
      setSwitchingCam(false)
    }
  }

  useEffect(() => {
    let cancelled = false
    let raf = 0
    let lastWatchRun = 0

    const boot = async () => {
      try {
        await attachStream(facingRef.current)
        if (cancelled) return
        setCamError(false)
      } catch {
        if (!cancelled) setCamError(true)
        return
      }

      try {
        const api = await import('../lib/watchDetect')
        if (cancelled) return
        watchApiRef.current = api
        const models = await api.loadWatchDetectModels()
        if (cancelled) return
        watchModelsRef.current = models
        setWatchStatus('ready')
      } catch {
        if (!cancelled) setWatchStatus('error')
        return
      }

      const loop = () => {
        if (cancelled) return
        raf = requestAnimationFrame(loop)
        const video = videoRef.current
        const canvas = canvasRef.current
        if (!video || video.readyState < 2) return
        const now = performance.now()
        const currentStage = stageRef.current

        if (
          !watchUnlockedRef.current &&
          currentStage !== 'counting' &&
          watchModelsRef.current &&
          watchApiRef.current
        ) {
          if (now - lastWatchRun >= 280) {
            lastWatchRun = now
            void watchApiRef.current
              .detectWatchInVideo(watchModelsRef.current, video)
              .then((result) => {
                if (cancelled || watchUnlockedRef.current) return
                if (result.detected) {
                  watchUnlockedRef.current = true
                  setWatchHit(result)
                  setStage('armed')
                }
              })
              .catch(() => {
                /* drop */
              })
          }
        }

        if (currentStage === 'counting' && counterRef.current) {
          const result = counterRef.current.processVideoFrame(video, now)
          setFrame(result)
          if (canvas && drawOverlayRef.current) {
            drawOverlayRef.current(canvas, video, result.landmarks, {
              formOk: result.formOk,
              phase: result.phase,
              mirrored: facingRef.current === 'user',
            })
          }
          if (result.countedThisFrame) {
            setFlash(true)
            window.clearTimeout(flashTimer.current)
            flashTimer.current = window.setTimeout(() => setFlash(false), 900)
          }
        } else if (canvas) {
          const ctx = canvas.getContext('2d')
          ctx?.clearRect(0, 0, canvas.width, canvas.height)
        }
      }
      raf = requestAnimationFrame(loop)
    }

    void boot()

    return () => {
      cancelled = true
      cancelAnimationFrame(raf)
      window.clearTimeout(flashTimer.current)
      streamRef.current?.getTracks().forEach((tr) => tr.stop())
      streamRef.current = null
      counterRef.current?.close()
      counterRef.current = null
    }
  }, [attachStream])

  const startCounting = async () => {
    if (stage !== 'armed' || !watchUnlockedRef.current || starting) return
    setStarting(true)
    setPoseStatus('loading')
    try {
      const [{ createPoseRepCounter }, { drawPoseOverlay }] = await Promise.all([
        import('../lib/poseRepCounter'),
        import('../lib/poseOverlay'),
      ])
      drawOverlayRef.current = drawPoseOverlay
      if (counterRef.current) {
        counterRef.current.setExercise(exercise)
        counterRef.current.reset()
      } else {
        const counter = await createPoseRepCounter(exercise)
        counterRef.current = counter
      }
      setPoseStatus('ready')
      sessionStartedAt.current = Date.now()
      setFitnessMsg(null)
      setStage('counting')
    } catch {
      setPoseStatus('error')
    } finally {
      setStarting(false)
    }
  }

  const endSession = () => {
    const reps = frame?.reps ?? counterRef.current?.count ?? 0
    const durationSeconds = Math.max(
      1,
      Math.round((Date.now() - sessionStartedAt.current) / 1000),
    )
    const exerciseLabel =
      exercise === 'burpee'
        ? t('pullup.exerciseBurpee')
        : exercise === 'pushup'
          ? t('pullup.exercisePushup')
          : t('pullup.exercisePullup')

    counterRef.current?.reset()
    setFrame(null)
    setFlash(false)
    setPoseStatus('idle')
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
    setStage(watchUnlockedRef.current ? 'armed' : 'watch')

    if (reps > 0) {
      const connected = state.devices
        .filter((d) => d.status === 'connected' || d.status === 'mock')
        .map((d) => d.provider)
      void syncWorkoutToLiveIntegrations(
        {
          exercise,
          exerciseLabel,
          reps,
          durationSeconds,
          endedAt: new Date().toISOString(),
        },
        connected,
      ).then((result) => {
        if (result.attempted.length) markFitnessSynced(result.attempted)
        setFitnessMsg(t(result.messageKey))
        window.setTimeout(() => setFitnessMsg(null), 4500)
      })
    } else {
      setFitnessMsg(null)
    }
    sessionStartedAt.current = Date.now()
  }

  const rescanWatch = () => {
    watchUnlockedRef.current = false
    setWatchHit(null)
    setStage('watch')
    setFrame(null)
    setFlash(false)
    counterRef.current?.reset()
    setPoseStatus('idle')
  }

  const selectExercise = (ex: RepExercise) => {
    setExercise(ex)
    if (stage === 'counting') {
      counterRef.current?.setExercise(ex)
      setFrame(null)
      setFlash(false)
    } else if (counterRef.current) {
      counterRef.current.setExercise(ex)
    }
  }

  const phase: RepPhase = frame?.phase ?? 'unknown'
  const phaseLabel =
    phase === 'up'
      ? t('pullup.phaseUp')
      : phase === 'down'
        ? t('pullup.phaseDown')
        : t('pullup.phaseUnknown')

  const formCoach = (() => {
    if (stage !== 'counting') return null
    if (!frame?.poseDetected) return t('pullup.coachNoPose')
    if (!frame.formOk) {
      if (frame.formHint === 'not_floor') return t('pullup.coachFloor')
      if (frame.formHint === 'raise_arms') return t('pullup.raiseArms')
      if (frame.formHint === 'need_stand') return t('pullup.coachBurpeeStand')
      return t('pullup.coachPlank')
    }
    if (exercise === 'burpee') {
      if (phase === 'up') return t('pullup.coachBurpeeDown')
      if (phase === 'down') return t('pullup.coachBurpeeUp')
      return t('pullup.coachHold')
    }
    if (exercise === 'pushup') {
      if (phase === 'up') return t('pullup.coachPushDown')
      if (phase === 'down') return t('pullup.coachPushUp')
      return t('pullup.coachHold')
    }
    if (phase === 'down') return t('pullup.coachPullUp')
    if (phase === 'up') return t('pullup.coachPullDown')
    return t('pullup.coachHold')
  })()

  const canStart = stage === 'armed' && !starting && !camError
  const mirror = facing === 'user'
  const countedLabel =
    exercise === 'burpee'
      ? t('pullup.burpeeCounted')
      : exercise === 'pushup'
        ? t('pullup.pushupCounted')
        : t('pullup.counted')
  const demoHint =
    exercise === 'burpee'
      ? t('pullup.burpeeDemoHint')
      : exercise === 'pushup'
        ? t('pullup.pushupDemoHint')
        : t('pullup.demoHint')

  return (
    <div className="-mx-4 -mt-4 relative min-h-[85dvh] bg-black">
      {!camError ? (
        <>
          <video
            ref={videoRef}
            className={cn(
              'absolute inset-0 h-full w-full object-cover',
              mirror && 'scale-x-[-1]',
            )}
            muted
            playsInline
          />
          <canvas
            ref={canvasRef}
            className="pointer-events-none absolute inset-0 h-full w-full"
          />
        </>
      ) : (
        <div className="absolute inset-0 bg-gradient-to-b from-[#1b2430] to-black" />
      )}
      <div className="pointer-events-none absolute inset-0 bg-black/15" />

      <div className="absolute left-3 right-3 top-3 z-10 flex items-start justify-between gap-2">
        <div>
          <p className="rounded-lg bg-black/60 px-2 py-1 text-[10px] uppercase tracking-wider text-plasma">
            {t('pullup.badge')}
          </p>
          <h1 className="mt-1 text-lg font-semibold text-bone drop-shadow">{t('pullup.title')}</h1>
        </div>
        <div className="flex items-center gap-2">
          <button
            type="button"
            onClick={() => void flipCamera()}
            disabled={switchingCam || camError}
            className="rounded-xl border border-white/20 bg-black/50 p-2 text-bone disabled:opacity-40"
            aria-label={t('pullup.flipCamera')}
            title={t('pullup.flipCamera')}
          >
            <SwitchCamera className="h-5 w-5" />
          </button>
          <Link
            to="/app/home"
            className="rounded-xl border border-white/20 bg-black/50 px-3 py-1.5 text-xs text-bone"
          >
            {t('common.close')}
          </Link>
        </div>
      </div>

      <div className="absolute inset-x-3 top-[4.5rem] z-10 flex flex-col items-center gap-2">
        <div className="flex w-full max-w-sm gap-1.5">
          {(
            [
              ['pullup', t('pullup.exercisePullup')],
              ['pushup', t('pullup.exercisePushup')],
              ['burpee', t('pullup.exerciseBurpee')],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              onClick={() => selectExercise(id)}
              className={cn(
                'flex-1 rounded-xl border px-2 py-2 text-[11px] font-semibold',
                exercise === id
                  ? 'border-bio bg-bio/25 text-bio'
                  : 'border-white/20 bg-black/50 text-ghost',
              )}
            >
              {label}
            </button>
          ))}
        </div>
        <p className="text-[10px] text-muted">
          {facing === 'user' ? t('pullup.cameraFront') : t('pullup.cameraBack')}
        </p>

        {watchStatus === 'loading' && (
          <p className="rounded-full bg-black/70 px-3 py-1.5 text-xs text-ghost">
            {t('pullup.watchLoading')}
          </p>
        )}
        {watchStatus === 'error' && (
          <p className="rounded-lg bg-arterial/90 px-3 py-2 text-center text-xs text-white">
            {t('pullup.watchModelError')}
          </p>
        )}
        {camError && (
          <p className="rounded-lg bg-black/70 px-3 py-2 text-center text-sm text-ghost">
            {t('pullup.camUnavailable')}
          </p>
        )}

        {stage === 'watch' && watchStatus === 'ready' && !camError && (
          <p className="rounded-full bg-black/70 px-3 py-1.5 text-xs text-ghost">
            {t('pullup.watchScanning')}
          </p>
        )}

        {stage === 'armed' && watchHit && (
          <div
            className="w-full max-w-sm rounded-2xl border-2 border-bio bg-bio/95 px-4 py-3 text-center shadow-[0_0_24px_rgba(0,230,118,0.55)]"
            role="status"
            aria-live="assertive"
          >
            <p className="text-lg font-bold tracking-wide text-black">{t('cuff.watchDetected')}</p>
            <p className="mt-1 text-xs font-medium text-black/80">{t('pullup.watchUnlockedSticky')}</p>
          </div>
        )}

        {stage === 'watch' && (
          <p className="rounded-lg bg-black/55 px-2 py-1 text-center text-[11px] text-bone/90">
            {t('pullup.watchGateHint')}
          </p>
        )}

        {poseStatus === 'loading' && (
          <p className="rounded-full bg-black/70 px-3 py-1.5 text-xs text-ghost">
            {t('pullup.loadingModel')}
          </p>
        )}
        {poseStatus === 'error' && (
          <p className="rounded-lg bg-arterial/90 px-3 py-2 text-center text-xs text-white">
            {t('pullup.modelError')}
          </p>
        )}

        {stage === 'counting' && formCoach && (
          <p
            className={cn(
              'w-full max-w-sm rounded-xl px-3 py-2 text-center text-sm font-semibold shadow',
              frame?.formOk
                ? 'bg-plasma/90 text-black'
                : 'bg-arterial/90 text-white',
            )}
          >
            {formCoach}
          </p>
        )}

        {flash && (
          <div
            className="w-full max-w-sm animate-pulse rounded-2xl border-2 border-bio bg-bio/95 px-4 py-3 text-center shadow-[0_0_28px_rgba(0,230,118,0.55)]"
            role="status"
            aria-live="assertive"
          >
            <p className="text-lg font-bold text-black">{countedLabel}</p>
          </div>
        )}
      </div>

      <div className="absolute inset-x-4 bottom-6 z-10 space-y-3">
        {fitnessMsg ? (
          <p
            className="rounded-xl border border-bio/40 bg-bio/15 px-3 py-2 text-center text-xs text-bio"
            role="status"
          >
            {fitnessMsg}
          </p>
        ) : null}
        {stage !== 'counting' ? (
          <div className="rounded-2xl border border-white/15 bg-black/70 p-4 backdrop-blur">
            <p className="text-sm font-medium text-bone">{t('pullup.watchGateTitle')}</p>
            <p className="mt-2 text-xs leading-relaxed text-ghost">{t('pullup.watchGateBodySticky')}</p>
            <Button
              className="mt-4 w-full"
              size="lg"
              disabled={!canStart}
              onClick={() => void startCounting()}
            >
              {starting ? t('common.loading') : t('pullup.startCounting')}
            </Button>
            {!canStart && watchStatus === 'ready' && (
              <p className="mt-2 text-center text-[11px] text-arterial">
                {t('pullup.startBlocked')}
              </p>
            )}
          </div>
        ) : (
          <div className="rounded-2xl border border-white/15 bg-black/70 p-4 backdrop-blur">
            <div className="mb-2 flex items-center justify-between gap-2">
              <span
                className={cn(
                  'rounded-full px-2 py-0.5 text-[10px] font-semibold uppercase tracking-wide',
                  frame?.formOk ? 'bg-bio/20 text-bio' : 'bg-arterial/25 text-arterial',
                )}
              >
                {frame?.formOk ? t('pullup.skeletonOk') : t('pullup.skeletonWait')}
              </span>
              <span className="text-[10px] text-muted">{t('pullup.countingActive')}</span>
            </div>
            <div className="flex items-end justify-between gap-3">
              <div>
                <p className="text-[10px] uppercase tracking-wider text-muted">{t('pullup.repsLabel')}</p>
                <p className="num text-5xl font-semibold text-bio">{frame?.reps ?? 0}</p>
              </div>
              <div className="text-right">
                <p className="text-[10px] uppercase tracking-wider text-muted">{t('pullup.phaseLabel')}</p>
                <p
                  className={cn(
                    'text-xl font-semibold',
                    phase === 'up' ? 'text-plasma' : phase === 'down' ? 'text-bone' : 'text-ghost',
                  )}
                >
                  {phaseLabel}
                </p>
                {frame?.poseDetected ? (
                  <p className="mt-1 text-[11px] text-muted">
                    {t('pullup.elbow', { deg: Math.round(frame.elbowAngleDeg) })}
                  </p>
                ) : (
                  <p className="mt-1 text-[11px] text-muted">{t('pullup.noPose')}</p>
                )}
              </div>
            </div>
            <p className="mt-3 text-xs leading-relaxed text-ghost">{demoHint}</p>
          </div>
        )}

        <div className="flex gap-2">
          {stage === 'counting' ? (
            <>
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => {
                  counterRef.current?.reset()
                  setFrame((f) => (f ? { ...f, reps: 0, countedThisFrame: false } : null))
                  setFlash(false)
                }}
              >
                {t('pullup.reset')}
              </Button>
              <Button variant="outline" className="flex-1" onClick={endSession}>
                {t('pullup.endSession')}
              </Button>
            </>
          ) : (
            <Button variant="secondary" className="flex-1" onClick={rescanWatch}>
              {t('pullup.rescanWatch')}
            </Button>
          )}
          <Link to="/app/workout" className="flex-1">
            <Button className="w-full" variant="outline">
              {t('pullup.toWorkout')}
            </Button>
          </Link>
        </div>
      </div>
    </div>
  )
}
