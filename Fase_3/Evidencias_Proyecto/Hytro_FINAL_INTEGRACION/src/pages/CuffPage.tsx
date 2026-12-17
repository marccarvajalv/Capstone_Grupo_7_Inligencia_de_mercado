import { useEffect, useRef, useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Badge, Button, Panel } from '../components/ui'
import { EXERCISES } from '../data/exercises'
import { useI18n } from '../i18n'
import { detectBlueBandOnSegment, type LimbSegmentGeometry } from '../lib/blueBandDetector'
import { detectPoseFromCanvas, type PoseLandmark } from '../lib/poseLandmarker'
import { playSafetyBeep } from '../lib/safetyAudio'
import { cn } from '../lib/utils'
import { useApp } from '../store/AppContext'
import type { CrtAssessment, LimbType, ZoneStatus } from '../types'

// Parámetros geométricos configurables del MVP. No representan límites clínicos validados.
// 0 = articulación proximal detectada (hombro/cadera), 1 = articulación distal (codo/rodilla).
const JOINT_EXCLUSION_END_RATIO = 0.08
const PROXIMAL_ZONE_END_RATIO = 0.38
const DISTAL_CENTER_LIMIT_RATIO = 0.38
const DISTAL_EDGE_TOLERANCE_RATIO = 0.05

// Postura estandarizada solo para brazos. Se utiliza para mejorar la calidad de captura.
const ARM_ELBOW_ANGLE_MIN = 70
const ARM_ELBOW_ANGLE_MAX = 110

type BandResult = 'correct' | 'joint' | 'distal' | 'not_detected'
type VerificationMethod = 'automatic_pose_band' | 'guided'

function calculateJointAngle(a: PoseLandmark, b: PoseLandmark, c: PoseLandmark) {
  const ab = { x: a.x - b.x, y: a.y - b.y, z: (a.z ?? 0) - (b.z ?? 0) }
  const cb = { x: c.x - b.x, y: c.y - b.y, z: (c.z ?? 0) - (b.z ?? 0) }
  const dot = ab.x * cb.x + ab.y * cb.y + ab.z * cb.z
  const magAB = Math.hypot(ab.x, ab.y, ab.z)
  const magCB = Math.hypot(cb.x, cb.y, cb.z)
  if (!magAB || !magCB) return null
  const cosine = Math.max(-1, Math.min(1, dot / (magAB * magCB)))
  return (Math.acos(cosine) * 180) / Math.PI
}

