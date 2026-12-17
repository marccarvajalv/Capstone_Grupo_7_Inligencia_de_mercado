import { useState } from 'react'
import { useNavigate } from 'react-router-dom'
import { Button, Input, Label, Panel, SectionTitle, ToggleChip } from '../components/ui'
import { MyKitPanel } from '../components/MyKitPanel'
import { useI18n, type Locale } from '../i18n'
import { getApiBase, isApiBackendConfigured, setApiBase } from '../lib/apiClient'
import { getBackendMode } from '../lib/backendMode'
import {
  getEmulatorHost,
  getFirebaseMode,
  setEmulatorHost,
} from '../lib/firebase'
import { getProtocol } from '../lib/protocols'
import { useApp } from '../store/AppContext'
import { useTheme, type Theme } from '../theme'
import { FITNESS_INTEGRATIONS } from '../lib/fitnessIntegrations'
import {
  connectAndReadProvider,
  openHealthConnectSettings,
  readProviderWorkouts,
  type HealthConnectProvider,
  type HealthSnapshot,
} from '../lib/healthConnect'
import type {
  GoalArchetype,
  PhysicalProfile,
  WearableProvider,
} from '../types'

const ARCHETYPES: GoalArchetype[] = [
  'rehabilitation',
  'hypertrophy',
  'endurance',
  'general_fitness',
  'sport_specific',
]


