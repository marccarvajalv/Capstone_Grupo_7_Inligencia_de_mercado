import { useMemo, useState } from 'react'
import { Link } from 'react-router-dom'
import { Badge, Button, Input, Label, Panel, ProgressBar, SectionTitle } from '../components/ui'
import { useI18n } from '../i18n'
import { estimateLopMmHg, recommendedPressureForGoal } from '../lib/lop'
import { getProtocol } from '../lib/protocols'
import { useApp } from '../store/AppContext'
import type { LimbRegion } from '../types'

export function ProgressPage() {
  const { state } = useApp()
  const { t, locale } = useI18n()
  const archetype = state.goal?.archetype ?? 'general_fitness'
  const protocol = getProtocol(archetype)
  const [detailId, setDetailId] = useState<string | null>(null)

  const stats = useMemo(() => {
    const sessions = state.sessions
    const totalVolume = sessions.reduce(
      (sum, s) => sum + s.sets.reduce((a, set) => a + set.reps, 0),
      0,
    )
    const avgTempo =
      sessions.length === 0
        ? 0
        : Math.round(
            sessions.reduce((sum, s) => sum + (s.avgTensionScore || 0), 0) / sessions.length,
          )
    const formAccuracy =
      sessions.length === 0
        ? 0
        : Math.round(
            sessions.reduce((sum, s) => {
              const hit = s.sets.filter((set) => set.reps >= set.targetReps * 0.9).length
              return sum + (s.sets.length ? (hit / s.sets.length) * 100 : 0)
            }, 0) / sessions.length,
          )
    return {
      totalSessions: sessions.length,
      totalVolume,
      avgTempo,
      formAccuracy,
    }
  }, [state.sessions])

  const target = state.goal?.milestones[0]?.targetValue ?? 16
  const progressPct = Math.min(100, Math.round((stats.totalSessions / target) * 100))
  const detail = state.sessions.find((s) => s.id === detailId)

  const [sys, setSys] = useState(state.profile?.systolicMmHg ?? 120)
  const [dia, setDia] = useState(state.profile?.diastolicMmHg ?? 80)
  const [circ, setCirc] = useState(state.profile?.limbCircumferences.leftArmCm ?? 32)
  const [limb, setLimb] = useState<LimbRegion>('upper_body')
  const lop = estimateLopMmHg({
    systolic: sys,
    diastolic: dia,
    circumferenceCm: circ,
    limbType: limb,
  })
  const rec = recommendedPressureForGoal(lop.lopMmHg, archetype)

  return (
    <div className="space-y-4 animate-slide-up">
      <SectionTitle
        title={t('progress.title')}
        subtitle={t('progress.protocol', { label: protocol.shortLabel })}
      />

      <Panel>
        <div className="flex items-center justify-between">
          <p className="text-sm text-ghost">{t('progress.goalProgress')}</p>
          <span className="num text-plasma">{progressPct}%</span>
        </div>
        <div className="mt-2">
          <ProgressBar value={progressPct} />
        </div>
        <p className="mt-2 text-xs text-muted">
          {state.goal?.milestones[0]?.description ?? t('progress.sessionsMilestone')} ·{' '}
          {stats.totalSessions}/{target}
        </p>
      </Panel>

      <div className="grid grid-cols-2 gap-2">
        {[
          [t('progress.sessions'), stats.totalSessions],
          [t('progress.volume'), stats.totalVolume],
          [t('progress.avgTension'), `${stats.avgTempo}%`],
          [t('progress.formAccuracy'), `${stats.formAccuracy}%`],
        ].map(([label, value]) => (
          <Panel key={label as string}>
            <p className="text-xs text-muted">{label}</p>
            <p className="num mt-1 text-2xl">{value}</p>
          </Panel>
        ))}
      </div>

      <Panel>
        <div className="mb-3 flex items-center justify-between">
          <p className="font-medium">{t('progress.lopTitle')}</p>
          <Badge>Loenneke</Badge>
        </div>
        <div className="grid grid-cols-2 gap-2">
          <div>
            <Label>{t('progress.sbp')}</Label>
            <Input type="number" value={sys} onChange={(e) => setSys(Number(e.target.value))} />
          </div>
          <div>
            <Label>{t('progress.dbp')}</Label>
            <Input type="number" value={dia} onChange={(e) => setDia(Number(e.target.value))} />
          </div>
          <div>
            <Label>{t('progress.circumference')}</Label>
            <Input type="number" value={circ} onChange={(e) => setCirc(Number(e.target.value))} />
          </div>
          <div>
            <Label>{t('progress.limb')}</Label>
            <select
              className="h-11 w-full rounded-xl border border-border bg-bg-panel px-3"
              value={limb}
              onChange={(e) => setLimb(e.target.value as LimbRegion)}
            >
              <option value="upper_body">{t('progress.upper')}</option>
              <option value="lower_body">{t('progress.lower')}</option>
            </select>
          </div>
        </div>
        <div className="mt-4 rounded-xl border border-plasma/30 bg-plasma/10 p-3">
          <p className="text-sm text-ghost">{t('progress.estimatedLop')}</p>
          <p className="num text-3xl text-plasma">{lop.lopMmHg} mmHg</p>
          <p className="mt-1 text-sm">
            {t('progress.recommended')}: {rec.targetMmHg} mmHg ({rec.percentLabel})
          </p>
          <p className="mt-2 text-xs text-muted">{lop.disclaimer}</p>
        </div>
      </Panel>

      <Panel>
        <p className="mb-2 font-medium">{t('progress.history')}</p>
        {state.sessions.length === 0 ? (
          <p className="text-sm text-muted">{t('progress.noSessions')}</p>
        ) : (
          <ul className="space-y-2">
            {state.sessions.map((s) => (
              <li key={s.id}>
                <button
                  type="button"
                  className="flex w-full items-center justify-between rounded-xl border border-border px-3 py-2 text-left text-sm hover:border-plasma/40"
                  onClick={() => setDetailId(s.id)}
                >
                  <span>
                    <span className="flex items-center gap-2">
                      <span>{s.exerciseName}</span>
                      {s.type === 'guided' ? <Badge tone="bio">Guiado por cámara</Badge> : null}
                    </span>
                    <span className="mt-0.5 block text-xs text-muted">
                      {new Date(s.createdAt).toLocaleString(locale)}
                    </span>
                  </span>
                  <span className="text-right">
                    {s.type === 'guided' && s.guidedMetrics?.mode === 'reps' ? (
                      <span className="num block text-bio">{s.guidedMetrics.validReps} reps</span>
                    ) : null}
                    <span className="num text-ghost">{Math.max(1, Math.round(s.totalDurationSeconds / 60))}m</span>
                  </span>
                </button>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <p className="font-medium">Entrenamientos del wearable</p>
            <p className="text-xs text-muted">Sesiones importadas desde Samsung Health o Mi Fitness mediante Health Connect.</p>
          </div>
          <Badge tone="bio">{state.wearableWorkouts.length}</Badge>
        </div>

        {state.wearableWorkouts.length === 0 ? (
          <p className="text-sm text-muted">Aún no hay entrenamientos importados desde el reloj.</p>
        ) : (
          <ul className="space-y-2">
            {state.wearableWorkouts.slice(0, 10).map((workout) => (
              <li key={workout.id} className="rounded-xl border border-border p-3">
                <div className="flex items-start justify-between gap-3">
                  <div>
                    <p className="text-sm font-medium text-bone">{workout.exerciseName}</p>
                    <p className="mt-0.5 text-xs text-muted">
                      {new Date(workout.startDate).toLocaleString(locale)}
                    </p>
                  </div>
                  <Badge tone="bio">{workout.provider === 'samsung' ? 'Samsung' : 'Xiaomi'}</Badge>
                </div>
                <div className="mt-2 flex flex-wrap gap-x-4 gap-y-1 text-xs text-ghost">
                  <span>Duración: <strong className="text-bone">{Math.max(1, Math.round(workout.durationSeconds / 60))} min</strong></span>
                  {typeof workout.totalEnergyBurned === 'number' ? (
                    <span>Calorías: <strong className="text-bone">{Math.round(workout.totalEnergyBurned)} kcal</strong></span>
                  ) : null}
                  {typeof workout.totalDistanceMeters === 'number' ? (
                    <span>Distancia: <strong className="text-bone">{(workout.totalDistanceMeters / 1000).toFixed(2)} km</strong></span>
                  ) : null}
                </div>
                <p className="mt-1 text-[11px] text-muted">
                  Fuente: {workout.sourceName || workout.sourceId || 'Health Connect'}
                </p>
              </li>
            ))}
          </ul>
        )}
      </Panel>

      <Panel>
        <div className="mb-3 flex items-center justify-between gap-3">
          <div>
            <p className="font-medium">Historial de Cuff Check</p>
            <p className="text-xs text-muted">Últimas verificaciones registradas en este dispositivo.</p>
          </div>
          <Badge tone="plasma">{state.cuffChecks.length}</Badge>
        </div>

        {state.cuffChecks.length === 0 ? (
          <p className="text-sm text-muted">Todavía no hay Cuff Check registrados.</p>
        ) : (
          <ul className="space-y-2">
            {state.cuffChecks.slice(0, 10).map((c) => {
              const limbLabel =
                c.limbType === 'left_arm'
                  ? 'Brazo izquierdo'
                  : c.limbType === 'right_arm'
                    ? 'Brazo derecho'
                    : c.limbType === 'left_leg'
                      ? 'Pierna izquierda'
                      : 'Pierna derecha'
              const statusLabel =
                c.bandResult === 'correct' || c.zoneStatus === 'in_safe_zone'
                  ? 'Zona proximal'
                  : c.bandResult === 'joint'
                    ? 'Sobre articulación'
                    : c.bandResult === 'distal' || c.zoneStatus === 'too_low'
                      ? 'Demasiado distal'
                      : 'No concluyente'
              const tone =
                statusLabel === 'Zona proximal'
                  ? 'bio'
                  : statusLabel === 'No concluyente'
                    ? 'plasma'
                    : 'arterial'
              return (
                <li key={c.id} className="rounded-xl border border-border p-3">
                  <div className="flex items-start justify-between gap-3">
                    <div>
                      <p className="text-sm font-medium">{limbLabel}</p>
                      <p className="mt-0.5 text-xs text-muted">
                        {new Date(c.createdAt).toLocaleString(locale)}
                      </p>
                    </div>
                    <Badge tone={tone}>{statusLabel}</Badge>
                  </div>

                  <div className="mt-2 grid grid-cols-2 gap-x-3 gap-y-1 text-xs text-ghost">
                    <span>
                      Método:{' '}
                      <strong className="text-bone">
                        {c.verificationMethod === 'automatic_pose_band' ? 'Pose + banda' : 'Guiado'}
                      </strong>
                    </span>
                    <span>
                      Banda:{' '}
                      <strong className="text-bone">
                        {typeof c.bandPositionPercent === 'number'
                          ? `${c.bandPositionPercent}%`
                          : c.bandDetected
                            ? 'Detectada'
                            : '—'}
                      </strong>
                    </span>
                    <span>
                      Pose: <strong className="text-bone">{c.poseDetected ? 'OK' : '—'}</strong>
                    </span>
                    <span>
                      CRT:{' '}
                      <strong className="text-bone">
                        {typeof c.crtSeconds === 'number' ? `${c.crtSeconds}s` : '—'}
                      </strong>
                    </span>
                  </div>
                </li>
              )
            })}
          </ul>
        )}

        <Link to="/app/cuff" className="mt-3 inline-block text-sm text-plasma">
          Nuevo Cuff Check →
        </Link>
      </Panel>

      {detail && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/70 p-4 sm:items-center sm:justify-center">
          <Panel className="w-full max-w-md">
            <h3 className="font-semibold">{detail.exerciseName}</h3>
            <p className="text-xs text-muted">{new Date(detail.createdAt).toLocaleString(locale)}</p>
            {detail.type === 'guided' && detail.guidedMetrics ? (
              <div className="mt-4 space-y-3">
                <Badge tone="bio">Guiado por cámara</Badge>
                <div className="grid grid-cols-2 gap-2">
                  <div className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted">
                      {detail.guidedMetrics.mode === 'hold' ? 'Tiempo' : 'Repeticiones válidas'}
                    </p>
                    <p className="num mt-1 text-2xl text-bio">
                      {detail.guidedMetrics.mode === 'hold'
                        ? `${detail.totalDurationSeconds}s`
                        : detail.guidedMetrics.validReps}
                    </p>
                  </div>
                  <div className="rounded-xl border border-border p-3">
                    <p className="text-xs text-muted">Técnica</p>
                    <p className="num mt-1 text-2xl text-plasma">
                      {detail.guidedMetrics.techniqueScore}%
                    </p>
                  </div>
                </div>
                {detail.guidedMetrics.mode === 'reps' ? (
                  <p className="text-sm text-ghost">Intentos incompletos: {detail.guidedMetrics.invalidReps}</p>
                ) : null}
                {detail.guidedMetrics.mainFeedback ? (
                  <p className="rounded-xl border border-border bg-bg/40 p-3 text-sm text-ghost">
                    {detail.guidedMetrics.mainFeedback}
                  </p>
                ) : null}
              </div>
            ) : (
              <>
                <ul className="mt-3 space-y-2 text-sm">
                  {detail.sets.map((set) => (
                    <li key={set.setNumber} className="flex justify-between border-b border-border/50 py-1">
                      <span>Set {set.setNumber}</span>
                      <span className="num">
                        {set.reps}/{set.targetReps} · {set.durationSeconds}s
                      </span>
                    </li>
                  ))}
                </ul>
                <p className="mt-3 text-sm text-ghost">
                  FC media {detail.avgHeartRate ?? '—'} · Tensión {detail.avgTensionScore}% · Presión{' '}
                  {detail.pressureMmhg} mmHg
                </p>
              </>
            )}
            <Button className="mt-4 w-full" variant="secondary" onClick={() => setDetailId(null)}>
              {t('common.close')}
            </Button>
          </Panel>
        </div>
      )}
    </div>
  )
}
