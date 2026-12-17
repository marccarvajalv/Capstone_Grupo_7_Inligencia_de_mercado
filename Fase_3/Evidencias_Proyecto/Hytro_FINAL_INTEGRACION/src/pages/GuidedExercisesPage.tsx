import { useCallback, useEffect, useMemo, useRef, useState } from 'react'
import { Link } from 'react-router-dom'
import { CheckCircle2, RotateCcw, SwitchCamera, XCircle } from 'lucide-react'
import { Button, Panel, SectionTitle } from '../components/ui'
import { drawPoseOverlay } from '../lib/poseOverlay'
import {
  createGuidedPoseCounter,
  type GuidedExerciseId,
  type GuidedFrameResult,
} from '../lib/guidedPoseCounter'
import { cn } from '../lib/utils'
import { useApp } from '../store/AppContext'

type Stage = 'select' | 'setup' | 'camera' | 'ready' | 'countdown' | 'active' | 'summary'
type Facing = 'user' | 'environment'

const EXERCISES: Record<
  GuidedExerciseId,
  {
    name: string
    subtitle: string
    muscleGroup: 'chest' | 'quads' | 'posterior' | 'core'
    mode: 'reps' | 'hold'
    preferredView: 'front' | 'side' | 'diagonal'
    setup: string[]
  }
> = {
  pushup: {
    name: 'Flexiones',
    subtitle: 'Pecho, tríceps y hombros · Repeticiones',
    muscleGroup: 'chest',
    mode: 'reps',
    preferredView: 'side',
    setup: [
      'Recomendado: ubica el teléfono de lado o a 45°.',
      'Asegúrate de que hombros, cadera y pies se vean completos.',
      'Deja suficiente espacio para realizar la flexión sin salir del encuadre.',
    ],
  },
  squat: {
    name: 'Sentadillas',
    subtitle: 'Cuádriceps y glúteos · Repeticiones',
    muscleGroup: 'quads',
    mode: 'reps',
    preferredView: 'front',
    setup: [
      'Recomendado: ubica el teléfono de frente o a 45°.',
      'Deben verse hombros, cadera, rodillas y tobillos.',
      'Mantén el teléfono estable durante toda la serie.',
    ],
  },
  lunge: {
    name: 'Zancadas',
    subtitle: 'Piernas y estabilidad · Repeticiones',
    muscleGroup: 'posterior',
    mode: 'reps',
    preferredView: 'diagonal',
    setup: [
      'Recomendado: ubica el teléfono de lado o a 45°.',
      'Deja visibles ambas piernas completas y el tronco.',
      'Mantén una base estable y alterna de forma controlada.',
    ],
  },
  plank: {
    name: 'Plancha',
    subtitle: 'Core · Control por tiempo',
    muscleGroup: 'core',
    mode: 'hold',
    preferredView: 'side',
    setup: [
      'Recomendado: ubica el teléfono de lado.',
      'Deben verse hombros, cadera y tobillos.',
      'Mantén el cuerpo alineado mientras la app controla el tiempo.',
    ],
  },
}

function feedbackText(frame: GuidedFrameResult | null, exercise: GuidedExerciseId) {
  if (!frame?.poseDetected) return 'Colócate dentro del encuadre'
  switch (frame.feedback) {
    case 'adjust_frame':
      return 'Ajusta la cámara: falta parte del cuerpo'
    case 'go_deeper':
      if (exercise === 'pushup') return 'Baja un poco más el pecho'
      if (exercise === 'squat') return 'Baja un poco más la cadera'
      if (exercise === 'lunge') return 'Flexiona un poco más ambas rodillas'
      return 'Completa un poco más el recorrido'
    case 'keep_body_straight':
      if (exercise === 'pushup') return 'Mantén hombros, cadera y tobillos alineados'
      if (exercise === 'squat') return 'Mantén rodillas y tronco alineados'
      if (exercise === 'lunge') return 'Mantén el tronco estable y la rodilla alineada'
      if (exercise === 'plank') return 'Mantén hombros, cadera y tobillos alineados'
      return 'Mantén mejor la alineación corporal'
    case 'good_rep':
      return '✓ Repetición válida'
    case 'good_hold':
      return '✓ Posición correcta'
    default:
      return frame.formOk ? '✓ Buena ejecución' : 'Ajusta tu posición'
  }
}