export function SettingsPage() {
  const {
    state,
    saveProfile,
    saveGoal,
    saveEquipment,
    submitScreening,
    toggleDevice,
    importWearableWorkouts,
    updatePreferences,
    deleteAccount,
    resetDemo,
    signOutUser,
    firebaseEnabled,
    authMode,
    syncOnline,
    lastSyncMessage,
    firebaseModeLabel,
  } = useApp()
  const { t, locale, setLocale } = useI18n()
  const { theme, setTheme } = useTheme()
  const navigate = useNavigate()
  const [section, setSection] = useState<string | null>(null)
  const [deleteText, setDeleteText] = useState('')
  const [med, setMed] = useState({
    dvt: false,
    highBloodPressure: false,
    pregnant: false,
    recentSurgery: false,
    clottingDisorders: false,
    physicianClearanceNote: '',
  })
  const [profile, setProfile] = useState<PhysicalProfile>(
    state.profile ?? {
      gender: 'other',
      weightKg: 70,
      heightCm: 170,
      systolicMmHg: 120,
      diastolicMmHg: 80,
      limbCircumferences: {
        leftArmCm: 32,
        rightArmCm: 32,
        leftLegCm: 55,
        rightLegCm: 55,
      },
    },
  )
  const [garments, setGarments] = useState(state.equipment?.garments ?? ['hytro_upper'])
  const [equipment, setEquipment] = useState(
    state.equipment?.equipment ?? (['bodyweight'] as typeof state.equipment.equipment),
  )
  const [message, setMessage] = useState('')
  const [healthBusy, setHealthBusy] = useState<HealthConnectProvider | null>(null)
  const [healthSnapshots, setHealthSnapshots] = useState<Partial<Record<HealthConnectProvider, HealthSnapshot>>>({})
  const [emulatorHost, setEmulatorHostInput] = useState(() => getEmulatorHost())
  const [apiBaseInput, setApiBaseInput] = useState(() => getApiBase())
  const emulatorMode = getFirebaseMode() === 'emulator' && !isApiBackendConfigured()
  const apiMode = getBackendMode() === 'api'

  const questions = [
    { key: 'dvt' as const, label: t('settings.qDvt') },
    { key: 'highBloodPressure' as const, label: t('settings.qHbp') },
    { key: 'pregnant' as const, label: t('settings.qPregnant') },
    { key: 'recentSurgery' as const, label: t('settings.qSurgery') },
    { key: 'clottingDisorders' as const, label: t('settings.qClotting') },
  ]


  const sections = [
    { id: 'goal', label: t('settings.sectionGoal') },
    { id: 'profile', label: t('settings.sectionProfile') },
    { id: 'kit', label: t('settings.sectionKit') },
    { id: 'devices', label: t('settings.sectionDevices') },
    { id: 'medical', label: t('settings.sectionMedical') },
    { id: 'notifications', label: t('settings.sectionNotifications') },
    { id: 'units', label: t('settings.sectionUnits') },
    ...((emulatorMode || apiMode) ? [{ id: 'backend', label: t('settings.sectionBackend') }] : []),
    { id: 'account', label: t('settings.sectionAccount') },
  ]

  const openSection = (id: string) => {
    setSection((prev) => (prev === id ? null : id))
  }

  const localeOptions: { id: Locale; label: string }[] = [
    { id: 'en', label: t('settings.langEn') },
    { id: 'es', label: t('settings.langEs') },
    { id: 'fr', label: t('settings.langFr') },
  ]

  const themeOptions: { id: Theme; label: string }[] = [
    { id: 'light', label: t('settings.themeLight') },
    { id: 'dark', label: t('settings.themeDark') },
    { id: 'high-contrast', label: t('settings.themeHighContrast') },
  ]

  const isHealthConnectProvider = (provider: WearableProvider): provider is HealthConnectProvider =>
    provider === 'samsung' || provider === 'xiaomi'


  const healthSourceLabel = (source?: string) => {
    if (!source) return 'Health Connect'
    const value = source.toLowerCase()
    if (value.includes('com.sec.android.app.shealth') || value.includes('samsung')) {
      return 'Samsung Health · Health Connect'
    }
    if (value.includes('com.xiaomi.wearable') || value.includes('xiaomi') || value.includes('mi fitness')) {
      return 'Mi Fitness · Health Connect'
    }
    if (value.includes('health connect')) return source
    return source
  }

  const handleHealthConnectProvider = async (provider: HealthConnectProvider) => {
    try {
      setHealthBusy(provider)
      setMessage('Abriendo permisos de Health Connect…')
      const current = state.devices.find((d) => d.provider === provider)
      // Explicit user action: refresh authorization too, so new scopes such as workouts are requested.
      const snapshot = await connectAndReadProvider(provider)

      setHealthSnapshots((prev) => ({ ...prev, [provider]: snapshot }))
      if (snapshot.connected && current?.status !== 'connected') toggleDevice(provider)

      const workouts = snapshot.connected ? await readProviderWorkouts(provider, 30) : []
      importWearableWorkouts(workouts)
      const sourceLabel = provider === 'samsung' ? 'Samsung Health' : 'Mi Fitness / Xiaomi'
      setMessage(
        snapshot.message ??
          `${sourceLabel} sincronizado mediante Health Connect · ${workouts.length} entrenamiento${workouts.length === 1 ? '' : 's'} del reloj importado${workouts.length === 1 ? '' : 's'}.`,
      )
    } catch (error) {
      setMessage(`No se pudo leer Health Connect: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setHealthBusy(null)
    }
  }

  const syncSuffix = firebaseEnabled
    ? syncOnline
      ? ` · ${t('settings.syncOnline')}`
      : ` · ${t('settings.syncOffline')}`
    : ''

  const renderSectionContent = (sectionId: string) => (
    <>
      {sectionId === 'backend' && apiMode && (
        <Panel>
          <p className="mb-3 text-sm text-ghost">{t('settings.apiHint')}</p>
          <Label>{t('settings.apiBase')}</Label>
          <Input
            value={apiBaseInput}
            onChange={(e) => setApiBaseInput(e.target.value)}
            placeholder="https://….trycloudflare.com"
          />
          <Button
            type="button"
            className="mt-3"
            onClick={() => {
              setApiBase(apiBaseInput)
              setMessage(t('settings.apiSaved'))
              window.setTimeout(() => window.location.reload(), 400)
            }}
          >
            {t('settings.saveReload')}
          </Button>
        </Panel>
      )}

      {sectionId === 'backend' && emulatorMode && (
        <Panel>
          <p className="mb-3 text-sm text-ghost">{t('settings.emulatorHint')}</p>
          <Label>{t('settings.emulatorHost')}</Label>
          <Input
            value={emulatorHost}
            onChange={(e) => setEmulatorHostInput(e.target.value)}
            placeholder="192.168.1.20 o 10.0.2.2"
          />
          <div className="mt-3 flex flex-wrap gap-2">
            <Button
              type="button"
              onClick={() => {
                setEmulatorHost(emulatorHost)
                setMessage(t('settings.hostSaved'))
                window.setTimeout(() => window.location.reload(), 400)
              }}
            >
              {t('settings.saveReload')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEmulatorHostInput('10.0.2.2')
                setEmulatorHost('10.0.2.2')
                setMessage(t('settings.hostAndroidSaved'))
                window.setTimeout(() => window.location.reload(), 400)
              }}
            >
              {t('settings.androidEmulator')}
            </Button>
            <Button
              type="button"
              variant="ghost"
              onClick={() => {
                setEmulatorHostInput('127.0.0.1')
                setEmulatorHost('127.0.0.1')
                setMessage(t('settings.hostLocalSaved'))
                window.setTimeout(() => window.location.reload(), 400)
              }}
            >
              {t('settings.localhost')}
            </Button>
          </div>
        </Panel>
      )}

      {sectionId === 'goal' && (
        <Panel>
          <p className="mb-3 text-sm text-ghost">{t('settings.goalHint')}</p>
          <div className="grid gap-2">
            {ARCHETYPES.map((a) => (
              <ToggleChip
                key={a}
                selected={state.goal?.archetype === a}
                onClick={() => {
                  const start = new Date()
                  const end = new Date()
                  end.setDate(end.getDate() + 56)
                  saveGoal({
                    archetype: a,
                    milestones: [
                      {
                        description: t('settings.milestoneSessions'),
                        targetValue: 16,
                        unit: 'sesiones',
                      },
                    ],
                    timeline: {
                      startDate: start.toISOString(),
                      endDate: end.toISOString(),
                      weekCount: 8,
                    },
                    constraints: [],
                    sport: a === 'sport_specific' ? t('settings.sport') : undefined,
                  })
                  setMessage(t('settings.goalUpdated', { label: getProtocol(a).label }))
                }}
              >
                {getProtocol(a).label}
              </ToggleChip>
            ))}
          </div>
        </Panel>
      )}

      {sectionId === 'profile' && (
        <Panel className="space-y-2">
          <div>
            <Label>{t('settings.weightKg')}</Label>
            <Input
              type="number"
              value={profile.weightKg}
              onChange={(e) => setProfile({ ...profile, weightKg: Number(e.target.value) })}
            />
          </div>
          <div>
            <Label>{t('settings.heightCm')}</Label>
            <Input
              type="number"
              value={profile.heightCm}
              onChange={(e) => setProfile({ ...profile, heightCm: Number(e.target.value) })}
            />
          </div>
          <div className="grid grid-cols-2 gap-2">
            <div>
              <Label>{t('settings.sys')}</Label>
              <Input
                type="number"
                value={profile.systolicMmHg}
                onChange={(e) => setProfile({ ...profile, systolicMmHg: Number(e.target.value) })}
              />
            </div>
            <div>
              <Label>{t('settings.dia')}</Label>
              <Input
                type="number"
                value={profile.diastolicMmHg}
                onChange={(e) => setProfile({ ...profile, diastolicMmHg: Number(e.target.value) })}
              />
            </div>
          </div>
          <Button
            className="w-full"
            onClick={() => {
              saveProfile(profile)
              setMessage(t('settings.profileSaved'))
            }}
          >
            {t('settings.saveProfile')}
          </Button>
        </Panel>
      )}

      {sectionId === 'kit' && (
        <Panel className="space-y-3">
          <MyKitPanel
            garments={garments}
            equipment={equipment}
            onChange={(nextGarments, nextEquipment) => {
              setGarments(nextGarments)
              setEquipment(nextEquipment)
            }}
          />
          <Button
            className="w-full"
            onClick={() => {
              saveEquipment({ garments, equipment })
              setMessage(t('settings.kitUpdated'))
            }}
          >
            {t('settings.saveKit')}
          </Button>
        </Panel>
      )}

      {sectionId === 'devices' && (
        <Panel className="space-y-3">
          <p className="text-sm text-ghost">{t('settings.fitnessHint')}</p>
          {FITNESS_INTEGRATIONS.map((w) => {
            const d = state.devices.find((x) => x.provider === w.id)
            const live = w.availability === 'live'
            const on = live && d?.status !== 'disconnected'
            const healthProvider: HealthConnectProvider | null = isHealthConnectProvider(w.id)
              ? w.id
              : null
            const snapshot = healthProvider ? healthSnapshots[healthProvider] : undefined
            const busy = healthProvider ? healthBusy === healthProvider : false
            return (
              <div key={w.id} className="space-y-2">
                <button
                  type="button"
                  disabled={!live || busy}
                  onClick={() => {
                    if (!live) return
                    if (healthProvider) void handleHealthConnectProvider(healthProvider)
                    else toggleDevice(w.id)
                  }}
                  className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-3 text-left text-sm transition ${
                    live
                      ? on
                        ? 'border-bio/50 bg-bio/10 text-bone'
                        : 'border-border bg-bg-panel text-ghost hover:border-plasma/40'
                      : 'cursor-not-allowed border-border/50 bg-bg-panel/40 text-muted opacity-70'
                  }`}
                >
                  <span className="font-medium">{t(w.labelKey)}</span>
                  <span className="shrink-0 text-xs">
                    {!live
                      ? t('settings.fitnessComingSoon')
                      : busy
                        ? 'leyendo…'
                        : on
                          ? healthProvider
                            ? 'actualizar'
                            : t('settings.deviceConnected')
                          : healthProvider
                            ? 'conectar'
                            : t('settings.deviceOff')}
                  </span>
                </button>
                {healthProvider && snapshot?.connected ? (
                  <div className="rounded-xl border border-bio/30 bg-bio/5 px-3 py-2 text-xs text-ghost">
                    <div className="flex flex-wrap gap-x-4 gap-y-1">
                      <span>❤️ FC: <strong className="text-bone">{snapshot.heartRateBpm ?? '—'} bpm</strong></span>
                      <span>👟 Pasos hoy: <strong className="text-bone">{snapshot.stepsToday?.toLocaleString('es-CL') ?? '—'}</strong></span>
                    </div>
                    <p className="mt-1 text-muted">
                      Fuente FC: {healthSourceLabel(snapshot.heartRateSource)}
                    </p>
                    {snapshot.stepsSource ? (
                      <p className="mt-0.5 text-muted">Pasos: {healthSourceLabel(snapshot.stepsSource)}</p>
                    ) : null}
                    {snapshot.stepsAuthorized === false ? (
                      <p className="mt-1 text-amber-300">Permiso de pasos: no concedido.</p>
                    ) : snapshot.stepsAuthorized === true && snapshot.stepsToday == null ? (
                      <p className="mt-1 text-muted">Permiso de pasos: concedido · registros hoy: {snapshot.stepSamplesCount ?? 0}</p>
                    ) : null}
                    {snapshot.message ? <p className="mt-1 text-amber-300">{snapshot.message}</p> : null}
                  </div>
                ) : null}
              </div>
            )
          })}
          <Button type="button" variant="secondary" className="w-full" onClick={() => void openHealthConnectSettings()}>
            Abrir Health Connect
          </Button>
        </Panel>
      )}

      {sectionId === 'medical' && (
        <Panel className="space-y-3">
          <p className="text-sm text-ghost">
            {t('settings.lastClearance')}{' '}
            {state.medicalHistory[0]
              ? state.medicalHistory[0].medicalClearance
                ? t('settings.clearanceOk')
                : t('settings.clearanceBlocked')
              : t('settings.noScreening')}
          </p>
          {questions.map((q) => (
            <div key={q.key} className="flex items-center justify-between gap-2 text-sm">
              <span>{q.label}</span>
              <div className="flex gap-2">
                <ToggleChip selected={!med[q.key]} onClick={() => setMed({ ...med, [q.key]: false })}>
                  {t('common.no')}
                </ToggleChip>
                <ToggleChip selected={med[q.key]} onClick={() => setMed({ ...med, [q.key]: true })}>
                  {t('common.yes')}
                </ToggleChip>
              </div>
            </div>
          ))}
          <div>
            <Label>{t('settings.medicalNote')}</Label>
            <Input
              value={med.physicianClearanceNote}
              onChange={(e) => setMed({ ...med, physicianClearanceNote: e.target.value })}
            />
          </div>
          <Button
            className="w-full"
            onClick={() => {
              const r = submitScreening(med)
              setMessage(
                r.medicalClearance
                  ? t('settings.clearanceGranted')
                  : t('settings.trainingBlocked'),
              )
            }}
          >
            {t('settings.resubmitScreening')}
          </Button>
        </Panel>
      )}

      {sectionId === 'notifications' && (
        <Panel className="space-y-2">
          {(
            [
              ['cycles', 'settings.notifCycles'],
              ['calories', 'settings.notifCalories'],
              ['recovery', 'settings.notifRecovery'],
              ['activity', 'settings.notifActivity'],
              ['nutrition', 'settings.notifNutrition'],
              ['goals', 'settings.notifGoals'],
            ] as const
          ).map(([key, labelKey]) => (
            <ToggleChip
              key={key}
              selected={state.preferences.notifications[key]}
              onClick={() =>
                updatePreferences({
                  notifications: {
                    ...state.preferences.notifications,
                    [key]: !state.preferences.notifications[key],
                  },
                })
              }
            >
              {t(labelKey)}
            </ToggleChip>
          ))}
        </Panel>
      )}

      {sectionId === 'units' && (
        <Panel className="flex gap-2">
          <ToggleChip
            selected={state.preferences.units === 'metric'}
            onClick={() => updatePreferences({ units: 'metric' })}
          >
            {t('settings.unitsMetric')}
          </ToggleChip>
          <ToggleChip
            selected={state.preferences.units === 'imperial'}
            onClick={() => updatePreferences({ units: 'imperial' })}
          >
            {t('settings.unitsImperial')}
          </ToggleChip>
        </Panel>
      )}

      {sectionId === 'account' && (
        <Panel className="space-y-3">
          <p className="text-sm text-ghost">
            {state.user?.displayName} · {state.user?.email}
          </p>
          {firebaseEnabled && authMode === 'firebase' ? (
            <Button
              variant="secondary"
              className="w-full"
              onClick={() => {
                void signOutUser().then(() => navigate('/'))
              }}
            >
              {t('settings.signOut')}
            </Button>
          ) : null}
          <Button
            variant="secondary"
            className="w-full"
            onClick={() => {
              resetDemo()
              navigate('/')
            }}
          >
            {t('settings.resetDemo')}
          </Button>
          <div className="flex gap-2 text-xs">
            <button
              type="button"
              className="text-plasma underline"
              onClick={() => navigate('/legal/privacy')}
            >
              {t('settings.privacy')}
            </button>
            <button
              type="button"
              className="text-plasma underline"
              onClick={() => navigate('/legal/terms')}
            >
              {t('settings.terms')}
            </button>
          </div>
          <div>
            <Label>
              {apiMode ? t('settings.deletePromptApi') : t('settings.deletePromptLocal')}
            </Label>
            <Input value={deleteText} onChange={(e) => setDeleteText(e.target.value)} />
          </div>
          <Button
            variant="danger"
            className="w-full"
            onClick={() => {
              void deleteAccount(deleteText).then((ok) => {
                if (ok) navigate('/')
                else
                  setMessage(
                    t('settings.deleteConfirmWrong', {
                      word: apiMode ? 'ELIMINAR' : 'DELETE',
                    }),
                  )
              })
            }}
          >
            {t('settings.deleteAccount')}
          </Button>
        </Panel>
      )}

    </>
  )

  return (
    <div className="space-y-4 animate-slide-up">
      <SectionTitle title={t('settings.title')} subtitle={t('settings.subtitle')} />
      <Panel className="text-sm text-ghost">
        <p>
          {firebaseModeLabel} · {t('settings.session', { mode: authMode })}
          {syncSuffix}
        </p>
        {lastSyncMessage ? <p className="mt-1 text-xs text-muted">{lastSyncMessage}</p> : null}
      </Panel>
      {message && <p className="text-sm text-bio">{message}</p>}

      {/* Language + theme always visible (were buried under accordion / off-screen) */}
      <Panel className="space-y-3">
        <p className="text-sm font-medium text-bone">{t('settings.sectionLanguage')}</p>
        <p className="text-sm text-ghost">{t('settings.languageHint')}</p>
        <div className="flex flex-wrap gap-2">
          {localeOptions.map((opt) => (
            <ToggleChip
              key={opt.id}
              selected={locale === opt.id}
              onClick={() => setLocale(opt.id)}
            >
              {opt.label}
            </ToggleChip>
          ))}
        </div>
      </Panel>

      <Panel className="space-y-3">
        <p className="text-sm font-medium text-bone">{t('settings.sectionTheme')}</p>
        <p className="text-sm text-ghost">{t('settings.themeHint')}</p>
        <div className="grid grid-cols-1 gap-2 sm:grid-cols-3">
          {themeOptions.map((opt) => (
            <ToggleChip
              key={opt.id}
              selected={theme === opt.id}
              onClick={() => {
                setTheme(opt.id)
                setMessage(`${t('settings.sectionTheme')}: ${opt.label}`)
              }}
            >
              {opt.label}
            </ToggleChip>
          ))}
        </div>
      </Panel>

      <div className="grid gap-2">
        {sections.map((s) => {
          const isOpen = section === s.id

          return (
            <div key={s.id} className="space-y-2">
              <button
                type="button"
                onClick={() => openSection(s.id)}
                className="flex w-full items-center justify-between rounded-xl border border-border bg-bg-panel px-4 py-3 text-left text-sm hover:border-plasma/40"
                aria-expanded={isOpen}
              >
                {s.label}
                <span className="text-muted" aria-hidden>
                  {isOpen ? '−' : '+'}
                </span>
              </button>

              {isOpen ? (
                <div className="animate-slide-up">
                  {renderSectionContent(s.id)}
                </div>
              ) : null}
            </div>
          )
        })}
      </div>
    </div>
  )
}
