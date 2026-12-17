import { Link } from 'react-router-dom'
import {
  Activity,
  Armchair,
  Bell,
  ChevronRight,
  Map,
  Footprints,
  HeartPulse,
  RefreshCw,
  Timer,
  PersonStanding,
} from 'lucide-react'
import { Badge, Button, Panel, ProgressBar, SectionTitle } from '../components/ui'
import { useI18n } from '../i18n'
import { computeReadiness } from '../lib/readiness'
import { getProtocol } from '../lib/protocols'
import {
  readProviderSnapshot,
  readProviderWorkouts,
  type HealthConnectProvider,
  type HealthSnapshot,
} from '../lib/healthConnect'
import { useApp } from '../store/AppContext'
import { useEffect, useState } from 'react'

export function HomePage() {
  const { state, markNotificationRead, markAllNotificationsRead, importWearableWorkouts } = useApp()
  const { t } = useI18n()
  const archetype = state.goal?.archetype ?? 'general_fitness'
  const protocol = getProtocol(archetype)
  const readiness = computeReadiness(state.devices, archetype)
  const [showNotifs, setShowNotifs] = useState(false)
  const [showExtras, setShowExtras] = useState(false)
  const [wearableSnapshot, setWearableSnapshot] = useState<HealthSnapshot | null>(null)
  const [wearableBusy, setWearableBusy] = useState(false)

  const connectedHealthProvider = state.devices.find(
    (device) =>
      (device.provider === 'samsung' || device.provider === 'xiaomi') &&
      device.status === 'connected',
  )?.provider as HealthConnectProvider | undefined

  const refreshWearable = async () => {
    if (!connectedHealthProvider) return
    try {
      setWearableBusy(true)
      const snapshot = await readProviderSnapshot(connectedHealthProvider)
      setWearableSnapshot(snapshot)
      try {
        const workouts = await readProviderWorkouts(connectedHealthProvider, 30)
        importWearableWorkouts(workouts)
      } catch {
        // El permiso de entrenamientos se solicita desde Ajustes al pulsar Conectar/Actualizar.
      }
    } finally {
      setWearableBusy(false)
    }
  }

  useEffect(() => {
    if (connectedHealthProvider) void refreshWearable()
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [connectedHealthProvider])

  const sessionsDone = state.sessions.filter((session) => session.type !== 'guided').length
  const target = state.goal?.milestones[0]?.targetValue ?? 16
  const progressPct = Math.min(100, Math.round((sessionsDone / target) * 100))
  const unread = state.notifications.filter((n) => !n.read).length

  const weekStart = new Date()
  const day = weekStart.getDay()
  weekStart.setDate(weekStart.getDate() + (day === 0 ? -6 : 1 - day))
  weekStart.setHours(0, 0, 0, 0)
  const weekSessions = state.sessions.filter((s) => new Date(s.createdAt) >= weekStart)

  const weekDays = [
    t('home.dayMon'),
    t('home.dayTue'),
    t('home.dayWed'),
    t('home.dayThu'),
    t('home.dayFri'),
    t('home.daySat'),
    t('home.daySun'),
  ]

  const readinessLevelLabel =
    readiness.level === 'ALTO'
      ? t('home.levelHigh')
      : readiness.level === 'BAJO'
        ? t('home.levelLow')
        : t('home.levelMid')

  const weekNum = Math.min(
    state.goal?.timeline.weekCount ?? 1,
    Math.ceil(
      (Date.now() - new Date(state.goal?.timeline.startDate ?? Date.now()).getTime()) /
        (7 * 24 * 3600 * 1000),
    ) || 1,
  )

  return (
    <div className="space-y-4 animate-slide-up">
      <div className="flex items-start justify-between gap-3">
        <SectionTitle
          title={t('home.heroTitle')}
          subtitle={t('home.heroSubtitle')}
        />
        <button
          type="button"
          onClick={() => setShowNotifs(true)}
          className="relative shrink-0 rounded-xl border border-border p-2 text-ghost"
          aria-label={t('home.notifications')}
        >
          <Bell className="h-5 w-5" />
          {unread > 0 ? (
            <span className="absolute -right-1 -top-1 flex h-4 min-w-4 items-center justify-center rounded-full bg-arterial px-1 text-[10px] text-white">
              {unread}
            </span>
          ) : null}
        </button>
      </div>

      {/* Wearable summary: real data from Health Connect */}
      <Panel className="relative overflow-hidden border-plasma/30 bg-gradient-to-br from-plasma/10 via-bg-panel/95 to-bg-panel p-4">
        <div className="flex items-center justify-between gap-3">
          <div>
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-plasma">
              Wearable
            </p>
            <p className="mt-1 text-base font-semibold text-bone">
              {connectedHealthProvider === 'samsung'
                ? 'Samsung Health / Galaxy'
                : connectedHealthProvider === 'xiaomi'
                  ? 'Mi Fitness / Xiaomi'
                  : 'Sin wearable conectado'}
            </p>
          </div>
          {connectedHealthProvider ? (
            <button
              type="button"
              onClick={() => void refreshWearable()}
              disabled={wearableBusy}
              className="rounded-xl border border-border p-2 text-ghost disabled:opacity-50"
              aria-label="Actualizar wearable"
            >
              <RefreshCw className={`h-4 w-4 ${wearableBusy ? 'animate-spin' : ''}`} />
            </button>
          ) : (
            <Link to="/app/settings" className="text-xs text-plasma">Conectar</Link>
          )}
        </div>

        <div className="mt-3 grid grid-cols-2 gap-2">
          <div className="rounded-xl border border-border/70 bg-bg/35 p-3">
            <HeartPulse className="h-4 w-4 text-arterial" />
            <p className="mt-1 text-xs text-muted">Frecuencia cardíaca</p>
            <p className="num mt-0.5 text-xl text-bone">
              {wearableSnapshot?.heartRateBpm ?? '—'} <span className="text-xs text-ghost">bpm</span>
            </p>
          </div>
          <div className="rounded-xl border border-border/70 bg-bg/35 p-3">
            <Footprints className="h-4 w-4 text-bio" />
            <p className="mt-1 text-xs text-muted">Pasos hoy</p>
            <p className="num mt-0.5 text-xl text-bone">
              {wearableSnapshot?.stepsToday?.toLocaleString('es-CL') ?? '—'}
            </p>
          </div>
        </div>

        {state.wearableWorkouts[0] ? (
          <div className="mt-3 rounded-xl border border-border/70 px-3 py-2">
            <p className="text-xs text-muted">Último entrenamiento del reloj</p>
            <div className="mt-1 flex items-center justify-between gap-3 text-sm">
              <span className="font-medium text-bone">{state.wearableWorkouts[0].exerciseName}</span>
              <span className="num text-ghost">
                {Math.max(1, Math.round(state.wearableWorkouts[0].durationSeconds / 60))} min
              </span>
            </div>
          </div>
        ) : connectedHealthProvider ? (
          <p className="mt-3 text-xs text-muted">Sin entrenamientos del reloj importados todavía.</p>
        ) : null}
      </Panel>

      {/* Guided exercise analysis: complementary, non-BFR */}
      <Panel className="relative overflow-hidden border-bio/40 bg-gradient-to-br from-bio/10 via-bg-panel/95 to-bg-panel p-4">
        <div className="flex items-start gap-3">
          <div className="flex h-11 w-11 shrink-0 items-center justify-center rounded-2xl bg-bio/15 text-bio">
            <PersonStanding className="h-6 w-6" />
          </div>
          <div className="min-w-0 flex-1">
            <p className="text-[11px] font-semibold uppercase tracking-[0.14em] text-bio">
              Análisis en el dispositivo
            </p>
            <p className="mt-1 text-base font-semibold text-bone">Ejercicios guiados</p>
            <p className="mt-1 text-sm text-ghost">
              La cámara guía tu posición, cuenta repeticiones y entrega feedback de técnica sin exigir un reloj.
            </p>
          </div>
        </div>
        <p className="mt-3 text-xs text-muted">Flexiones · Sentadillas · Zancadas · Plancha</p>
        <Link to="/app/guided" className="mt-3 block">
          <Button className="w-full bg-bio text-bg hover:brightness-110">
            Comenzar ejercicio guiado
            <ChevronRight className="h-4 w-4" />
          </Button>
        </Link>
      </Panel>

      {/* Secondary working tool */}
      <Link
        to="/app/cuff"
        className="flex items-center gap-3 rounded-2xl border border-border bg-bg-panel/80 px-4 py-3 hover:border-plasma/40"
      >
        <Armchair className="h-5 w-5 shrink-0 text-plasma" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-medium text-bone">{t('home.cuffCheck')}</p>
          <p className="text-xs text-muted">{t('home.cuffHint')}</p>
        </div>
        <ChevronRight className="h-4 w-4 text-muted" />
      </Link>

      {/* Quieter plan progress */}
      <Panel className="opacity-95">
        <div className="flex items-center justify-between gap-2">
          <div>
            <p className="text-xs text-muted">{t('home.goal', { label: protocol.label })}</p>
            <p className="mt-0.5 text-sm text-ghost">{t('home.planProgress')}</p>
          </div>
          <span className="num text-plasma">{progressPct}%</span>
        </div>
        <div className="mt-2">
          <ProgressBar value={progressPct} />
        </div>
        <p className="mt-2 text-xs text-muted">
          {t('home.sessionsWeek', {
            done: sessionsDone,
            target,
            week: weekNum,
            total: state.goal?.timeline.weekCount ?? '—',
          })}
        </p>
      </Panel>

      {/* De-emphasized secondary surfaces */}
      <div>
        <p className="mb-2 px-0.5 text-[11px] uppercase tracking-[0.14em] text-muted">
          {t('home.moreTools')}
        </p>
        <div className="grid grid-cols-3 gap-2">
          <Link
            to="/app/train"
            className="rounded-2xl border border-border/70 bg-bg-panel/60 p-3 text-center hover:border-border"
          >
            <Map className="mx-auto h-4 w-4 text-ghost" />
            <p className="mt-1.5 text-[11px] text-ghost">{t('home.bodyMap')}</p>
          </Link>
          <Link
            to="/app/workout?finisher=1"
            className="rounded-2xl border border-border/70 bg-bg-panel/60 p-3 text-center hover:border-border"
          >
            <Timer className="mx-auto h-4 w-4 text-ghost" />
            <p className="mt-1.5 text-[11px] text-ghost">{t('home.finisher')}</p>
          </Link>
          <Link
            to="/app/progress"
            className="rounded-2xl border border-border/70 bg-bg-panel/60 p-3 text-center hover:border-border"
          >
            <Activity className="mx-auto h-4 w-4 text-ghost" />
            <p className="mt-1.5 text-[11px] text-ghost">{t('nav.progress')}</p>
          </Link>
        </div>
      </div>

      <button
        type="button"
        onClick={() => setShowExtras((v) => !v)}
        className="w-full rounded-xl border border-border/50 px-3 py-2 text-left text-xs text-muted hover:text-ghost"
      >
        {showExtras ? t('home.hideExtras') : t('home.showExtras')}
      </button>

      {showExtras ? (
        <div className="space-y-3 opacity-90">
          <Panel>
            <p className="font-medium">{t('home.preTrainTitle')}</p>
            <p className="mt-1 text-sm text-ghost">{t('home.preTrainBody')}</p>
            <p className="mt-2 text-[11px] text-muted">{t('home.preTrainDisclaimer')}</p>
          </Panel>

          <Panel>
            <div className="flex items-end justify-between">
              <div>
                <p className="text-sm text-ghost">{t('home.readinessTitle')}</p>
                <p className="num mt-1 text-3xl text-bone">{readiness.total}</p>
                <Badge
                  tone={
                    readiness.level === 'ALTO'
                      ? 'bio'
                      : readiness.level === 'BAJO'
                        ? 'arterial'
                        : 'plasma'
                  }
                >
                  {readinessLevelLabel}
                </Badge>
              </div>
            </div>
            <p className="mt-3 text-sm text-ghost">{readiness.recommendation}</p>
          </Panel>

          <Panel>
            <div className="flex items-center justify-between">
              <p className="font-medium">{t('home.myKit')}</p>
              <Badge>{t('home.garments', { count: state.equipment?.garments?.length ?? 0 })}</Badge>
            </div>
            <p className="mt-1 text-sm text-ghost">
              {state.equipment?.equipment?.join(' · ') || t('home.noEquipment')}
            </p>
          </Panel>

          <Panel>
            <p className="font-medium">{t('home.thisWeek')}</p>
            <div className="mt-3 flex items-end gap-1">
              {Array.from({ length: 7 }).map((_, i) => {
                const d = new Date(weekStart)
                d.setDate(weekStart.getDate() + i)
                const count = weekSessions.filter(
                  (s) => new Date(s.createdAt).toDateString() === d.toDateString(),
                ).length
                return (
                  <div key={i} className="flex flex-1 flex-col items-center gap-1">
                    <div
                      className="w-full rounded-md bg-plasma/80"
                      style={{ height: `${Math.max(6, count * 18)}px` }}
                    />
                    <span className="text-[10px] text-muted">{weekDays[i]}</span>
                  </div>
                )
              })}
            </div>
          </Panel>

          <Panel>
            <p className="mb-2 font-medium">{t('home.recentSessions')}</p>
            {state.sessions.length === 0 ? (
              <p className="text-sm text-muted">{t('home.noSessions')}</p>
            ) : (
              <ul className="space-y-2">
                {state.sessions.slice(0, 4).map((s) => (
                  <li key={s.id} className="flex items-center justify-between text-sm">
                    <span>{s.exerciseName}</span>
                    <span className="num text-ghost">
                      {Math.round(s.totalDurationSeconds / 60)} min
                    </span>
                  </li>
                ))}
              </ul>
            )}
          </Panel>
        </div>
      ) : null}

      {showNotifs && (
        <div className="fixed inset-0 z-50 flex items-end bg-black/70 p-4 sm:items-center sm:justify-center">
          <Panel className="max-h-[70vh] w-full max-w-md overflow-auto">
            <div className="mb-3 flex items-center justify-between">
              <h3 className="font-semibold">{t('home.notifications')}</h3>
              <Button size="sm" variant="ghost" onClick={markAllNotificationsRead}>
                {t('home.markRead')}
              </Button>
            </div>
            <ul className="space-y-2">
              {state.notifications.map((n) => (
                <li
                  key={n.id}
                  className={`rounded-xl border px-3 py-2 ${n.read ? 'border-border opacity-60' : 'border-plasma/30'}`}
                >
                  <button
                    type="button"
                    className="w-full text-left"
                    onClick={() => markNotificationRead(n.id)}
                  >
                    <p className="text-sm font-medium">{n.title}</p>
                    <p className="text-xs text-ghost">{n.description}</p>
                  </button>
                </li>
              ))}
            </ul>
            <Button className="mt-4 w-full" variant="secondary" onClick={() => setShowNotifs(false)}>
              {t('common.close')}
            </Button>
          </Panel>
        </div>
      )}
    </div>
  )
}