function feedbackFromCode(code: GuidedFrameResult['feedback'], exercise: GuidedExerciseId) {
  return feedbackText({
    exercise,
    poseDetected: true,
    ready: true,
    formOk: false,
    phase: 'unknown',
    reps: 0,
    invalidReps: 0,
    countedThisFrame: false,
    invalidThisFrame: false,
    feedback: code,
    techniqueScore: 0,
    landmarks: null,
    orientation: 'unknown',
  }, exercise)
}

function orientationLabel(value: GuidedFrameResult['orientation']) {
  if (value === 'front') return 'De frente'
  if (value === 'side') return 'De lado'
  if (value === 'diagonal') return 'A 45° / diagonal'
  return 'Sin determinar'
}

function preferredOrientationText(exercise: GuidedExerciseId) {
  if (exercise === 'squat') return 'Frente o 45°'
  if (exercise === 'lunge') return 'Lado o 45°'
  return 'De lado'
}

function orientationAdvice(frame: GuidedFrameResult | null, exercise: GuidedExerciseId) {
  if (!frame?.poseDetected) return `Orientación recomendada: ${preferredOrientationText(exercise)}`
  if (exercise === 'pushup' || exercise === 'plank') {
    if (frame.orientation === 'front') return 'Para este ejercicio tendrás mejor detección si giras de lado'
  }
  if (exercise === 'lunge' && frame.orientation === 'front') {
    return 'Gira un poco a 45° o de lado para ver mejor rodilla y cadera'
  }
  return `Orientación detectada: ${orientationLabel(frame.orientation)}`
}