export function CuffPage() {
  const { addCuffCheck, blocked, state } = useApp()
  const { t } = useI18n()
  const navigate = useNavigate()

  const [step, setStep] = useState(0)
  const [limb, setLimb] = useState<LimbType>('left_arm')
  const [zoneStatus, setZoneStatus] = useState<ZoneStatus | null>(null)
  const [crtPhase, setCrtPhase] = useState<'idle' | 'press' | 'wait' | 'done'>('idle')
  const [crtSeconds, setCrtSeconds] = useState<number | null>(null)
  const [crtAssessment, setCrtAssessment] = useState<CrtAssessment | null>(null)
  const pressStarted = useRef<number | null>(null)

  const videoRef = useRef<HTMLVideoElement>(null)
  const overlayRef = useRef<HTMLCanvasElement>(null)
  const [camError, setCamError] = useState(false)
  const [poseStatus, setPoseStatus] = useState<
    'idle' | 'loading' | 'detected' | 'not_detected' | 'error'
  >('idle')
  const [postureStatus, setPostureStatus] = useState<'idle' | 'valid' | 'adjust'>('idle')
  const [elbowAngle, setElbowAngle] = useState<number | null>(null)
  const [bandStatus, setBandStatus] = useState<'idle' | 'detected' | 'not_detected'>('idle')
  const [bandResult, setBandResult] = useState<BandResult | null>(null)
  const [bandMessage, setBandMessage] = useState('')
  const [bandPositionPercent, setBandPositionPercent] = useState<number | null>(null)
  const [verificationMethod, setVerificationMethod] = useState<VerificationMethod | null>(null)

  const selectedExercise = state.selectedExerciseId
    ? EXERCISES.find((exercise) => exercise.id === state.selectedExerciseId)
    : undefined
  const requiredCuffZone = selectedExercise?.cuffZone

  const allLimbs: { id: LimbType; label: string }[] = [
    { id: 'left_arm', label: t('cuff.leftArm') },
    { id: 'right_arm', label: t('cuff.rightArm') },
    { id: 'left_leg', label: t('cuff.leftLeg') },
    { id: 'right_leg', label: t('cuff.rightLeg') },
  ]
  const limbs = requiredCuffZone
    ? allLimbs.filter((item) =>
        requiredCuffZone === 'upper_body' ? item.id.endsWith('_arm') : item.id.endsWith('_leg'),
      )
    : allLimbs

  useEffect(() => {
    if (step !== 0 || !requiredCuffZone) return
    setLimb((current) => {
      const currentMatches =
        requiredCuffZone === 'upper_body' ? current.endsWith('_arm') : current.endsWith('_leg')
      if (currentMatches) return current
      return requiredCuffZone === 'upper_body' ? 'left_arm' : 'left_leg'
    })
  }, [requiredCuffZone, step])

  const resetAnalysis = () => {
    setPoseStatus('idle')
    setPostureStatus('idle')
    setElbowAngle(null)
    setBandStatus('idle')
    setBandResult(null)
    setBandMessage('')
    setBandPositionPercent(null)
    setVerificationMethod(null)
    setZoneStatus(null)
    const overlay = overlayRef.current
    const ctx = overlay?.getContext('2d')
    if (overlay && ctx) ctx.clearRect(0, 0, overlay.width, overlay.height)
  }

  useEffect(() => {
    let stream: MediaStream | null = null
    let cancelled = false
    if (step !== 1) return

    setCamError(false)
    resetAnalysis()

    navigator.mediaDevices
      ?.getUserMedia({ video: { facingMode: 'environment' }, audio: false })
      .then((s) => {
        if (cancelled) {
          s.getTracks().forEach((track) => track.stop())
          return
        }
        stream = s
        if (videoRef.current) {
          videoRef.current.srcObject = s
          void videoRef.current.play()
        }
      })
      .catch(() => {
        if (!cancelled) setCamError(true)
      })

    return () => {
      cancelled = true
      stream?.getTracks().forEach((track) => track.stop())
    }
    // resetAnalysis intentionally omitted: running it here would change on every render.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [step])

  const drawPoseGuide = (
    ctx: CanvasRenderingContext2D,
    landmarks: PoseLandmark[],
    width: number,
    height: number,
  ) => {
    const isLeft = limb.startsWith('left_')
    const isArm = limb.endsWith('_arm')
    const proximalIndex = isArm ? (isLeft ? 11 : 12) : isLeft ? 23 : 24
    const distalIndex = isArm ? (isLeft ? 13 : 14) : isLeft ? 25 : 26
    const terminalIndex = isArm ? (isLeft ? 15 : 16) : isLeft ? 27 : 28
    const torsoIndex = isArm ? (isLeft ? 23 : 24) : isLeft ? 11 : 12
    const oppositeProximalIndex = isArm ? (isLeft ? 12 : 11) : isLeft ? 24 : 23

    const proximal = landmarks[proximalIndex]
    const distal = landmarks[distalIndex]
    const terminal = landmarks[terminalIndex]
    const torsoAnchor = landmarks[torsoIndex]
    const oppositeProximal = landmarks[oppositeProximalIndex]
    if (!proximal || !distal || !terminal || !torsoAnchor || !oppositeProximal) return null

    const landmarkQuality = (point: PoseLandmark) =>
      Math.min(point.visibility ?? 1, point.presence ?? 1)
    const requiredQuality = Math.min(
      landmarkQuality(proximal),
      landmarkQuality(distal),
      landmarkQuality(terminal),
    )
    if (requiredQuality < 0.62) return null
    if (landmarkQuality(torsoAnchor) < 0.45 || landmarkQuality(oppositeProximal) < 0.45) return null

    const toPx = (point: PoseLandmark) => ({ x: point.x * width, y: point.y * height })
    const p1 = toPx(proximal)
    const p2 = toPx(distal)
    const p3 = toPx(terminal)
    const torso = toPx(torsoAnchor)
    const opposite = toPx(oppositeProximal)
    const dist = (a: { x: number; y: number }, b: { x: number; y: number }) =>
      Math.hypot(b.x - a.x, b.y - a.y)

    const length = dist(p1, p2)
    const distalSegmentLength = dist(p2, p3)
    const torsoLength = dist(p1, torso)
    const proximalWidth = dist(p1, opposite)
    const minSegment = Math.max(32, Math.min(width, height) * 0.055)
    if (length < minSegment || distalSegmentLength < minSegment * 0.7) return null

    const segmentRatio = length / distalSegmentLength
    if (segmentRatio < 0.4 || segmentRatio > 2.5) return null
    if (isArm && torsoLength < length * 0.85) return null
    if (isArm && proximalWidth > 0 && proximalWidth > length * 3.0) return null

    const dx = p2.x - p1.x
    const dy = p2.y - p1.y
    const ux = dx / length
    const uy = dy / length
    const px = -uy
    const py = ux
    const halfWidth = Math.max(14, length * 0.16)

    const jointEnd = {
      x: p1.x + ux * length * JOINT_EXCLUSION_END_RATIO,
      y: p1.y + uy * length * JOINT_EXCLUSION_END_RATIO,
    }
    const zoneEnd = {
      x: p1.x + ux * length * PROXIMAL_ZONE_END_RATIO,
      y: p1.y + uy * length * PROXIMAL_ZONE_END_RATIO,
    }

    const polygon = (
      start: { x: number; y: number },
      end: { x: number; y: number },
      fill: string,
      stroke: string,
    ) => {
      const corners = [
        { x: start.x + px * halfWidth, y: start.y + py * halfWidth },
        { x: end.x + px * halfWidth, y: end.y + py * halfWidth },
        { x: end.x - px * halfWidth, y: end.y - py * halfWidth },
        { x: start.x - px * halfWidth, y: start.y - py * halfWidth },
      ]
      ctx.fillStyle = fill
      ctx.strokeStyle = stroke
      ctx.lineWidth = Math.max(3, width * 0.0035)
      ctx.beginPath()
      ctx.moveTo(corners[0].x, corners[0].y)
      corners.slice(1).forEach((corner) => ctx.lineTo(corner.x, corner.y))
      ctx.closePath()
      ctx.fill()
      ctx.stroke()
    }

    ctx.clearRect(0, 0, width, height)
    ctx.strokeStyle = 'rgba(0,212,255,0.92)'
    ctx.lineWidth = Math.max(3, width * 0.0035)
    ctx.beginPath()
    ctx.moveTo(p1.x, p1.y)
    ctx.lineTo(p2.x, p2.y)
    ctx.stroke()

    polygon(p1, jointEnd, 'rgba(255,75,75,0.20)', 'rgba(255,75,75,0.92)')
    polygon(jointEnd, zoneEnd, 'rgba(0,230,118,0.20)', 'rgba(0,230,118,0.95)')

    for (const [point, label] of [
      [p1, isArm ? 'Ref. hombro' : 'Ref. cadera'],
      [p2, isArm ? 'Codo' : 'Rodilla'],
    ] as const) {
      ctx.fillStyle = '#00D4FF'
      ctx.beginPath()
      ctx.arc(point.x, point.y, Math.max(6, width * 0.006), 0, Math.PI * 2)
      ctx.fill()
      ctx.font = `600 ${Math.max(14, width * 0.014)}px sans-serif`
      ctx.fillStyle = '#ffffff'
      ctx.fillText(label, point.x + 10, point.y - 10)
    }

    return { proximal: p1, distal: p2, length, ux, uy, px, py } satisfies LimbSegmentGeometry
  }

  const drawBandDetection = (
    ctx: CanvasRenderingContext2D,
    center: { x: number; y: number },
    percent: number,
    inZone: boolean,
  ) => {
    ctx.save()
    const color = inZone ? '#00E676' : '#ffb020'
    ctx.strokeStyle = color
    ctx.fillStyle = color
    ctx.lineWidth = 4
    ctx.beginPath()
    ctx.arc(center.x, center.y, 14, 0, Math.PI * 2)
    ctx.stroke()
    ctx.beginPath()
    ctx.moveTo(center.x - 19, center.y)
    ctx.lineTo(center.x + 19, center.y)
    ctx.moveTo(center.x, center.y - 19)
    ctx.lineTo(center.x, center.y + 19)
    ctx.stroke()
    ctx.font = '600 15px sans-serif'
    ctx.fillText(`BFR ${percent}%`, center.x + 16, center.y - 12)
    ctx.restore()
  }

  const runPoseDetection = async () => {
    const video = videoRef.current
    const overlay = overlayRef.current
    if (!video || !overlay || !video.videoWidth || !video.videoHeight) {
      setPoseStatus('error')
      setBandResult('not_detected')
      setBandMessage('La cámara todavía no está lista. Espera un momento y vuelve a intentar.')
      return
    }

    setPoseStatus('loading')
    setPostureStatus('idle')
    setElbowAngle(null)
    setBandStatus('idle')
    setBandResult(null)
    setBandMessage('')
    setBandPositionPercent(null)
    setVerificationMethod(null)
    setZoneStatus(null)

    try {
      const frame = document.createElement('canvas')
      frame.width = video.videoWidth
      frame.height = video.videoHeight
      const frameCtx = frame.getContext('2d')
      if (!frameCtx) throw new Error('No se pudo crear el canvas de análisis')
      frameCtx.drawImage(video, 0, 0, frame.width, frame.height)

      const detection = await detectPoseFromCanvas(frame)
      overlay.width = frame.width
      overlay.height = frame.height
      const ctx = overlay.getContext('2d')
      if (!ctx) throw new Error('No se pudo crear el overlay')
      ctx.clearRect(0, 0, overlay.width, overlay.height)

      // En brazos se valida una flexión relajada cercana a 90°. En piernas no se exige este ángulo.
      if (detection && limb.endsWith('_arm')) {
        const isLeft = limb.startsWith('left_')
        const shoulderIndex = isLeft ? 11 : 12
        const elbowIndex = isLeft ? 13 : 14
        const wristIndex = isLeft ? 15 : 16
        const qualityLandmarks = detection.landmarks
        const angleLandmarks = detection.worldLandmarks?.length
          ? detection.worldLandmarks
          : detection.landmarks
        const shoulder = angleLandmarks[shoulderIndex]
        const elbow = angleLandmarks[elbowIndex]
        const wrist = angleLandmarks[wristIndex]
        const shoulder2d = qualityLandmarks[shoulderIndex]
        const elbow2d = qualityLandmarks[elbowIndex]
        const wrist2d = qualityLandmarks[wristIndex]
        const quality = (point?: PoseLandmark) =>
          point ? Math.min(point.visibility ?? 1, point.presence ?? 1) : 0
        const landmarkQuality = Math.min(quality(shoulder2d), quality(elbow2d), quality(wrist2d))
        const angle = shoulder && elbow && wrist ? calculateJointAngle(shoulder, elbow, wrist) : null
        const roundedAngle = angle === null ? null : Math.round(angle)
        setElbowAngle(roundedAngle)

        if (
          landmarkQuality < 0.62 ||
          angle === null ||
          angle < ARM_ELBOW_ANGLE_MIN ||
          angle > ARM_ELBOW_ANGLE_MAX
        ) {
          setPoseStatus('detected')
          setPostureStatus('adjust')
          setBandStatus('idle')
          setBandResult(null)
          setZoneStatus(null)
          setBandMessage(
            roundedAngle === null
              ? 'No se pudo validar el ángulo del codo. Mantén hombro, codo y muñeca visibles.'
              : `Ángulo detectado: ${roundedAngle}°. Flexiona el codo de forma relajada hasta quedar cerca de 90° y vuelve a analizar.`,
          )

          if (shoulder2d && elbow2d && wrist2d) {
            const points = [shoulder2d, elbow2d, wrist2d].map((point) => ({
              x: point.x * overlay.width,
              y: point.y * overlay.height,
            }))
            ctx.strokeStyle = '#ffb020'
            ctx.fillStyle = '#ffb020'
            ctx.lineWidth = Math.max(3, overlay.width * 0.0035)
            ctx.beginPath()
            ctx.moveTo(points[0].x, points[0].y)
            ctx.lineTo(points[1].x, points[1].y)
            ctx.lineTo(points[2].x, points[2].y)
            ctx.stroke()
            points.forEach((point) => {
              ctx.beginPath()
              ctx.arc(point.x, point.y, Math.max(6, overlay.width * 0.006), 0, Math.PI * 2)
              ctx.fill()
            })
            if (roundedAngle !== null) {
              ctx.font = `600 ${Math.max(16, overlay.width * 0.016)}px sans-serif`
              ctx.fillText(`${roundedAngle}°`, points[1].x + 12, points[1].y - 12)
            }
          }
          return
        }
        setPostureStatus('valid')
      } else if (detection) {
        setPostureStatus('valid')
      }

      const geometry = detection
        ? drawPoseGuide(ctx, detection.landmarks, overlay.width, overlay.height)
        : null
      if (!geometry) {
        setPoseStatus('not_detected')
        setBandStatus('not_detected')
        setBandResult('not_detected')
        setBandMessage(
          'No hay una pose anatómicamente confiable. Reencuadra la extremidad completa y vuelve a intentar.',
        )
        return
      }

      setPoseStatus('detected')
      const band = detectBlueBandOnSegment(frame, geometry)
      if (
        !band.detected ||
        band.positionRatio === null ||
        band.startRatio === null ||
        band.endRatio === null ||
        !band.center
      ) {
        setBandStatus('not_detected')
        setBandResult('not_detected')
        setBandPositionPercent(null)
        setZoneStatus(null)
        setBandMessage(
          'No se detectó la banda azul dentro del segmento anatómico. Reencuadra o usa la verificación guiada.',
        )
        return
      }

      const percent = Math.round(band.positionRatio * 100)
      const startPercent = Math.round(band.startRatio * 100)
      const endPercent = Math.round(band.endRatio * 100)
      setBandStatus('detected')
      setBandPositionPercent(percent)

      const invadesJoint = band.startRatio < JOINT_EXCLUSION_END_RATIO
      const extendsTooDistal =
        band.positionRatio > DISTAL_CENTER_LIMIT_RATIO ||
        (band.endRatio > PROXIMAL_ZONE_END_RATIO + DISTAL_EDGE_TOLERANCE_RATIO &&
          band.positionRatio > PROXIMAL_ZONE_END_RATIO - 0.02)

      if (invadesJoint) {
        setBandResult('joint')
        setVerificationMethod('automatic_pose_band')
        setZoneStatus(null)
        setBandMessage(
          `Banda detectada entre ${startPercent}% y ${endPercent}% del segmento. Invade la zona articular proximal.`,
        )
        drawBandDetection(ctx, band.center, percent, false)
      } else if (extendsTooDistal) {
        setBandResult('distal')
        setVerificationMethod('automatic_pose_band')
        setZoneStatus('too_low')
        setBandMessage(
          `Banda detectada entre ${startPercent}% y ${endPercent}% del segmento. Está demasiado distal respecto de la zona proximal de referencia.`,
        )
        drawBandDetection(ctx, band.center, percent, false)
      } else {
        setBandResult('correct')
        setVerificationMethod('automatic_pose_band')
        setZoneStatus('in_safe_zone')
        setBandMessage(
          `Banda detectada entre ${startPercent}% y ${endPercent}% del segmento, dentro de la zona proximal de referencia.`,
        )
        drawBandDetection(ctx, band.center, percent, true)
      }
    } catch (error) {
      console.error('Pose Landmarker error', error)
      setPoseStatus('error')
      setBandStatus('not_detected')
      setBandResult('not_detected')
      setBandMessage('No fue posible iniciar Pose Estimation. Revisa la conexión y vuelve a intentar.')
    }
  }

  const assessCrt = (seconds: number): CrtAssessment => {
    // Regla usada por el flujo guiado: retorno capilar <= 2 s = referencia cumplida.
    // Entre >2 y <=10 s se considera fuera de referencia y se solicita repetir.
    // >10 s se considera peligroso.
    if (seconds <= 2) return 'ideal'
    if (seconds <= 10) return 'too_loose'
    return 'danger'
  }

  const finish = (assessment: CrtAssessment, seconds: number, zone: ZoneStatus) => {
    addCuffCheck({
      limbType: limb,
      zoneStatus: zone,
      crtSeconds: seconds,
      crtAssessment: assessment,
      garmentId: state.equipment?.garments?.[0],
      verificationMethod: verificationMethod ?? 'guided',
      poseDetected: poseStatus === 'detected',
      bandDetected: bandStatus === 'detected',
      bandPositionPercent: bandPositionPercent ?? undefined,
      bandResult: bandResult ?? 'not_detected',
    })
    setCrtAssessment(assessment)
    setCrtSeconds(seconds)
    setCrtPhase('done')
    setStep(3)
    if (assessment === 'danger') playSafetyBeep(3)
  }

  return (
    <div className={cn('animate-slide-up', step === 1 && '-mx-4 -mt-4')}>
      {step === 0 && (
        <div className="space-y-4 px-0">
          <h2 className="text-xl font-semibold">{t('cuff.title')}</h2>
          <p className="text-sm text-ghost">{t('cuff.intro')}</p>
          {selectedExercise && (
            <Panel className="border-plasma/30 bg-plasma/5">
              <p className="text-xs uppercase tracking-wide text-ghost">Ejercicio seleccionado</p>
              <p className="mt-1 text-sm font-medium">{selectedExercise.name}</p>
              <p className="mt-1 text-xs text-ghost">
                Requiere control en {requiredCuffZone === 'upper_body' ? 'brazo' : 'muslo'}.
              </p>
            </Panel>
          )}
          <div className="grid grid-cols-2 gap-2">
            {limbs.map((item) => (
              <button
                key={item.id}
                type="button"
                onClick={() => setLimb(item.id)}
                className={cn(
                  'rounded-xl border px-3 py-3 text-sm',
                  limb === item.id ? 'border-plasma bg-plasma/15' : 'border-border',
                )}
              >
                {item.label}
              </button>
            ))}
          </div>
          <Button className="w-full" onClick={() => setStep(1)}>
            {t('cuff.openCamera')}
          </Button>
        </div>
      )}

      {step === 1 && (
        <div className="relative min-h-[80dvh] overflow-hidden bg-black">
          {!camError ? (
            <>
              <video
                ref={videoRef}
                className="absolute inset-0 h-full w-full object-cover"
                muted
                playsInline
              />
              <canvas
                ref={overlayRef}
                className="pointer-events-none absolute inset-0 h-full w-full object-cover"
              />
            </>
          ) : (
            <div className="absolute inset-0 bg-gradient-to-b from-[#1b2430] to-black" />
          )}

          <div className="pointer-events-none absolute inset-x-3 top-3 z-10 flex justify-center">
            <p className="max-w-md rounded-xl border border-bio/30 bg-black/65 px-3 py-2 text-center text-[11px] leading-4 text-bio backdrop-blur-sm">
              {limb.endsWith('_arm')
                ? 'Flexiona el codo cerca de 90° · separa levemente el brazo del torso · encuadra hombro, codo, muñeca y banda.'
                : 'Encuadra cadera, rodilla, tobillo y banda. Mantén la pierna visible y estable.'}
            </p>
          </div>

          {camError && (
            <p className="absolute inset-x-4 top-20 z-10 text-center text-sm text-arterial">
              {t('cuff.camUnavailable')}
            </p>
          )}

          <div className="absolute inset-x-3 bottom-4 z-20 space-y-2.5">
            <Button
              className="w-full bg-black/60 backdrop-blur-sm"
              variant="outline"
              disabled={poseStatus === 'loading' || camError}
              onClick={() => void runPoseDetection()}
            >
              {poseStatus === 'loading'
                ? 'Analizando…'
                : bandResult
                  ? 'Volver a analizar Cuff'
                  : 'Validar postura y analizar Cuff'}
            </Button>

            {postureStatus === 'adjust' && limb.endsWith('_arm') && (
              <div className="rounded-xl border border-[#ffb020]/70 bg-black/80 px-3 py-2.5 backdrop-blur-md">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-[#ffb020]/20 font-bold text-[#ffb020]">
                    ↳
                  </div>
                  <div>
                    <p className="text-sm font-semibold text-bone">Ajusta la postura del brazo</p>
                    <p className="mt-0.5 text-xs text-bone/90">
                      {elbowAngle === null
                        ? 'Mantén visibles hombro, codo y muñeca.'
                        : `Ángulo detectado: ${elbowAngle}°. Flexiona el codo de forma relajada hasta quedar cerca de 90°.`}
                    </p>
                    <p className="mt-1 text-[10px] text-ghost">
                      Rango técnico de captura: {ARM_ELBOW_ANGLE_MIN}–{ARM_ELBOW_ANGLE_MAX}°.
                    </p>
                  </div>
                </div>
              </div>
            )}

            {postureStatus === 'valid' && poseStatus === 'detected' && bandResult && (
              <div className="rounded-lg border border-bio/40 bg-black/65 px-3 py-1.5 text-center text-[11px] text-bio backdrop-blur-sm">
                {limb.endsWith('_arm')
                  ? `Postura válida${elbowAngle !== null ? ` · codo ${elbowAngle}°` : ''}`
                  : 'Postura válida · pierna estable'}
              </div>
            )}

            {bandResult === 'correct' && (
              <div className="rounded-xl border border-bio/70 bg-black/80 px-3 py-2.5 backdrop-blur-md">
                <div className="flex items-start gap-2.5">
                  <div className="flex h-8 w-8 shrink-0 items-center justify-center rounded-full bg-bio/20 font-bold text-bio">
                    ✓
                  </div>
                  <div className="min-w-0 flex-1">
                    <p className="text-sm font-semibold text-bio">Banda en zona proximal</p>
                    <p className="mt-0.5 text-[11px] leading-4 text-bone/90">
                      Detectada al {bandPositionPercent}% del segmento{' '}
                      {limb.endsWith('_arm') ? 'hombro→codo' : 'cadera→rodilla'}, sin invadir la articulación.
                    </p>
                  </div>
                </div>
                <Button
                  className="mt-2.5 w-full"
                  onClick={() => {
                    setVerificationMethod('automatic_pose_band')
                    setStep(2)
                  }}
                >
                  Continuar a CRT
                </Button>
              </div>
            )}

            {bandResult === 'distal' && (
              <div className="rounded-xl border border-arterial/70 bg-black/80 px-3 py-2.5 backdrop-blur-md">
                <p className="text-sm font-semibold text-bone">Banda demasiado distal</p>
                <p className="mt-0.5 text-[11px] leading-4 text-bone/85">
                  {bandMessage} Reubícala más cerca del hombro/cadera y vuelve a analizar.
                </p>
              </div>
            )}

            {bandResult === 'joint' && (
              <div className="rounded-xl border border-arterial/70 bg-black/80 px-3 py-2.5 backdrop-blur-md">
                <p className="text-sm font-semibold text-bone">Banda sobre la zona articular</p>
                <p className="mt-0.5 text-[11px] leading-4 text-bone/85">
                  Desplázala ligeramente hacia distal hasta dejarla completamente fuera de la zona roja.
                </p>
              </div>
            )}

            {postureStatus !== 'adjust' &&
              (bandResult === 'not_detected' ||
                poseStatus === 'not_detected' ||
                poseStatus === 'error' ||
                camError) && (
                <div className="rounded-xl border border-border bg-black/80 px-3 py-2.5 backdrop-blur-md">
                  <p className="text-sm font-semibold text-bone">Verificación automática no concluyente</p>
                  <p className="mt-0.5 text-[11px] leading-4 text-ghost">
                    {bandMessage || 'Reencuadra la extremidad y vuelve a intentar. Si sigue sin ser concluyente, usa la verificación guiada.'}
                  </p>
                  <p className="mt-2 text-center text-[11px] text-bone/80">
                    ¿El cuff está en la zona proximal indicada?
                  </p>
                  <div className="mt-2 grid grid-cols-3 gap-2">
                    <Button
                      variant="secondary"
                      onClick={() => {
                        setVerificationMethod('guided')
                        setZoneStatus('in_safe_zone')
                        setBandResult('correct')
                        setStep(2)
                      }}
                    >
                      {t('cuff.yes')}
                    </Button>
                    <Button
                      variant="outline"
                      onClick={() => {
                        setVerificationMethod('guided')
                        setZoneStatus('too_low')
                        setBandResult('distal')
                        setBandMessage('La verificación guiada indica que la banda está demasiado distal.')
                      }}
                    >
                      {t('cuff.tooLow')}
                    </Button>
                    <Button
                      variant="ghost"
                      onClick={() => {
                        setVerificationMethod('guided')
                        setZoneStatus('not_detected')
                        setBandMessage('No fue posible verificar la banda. Reencuadra y vuelve a analizar.')
                      }}
                    >
                      {t('cuff.cantSee')}
                    </Button>
                  </div>
                </div>
              )}

            {poseStatus === 'loading' && (
              <div className="rounded-lg border border-plasma/60 bg-black/70 px-3 py-1.5 text-center text-[11px] text-plasma backdrop-blur-sm">
                Validando postura, landmarks y banda…
              </div>
            )}
          </div>
        </div>
      )}

      {step === 2 && zoneStatus === 'in_safe_zone' && (
        <div className="space-y-4">
          <div>
            <h2 className="text-xl font-semibold">Control Guiado de Rellenado Capilar (CRT)</h2>
            <p className="mt-2 text-sm text-ghost">
              Presiona el pulgar hasta blanquear, suelta y toca la pantalla cuando vuelva el color.
              Referencia de este flujo: retorno capilar en 2 segundos o menos.
            </p>
          </div>

          <Panel className="space-y-3">
            <div className="flex flex-wrap gap-2">
              <Badge tone="plasma">{allLimbs.find((item) => item.id === limb)?.label ?? limb}</Badge>
              {selectedExercise && <Badge>{selectedExercise.name}</Badge>}
            </div>
            <p className="text-xs text-ghost">
              El CRT se realiza después de verificar que el cuff está en la extremidad y zona correctas.
            </p>
          </Panel>

          <Panel className="flex min-h-52 flex-col items-center justify-center">
            {crtPhase === 'idle' && (
              <div className="space-y-3 text-center">
                <p className="text-sm text-ghost">Cuando estés listo, inicia el control.</p>
                <Button
                  size="lg"
                  onClick={() => {
                    setCrtPhase('press')
                    pressStarted.current = null
                  }}
                >
                  Iniciar CRT
                </Button>
              </div>
            )}
            {crtPhase === 'press' && (
              <div className="space-y-3 text-center">
                <p className="text-sm font-medium">Mantén presionado hasta blanquear el pulgar</p>
                <button
                  type="button"
                  className="flex h-36 w-36 items-center justify-center rounded-full border-4 border-plasma bg-plasma/20 px-4 text-center text-sm"
                  onPointerDown={() => {
                    pressStarted.current = performance.now()
                  }}
                  onPointerUp={() => {
                    setCrtPhase('wait')
                    pressStarted.current = performance.now()
                  }}
                >
                  Mantén presionado
                </button>
                <p className="text-xs text-muted">Suelta cuando el pulgar esté blanqueado.</p>
              </div>
            )}
            {crtPhase === 'wait' && (
              <div className="space-y-3 text-center">
                <p className="text-sm font-medium">Observa el retorno del color</p>
                <button
                  type="button"
                  className="flex h-36 w-36 animate-pulse-ring items-center justify-center rounded-full border-4 border-bio bg-bio/20 px-4 text-center text-sm"
                  onClick={() => {
                    const start = pressStarted.current ?? performance.now()
                    const seconds = Math.max(0.01, (performance.now() - start) / 1000)
                    const rounded = Number(seconds.toFixed(2))
                    const assessment = assessCrt(rounded)
                    finish(assessment, rounded, 'in_safe_zone')
                  }}
                >
                  Toca cuando vuelva el color
                </button>
                <p className="text-xs text-muted">El tiempo se registra al tocar.</p>
              </div>
            )}
          </Panel>
        </div>
      )}

      {step === 3 && crtAssessment && (
        <div className="space-y-4">
          <h2 className="text-xl font-semibold">Resultado</h2>
          <Panel>
            <div className="flex flex-wrap gap-2">
              <Badge>Resultado registrado</Badge>
              <Badge>{allLimbs.find((item) => item.id === limb)?.label ?? limb}</Badge>
            </div>

            <p className="num mt-4 text-3xl">{(crtSeconds ?? 0).toFixed(2)} s</p>

            {crtAssessment === 'ideal' ? (
              <>
                <p className="mt-2 text-sm text-ghost">Zona: en zona segura</p>
                <p className="mt-4 text-sm font-medium">Dentro de la referencia: 2 segundos o menos.</p>
                <p className="mt-1 text-sm text-ghost">
                  Cumple el control CRT de la aplicación; se mantienen los demás requisitos de entrenamiento.
                </p>
              </>
            ) : crtAssessment === 'danger' ? (
              <>
                <p className="mt-2 text-sm text-arterial">Resultado fuera de la zona segura.</p>
                <p className="mt-4 text-sm text-arterial">
                  El retorno capilar superó 10 segundos. No se habilita el entrenamiento.
                </p>
              </>
            ) : (
              <>
                <p className="mt-2 text-sm text-plasma">Resultado fuera de referencia.</p>
                <p className="mt-4 text-sm text-ghost">
                  El retorno capilar fue mayor a 2 segundos. Repite el control antes de entrenar.
                </p>
              </>
            )}

            <p className="mt-4 text-xs text-muted">
              Regla provisional del prototipo pendiente de validación clínica. El CRT no mide presión ni LOP y no garantiza por sí solo que la presión de la prenda sea segura.
            </p>

            {verificationMethod && (
              <p className="mt-2 text-xs text-muted">
                Método: {verificationMethod === 'automatic_pose_band' ? 'Pose + banda' : 'Verificación guiada'}
                {typeof bandPositionPercent === 'number' ? ` · BFR ${bandPositionPercent}%` : ''}
              </p>
            )}
          </Panel>

          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              setStep(0)
              setCrtPhase('idle')
              setZoneStatus(null)
              setCrtAssessment(null)
              resetAnalysis()
            }}
          >
            Repetir control
          </Button>

          <Button
            className="w-full"
            disabled={crtAssessment !== 'ideal' || blocked || zoneStatus !== 'in_safe_zone'}
            onClick={() => navigate('/app/workout')}
          >
            Ir a entreno
          </Button>

          <Button className="w-full" variant="outline" onClick={() => navigate('/app/progress')}>
            Ver historial de Cuff Check
          </Button>
        </div>
      )}
    </div>
  )
}