export function GuidedExercisesPage() {
  const { state, addSession } = useApp()
  const [stage, setStage] = useState<Stage>('select')
  const [exercise, setExercise] = useState<GuidedExerciseId>('pushup')
  const [facing, setFacing] = useState<Facing>('user')
  const [camError, setCamError] = useState<string | null>(null)
  const [frame, setFrame] = useState<GuidedFrameResult | null>(null)
  const [countdown, setCountdown] = useState(3)
  const [elapsedSeconds, setElapsedSeconds] = useState(0)
  const [summary, setSummary] = useState<{
    reps: number
    invalidReps: number
    durationSeconds: number
    techniqueScore: number
    mainFeedback: string
  } | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const canvasRef = useRef<HTMLCanvasElement>(null)
  const streamRef = useRef<MediaStream | null>(null)
  const counterRef = useRef<Awaited<ReturnType<typeof createGuidedPoseCounter>> | null>(null)
  const rafRef = useRef(0)
  const sessionStartedAt = useRef(0)
  const activeRef = useRef(false)
  const feedbackCountsRef = useRef<Record<string, number>>({})
  const facingRef = useRef<Facing>('user')

  const config = EXERCISES[exercise]

  useEffect(() => {
    facingRef.current = facing
  }, [facing])

  const stopCamera = useCallback(() => {
    cancelAnimationFrame(rafRef.current)
    streamRef.current?.getTracks().forEach((track) => track.stop())
    streamRef.current = null
    counterRef.current?.close()
    counterRef.current = null
    const canvas = canvasRef.current
    const ctx = canvas?.getContext('2d')
    if (canvas && ctx) ctx.clearRect(0, 0, canvas.width, canvas.height)
  }, [])

  useEffect(() => () => stopCamera(), [stopCamera])

  const attachCamera = useCallback(async (mode: Facing) => {
    streamRef.current?.getTracks().forEach((track) => track.stop())
    const stream = await navigator.mediaDevices.getUserMedia({
      video: {
        facingMode: { ideal: mode },
        width: { ideal: 960 },
        height: { ideal: 1280 },
      },
      audio: false,
    })
    streamRef.current = stream
    if (videoRef.current) {
      videoRef.current.srcObject = stream
      await videoRef.current.play()
    }
  }, [])

  const beginCamera = async () => {
    setCamError(null)
    setFrame(null)
    setStage('camera')
    try {
      await attachCamera(facing)
      counterRef.current = await createGuidedPoseCounter(exercise)

      const loop = () => {
        const video = videoRef.current
        const canvas = canvasRef.current
        const counter = counterRef.current
        if (video && counter && video.readyState >= 2) {
          const result = counter.process(video, performance.now())
          setFrame(result)
          if (activeRef.current && ['go_deeper', 'keep_body_straight', 'adjust_frame'].includes(result.feedback)) {
            feedbackCountsRef.current[result.feedback] = (feedbackCountsRef.current[result.feedback] ?? 0) + 1
          }
          if (canvas) {
            drawPoseOverlay(canvas, video, result.landmarks, {
              formOk: result.formOk,
              phase: result.phase === 'hold' ? 'unknown' : result.phase,
              mirrored: facingRef.current === 'user',
            })
          }
        }
        rafRef.current = requestAnimationFrame(loop)
      }
      rafRef.current = requestAnimationFrame(loop)
    } catch {
      setCamError('No fue posible abrir la cámara. Revisa el permiso de cámara e inténtalo nuevamente.')
    }
  }

  const flipCamera = async () => {
    const next: Facing = facing === 'user' ? 'environment' : 'user'
    try {
      await attachCamera(next)
      setFacing(next)
    } catch {
      setCamError('No fue posible cambiar de cámara.')
    }
  }

  const beginCountdown = () => {
    if (!frame?.ready) return
    setStage('ready')
  }

  useEffect(() => {
    if (stage !== 'ready') return
    const id = window.setTimeout(() => {
      setCountdown(3)
      setStage('countdown')
    }, 1000)
    return () => window.clearTimeout(id)
  }, [stage])

  useEffect(() => {
    if (stage !== 'countdown') return
    if (countdown <= 0) {
      counterRef.current?.reset(exercise)
      activeRef.current = true
      sessionStartedAt.current = Date.now()
      feedbackCountsRef.current = {}
      setElapsedSeconds(0)
      setStage('active')
      return
    }
    const id = window.setTimeout(() => setCountdown((value) => value - 1), 900)
    return () => window.clearTimeout(id)
  }, [countdown, exercise, stage])

  useEffect(() => {
    if (stage !== 'active') return
    const id = window.setInterval(() => {
      setElapsedSeconds(Math.max(0, Math.floor((Date.now() - sessionStartedAt.current) / 1000)))
    }, 500)
    return () => window.clearInterval(id)
  }, [stage])

  const finish = () => {
    activeRef.current = false
    const durationSeconds = Math.max(1, Math.round((Date.now() - sessionStartedAt.current) / 1000))
    const reps = frame?.reps ?? 0
    const invalidReps = frame?.invalidReps ?? 0
    const techniqueScore = frame?.techniqueScore ?? 0
    const correctionEntries = Object.entries(feedbackCountsRef.current).sort((a, b) => b[1] - a[1])
    const dominantFeedback = correctionEntries[0]?.[0]
    const mainFeedback = dominantFeedback
      ? feedbackFromCode(dominantFeedback as GuidedFrameResult['feedback'], exercise)
      : techniqueScore >= 85
        ? 'Buena ejecución general'
        : techniqueScore >= 65
          ? 'Ejecución correcta con aspectos por mejorar'
          : 'Revisa el encuadre y la técnica antes de repetir'

    addSession({
      exerciseId: `guided_${exercise}`,
      exerciseName: config.name,
      muscleGroup: config.muscleGroup,
      sets: [
        {
          setNumber: 1,
          reps,
          durationSeconds,
          restSeconds: 0,
          targetReps: reps,
        },
      ],
      totalDurationSeconds: durationSeconds,
      avgTensionScore: 0,
      pressureMmhg: 0,
      type: 'guided',
      goalArchetype: state.goal?.archetype ?? 'general_fitness',
      guidedMetrics: {
        mode: config.mode,
        validReps: reps,
        invalidReps,
        techniqueScore,
        mainFeedback,
      },
    })

    stopCamera()
    setSummary({ reps, invalidReps, durationSeconds, techniqueScore, mainFeedback })
    setStage('summary')
  }

  const resetFlow = () => {
    stopCamera()
    setFrame(null)
    setSummary(null)
    setElapsedSeconds(0)
    feedbackCountsRef.current = {}
    setStage('select')
  }

  const clock = useMemo(() => {
    const min = Math.floor(elapsedSeconds / 60)
    const sec = elapsedSeconds % 60
    return `${String(min).padStart(2, '0')}:${String(sec).padStart(2, '0')}`
  }, [elapsedSeconds])

  if (stage === 'select') {
    return (
      <div className="space-y-4 animate-slide-up">
        <SectionTitle
          title="Ejercicios guiados"
          subtitle="Análisis de movimiento en el dispositivo. La cámara guía la técnica y cuenta repeticiones sin necesidad de reloj."
        />
        <div className="grid gap-3">
          {(Object.entries(EXERCISES) as Array<[GuidedExerciseId, (typeof EXERCISES)[GuidedExerciseId]]>).map(
            ([id, item]) => (
              <button
                key={id}
                type="button"
                className="rounded-2xl border border-border bg-bg-panel p-4 text-left hover:border-plasma/50"
                onClick={() => {
                  setExercise(id)
                  setStage('setup')
                }}
              >
                <p className="font-semibold text-bone">{item.name}</p>
                <p className="mt-1 text-sm text-ghost">{item.subtitle}</p>
              </button>
            ),
          )}
        </div>
        <p className="text-xs leading-relaxed text-muted">
          La orientación automática es una ayuda técnica y no sustituye la evaluación de un profesional.
        </p>
      </div>
    )
  }

  if (stage === 'setup') {
    return (
      <div className="space-y-4 animate-slide-up">
        <SectionTitle title={config.name} subtitle="Preparación de cámara" />
        <Panel>
          <p className="font-medium">Antes de comenzar</p>
          <ul className="mt-3 space-y-2 text-sm text-ghost">
            {config.setup.map((item) => (
              <li key={item} className="flex gap-2">
                <span className="text-plasma">•</span>
                <span>{item}</span>
              </li>
            ))}
          </ul>
        </Panel>
        <Button className="w-full" size="lg" onClick={() => void beginCamera()}>
          Activar cámara
        </Button>
        <Button className="w-full" variant="secondary" onClick={() => setStage('select')}>
          Volver
        </Button>
      </div>
    )
  }

  if (stage === 'summary' && summary) {
    return (
      <div className="space-y-4 animate-slide-up">
        <SectionTitle title="Sesión completada" subtitle={config.name} />
        <Panel>
          <div className="grid grid-cols-2 gap-3">
            <div>
              <p className="text-xs text-muted">{config.mode === 'hold' ? 'Tiempo' : 'Repeticiones válidas'}</p>
              <p className="num mt-1 text-3xl text-bio">
                {config.mode === 'hold' ? `${summary.durationSeconds}s` : summary.reps}
              </p>
            </div>
            <div>
              <p className="text-xs text-muted">Técnica</p>
              <p className="num mt-1 text-3xl text-plasma">{summary.techniqueScore}%</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-2 gap-3 border-t border-border pt-4">
            <div>
              <p className="text-xs text-muted">Duración</p>
              <p className="num mt-1 text-lg text-bone">
                {String(Math.floor(summary.durationSeconds / 60)).padStart(2, '0')}:
                {String(summary.durationSeconds % 60).padStart(2, '0')}
              </p>
            </div>
            {config.mode === 'reps' ? (
              <div>
                <p className="text-xs text-muted">Intentos incompletos</p>
                <p className="num mt-1 text-lg text-bone">{summary.invalidReps}</p>
              </div>
            ) : null}
          </div>
          <div className="mt-4 rounded-xl border border-border bg-bg-elevated p-3">
            <p className="text-xs uppercase tracking-wider text-muted">Principal corrección</p>
            <p className="mt-1 text-sm text-bone">{summary.mainFeedback}</p>
          </div>
          <p className="mt-3 text-xs text-muted">
            La sesión ya quedó guardada en Progreso junto con el resto de tu historial.
          </p>
        </Panel>
        <Link to="/app/progress">
          <Button className="w-full">Ver historial</Button>
        </Link>
        <Button className="w-full" variant="secondary" onClick={resetFlow}>
          Otro ejercicio
        </Button>
      </div>
    )
  }

  return (
    <div className="-mx-4 -mt-4 relative min-h-[86dvh] overflow-hidden bg-black">
      <video
        ref={videoRef}
        muted
        playsInline
        className={cn(
          'absolute inset-0 h-full w-full object-cover',
          facing === 'user' && 'scale-x-[-1]',
        )}
      />
      <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full" />
      <div className="pointer-events-none absolute inset-0 bg-black/15" />

      <div className="absolute left-3 right-3 top-3 z-10 flex items-start justify-between gap-2">
        <div className="rounded-xl bg-black/65 px-3 py-2">
          <p className="text-[10px] uppercase tracking-[0.16em] text-plasma">Ejercicio guiado</p>
          <p className="font-semibold text-bone">{config.name}</p>
        </div>
        <div className="flex gap-2">
          <button
            type="button"
            onClick={() => void flipCamera()}
            className="rounded-xl border border-white/20 bg-black/60 p-2 text-bone"
            aria-label="Cambiar cámara"
          >
            <SwitchCamera className="h-5 w-5" />
          </button>
          <button
            type="button"
            onClick={resetFlow}
            className="rounded-xl border border-white/20 bg-black/60 px-3 py-2 text-xs text-bone"
          >
            Cerrar
          </button>
        </div>
      </div>

      {camError ? (
        <div className="absolute inset-x-4 top-28 z-20 rounded-2xl border border-arterial bg-black/80 p-4 text-sm text-arterial">
          {camError}
        </div>
      ) : null}

      {stage === 'ready' ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45">
          <div className="rounded-2xl border border-bio/40 bg-black/75 px-6 py-5 text-center backdrop-blur">
            <CheckCircle2 className="mx-auto h-9 w-9 text-bio" />
            <p className="mt-2 text-lg font-semibold text-bone">Posición lista</p>
            <p className="mt-1 text-sm text-ghost">Prepárate</p>
          </div>
        </div>
      ) : null}

      {stage === 'countdown' ? (
        <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45">
          <span className="num text-8xl font-bold text-bio">{countdown || '¡YA!'}</span>
        </div>
      ) : null}

      <div className="absolute inset-x-4 bottom-6 z-10 space-y-3">
        {stage === 'camera' ? (
          <Panel className="border-white/15 bg-black/75 backdrop-blur">
            <div className="flex items-center gap-2">
              {frame?.ready ? (
                <CheckCircle2 className="h-5 w-5 text-bio" />
              ) : (
                <XCircle className="h-5 w-5 text-arterial" />
              )}
              <div>
                <p className="font-medium text-bone">
                  {frame?.ready ? 'Posición detectada' : 'Preparando encuadre'}
                </p>
                <p className="text-xs text-ghost">{feedbackText(frame, exercise)}</p>
                <p className="mt-1 text-xs text-muted">{orientationAdvice(frame, exercise)}</p>
              </div>
            </div>
            <div className="mt-3 rounded-xl border border-border bg-bg-elevated/80 px-3 py-2">
              <p className="text-xs text-muted">No necesitas quedar perfectamente frontal. La app usa el lado del cuerpo que tenga mejor visibilidad.</p>
            </div>
            <Button className="mt-4 w-full" size="lg" disabled={!frame?.ready} onClick={beginCountdown}>
              Comenzar ejercicio
            </Button>
          </Panel>
        ) : stage === 'active' ? (
          <Panel className="border-white/15 bg-black/75 backdrop-blur">
            <div className="flex items-end justify-between gap-4">
              <div>
                <p className="text-xs uppercase tracking-wider text-muted">
                  {config.mode === 'hold' ? 'Tiempo' : 'Repeticiones'}
                </p>
                <p className="num mt-1 text-5xl font-semibold text-bio">
                  {config.mode === 'hold' ? clock : frame?.reps ?? 0}
                </p>
              </div>
              <div className="text-right">
                <p className="text-xs text-muted">Técnica</p>
                <p className="num text-2xl text-plasma">{frame?.techniqueScore ?? 0}%</p>
              </div>
            </div>
            <div
              className={cn(
                'mt-3 rounded-xl px-3 py-2 text-center text-sm font-semibold',
                frame?.formOk ? 'bg-bio/20 text-bio' : 'bg-arterial/20 text-arterial',
              )}
            >
              {feedbackText(frame, exercise)}
            </div>
            <p className="mt-2 text-center text-xs text-muted">{orientationAdvice(frame, exercise)}</p>
            {config.mode === 'reps' ? (
              <p className="mt-2 text-center text-xs text-muted">
                Intentos incompletos: {frame?.invalidReps ?? 0}
              </p>
            ) : null}
            <Button className="mt-4 w-full" variant="secondary" onClick={finish}>
              Finalizar sesión
            </Button>
          </Panel>
        ) : null}

        {stage === 'active' ? (
          <button
            type="button"
            className="mx-auto flex items-center gap-2 rounded-full bg-black/65 px-3 py-1.5 text-xs text-ghost"
            onClick={() => counterRef.current?.reset(exercise)}
          >
            <RotateCcw className="h-3.5 w-3.5" /> Reiniciar conteo
          </button>
        ) : null}
      </div>
    </div>
  )
}
