import { GoalEditor } from '../components/GoalEditor'
import { defaultGoal } from '../lib/goals'
import { validGoal } from '../../server/src/goalRules.mjs'
import { useMemo, useState } from 'react'
import { Navigate, useNavigate } from 'react-router-dom'
import { Button, Input, Label, Panel, ToggleChip } from '../components/ui'
import { useI18n } from '../i18n'
import { MyKitPanel } from '../components/MyKitPanel'
import { FITNESS_INTEGRATIONS } from '../lib/fitnessIntegrations'
import { cmToIn, inToCm, kgToLb, lbToKg } from '../lib/utils'
import { useApp } from '../store/AppContext'
import type {
  EquipmentLevel,
  GarmentId,
  PhysicalProfile,
} from '../types'

export function OnboardingPage() {
  const {
    state,
    setOnboardingStep,
    saveProfile,
    submitScreening,
    saveGoal,
    saveEquipment,
    toggleDevice,
    completeOnboarding,
  } = useApp()
  const { t, locale, setLocale } = useI18n()
  const navigate = useNavigate()
  const step = state.user?.onboardingStep ?? 0
  const units = state.preferences.units

  const STEPS = [
    t('onboarding.stepProfile'),
    t('onboarding.stepMedical'),
    t('onboarding.stepGoal'),
    t('onboarding.stepKit'),
    t('onboarding.stepWearables'),
  ] as const

  const QUESTIONS = [
    { key: 'dvt' as const, label: t('onboarding.qDvt') },
    { key: 'highBloodPressure' as const, label: t('onboarding.qHbp') },
    { key: 'pregnant' as const, label: t('onboarding.qPregnant') },
    { key: 'recentSurgery' as const, label: t('onboarding.qSurgery') },
    { key: 'clottingDisorders' as const, label: t('onboarding.qClotting') },
  ]

  const initialProfile: PhysicalProfile = state.profile ?? {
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
  }

  const [profile, setProfile] = useState<PhysicalProfile>(initialProfile)
  const [profileDraft, setProfileDraft] = useState(() => ({
    weight: String(
      units === 'metric'
        ? initialProfile.weightKg
        : Math.round(kgToLb(initialProfile.weightKg) * 10) / 10,
    ),
    height: String(
      units === 'metric'
        ? initialProfile.heightCm
        : Math.round(cmToIn(initialProfile.heightCm) * 10) / 10,
    ),
    systolic: String(initialProfile.systolicMmHg),
    diastolic: String(initialProfile.diastolicMmHg),
    leftArm: String(
      units === 'metric'
        ? initialProfile.limbCircumferences.leftArmCm
        : Math.round(cmToIn(initialProfile.limbCircumferences.leftArmCm) * 10) / 10,
    ),
    rightArm: String(
      units === 'metric'
        ? initialProfile.limbCircumferences.rightArmCm
        : Math.round(cmToIn(initialProfile.limbCircumferences.rightArmCm) * 10) / 10,
    ),
    leftLeg: String(
      units === 'metric'
        ? initialProfile.limbCircumferences.leftLegCm
        : Math.round(cmToIn(initialProfile.limbCircumferences.leftLegCm) * 10) / 10,
    ),
    rightLeg: String(
      units === 'metric'
        ? initialProfile.limbCircumferences.rightLegCm
        : Math.round(cmToIn(initialProfile.limbCircumferences.rightLegCm) * 10) / 10,
    ),
  }))

  const parseDraftNumber = (value: string) => {
    if (value.trim() === '') return null
    const parsed = Number(value)
    return Number.isFinite(parsed) ? parsed : null
  }

  const profileFromDraft = (): PhysicalProfile | null => {
    const weight = parseDraftNumber(profileDraft.weight)
    const height = parseDraftNumber(profileDraft.height)
    const systolic = parseDraftNumber(profileDraft.systolic)
    const diastolic = parseDraftNumber(profileDraft.diastolic)
    const leftArm = parseDraftNumber(profileDraft.leftArm)
    const rightArm = parseDraftNumber(profileDraft.rightArm)
    const leftLeg = parseDraftNumber(profileDraft.leftLeg)
    const rightLeg = parseDraftNumber(profileDraft.rightLeg)

    if (
      weight === null ||
      height === null ||
      systolic === null ||
      diastolic === null ||
      leftArm === null ||
      rightArm === null ||
      leftLeg === null ||
      rightLeg === null
    ) {
      return null
    }

    return {
      ...profile,
      weightKg: units === 'metric' ? weight : lbToKg(weight),
      heightCm: units === 'metric' ? height : inToCm(height),
      systolicMmHg: systolic,
      diastolicMmHg: diastolic,
      limbCircumferences: {
        leftArmCm: units === 'metric' ? leftArm : inToCm(leftArm),
        rightArmCm: units === 'metric' ? rightArm : inToCm(rightArm),
        leftLegCm: units === 'metric' ? leftLeg : inToCm(leftLeg),
        rightLegCm: units === 'metric' ? rightLeg : inToCm(rightLeg),
      },
    }
  }
  const [med, setMed] = useState({
    dvt: false,
    highBloodPressure: false,
    pregnant: false,
    recentSurgery: false,
    clottingDisorders: false,
    physicianClearanceNote: '',
  })
  const [blockedModal, setBlockedModal] = useState(false)
  const [goalDraft, setGoalDraft] = useState(() => state.goal ?? defaultGoal())
  const [garments, setGarments] = useState<GarmentId[]>(
    state.equipment?.garments?.length ? state.equipment.garments : ['hytro_upper'],
  )
  const [equipment, setEquipment] = useState<EquipmentLevel[]>(
    state.equipment?.equipment?.length ? state.equipment.equipment : ['bodyweight'],
  )

  const canContinue = useMemo(() => {
    if (step === 0) {
      const nextProfile = profileFromDraft()
      return Boolean(
        nextProfile &&
          nextProfile.weightKg >= 20 &&
          nextProfile.heightCm >= 100 &&
          nextProfile.systolicMmHg > nextProfile.diastolicMmHg &&
          nextProfile.limbCircumferences.leftArmCm > 0 &&
          nextProfile.limbCircumferences.rightArmCm > 0 &&
          nextProfile.limbCircumferences.leftLegCm > 0 &&
          nextProfile.limbCircumferences.rightLegCm > 0,
      )
    }
    if (step === 2) {
      return validGoal(goalDraft)
    }
    if (step === 3) return garments.length > 0 && equipment.length > 0
    return true
  }, [step, profile, profileDraft, units, goalDraft, garments, equipment])

  if (!state.user) return <Navigate to="/" replace />
  if (state.user.onboardingComplete) return <Navigate to="/app/home" replace />

  const goNext = () => {
    if (step === 0) {
      const nextProfile = profileFromDraft()
      if (!nextProfile) return
      setProfile(nextProfile)
      saveProfile(nextProfile)
      setOnboardingStep(1)
      return
    }
    if (step === 1) {
      const record = submitScreening(med)
      if (!record.medicalClearance) {
        setBlockedModal(true)
        return
      }
      setOnboardingStep(2)
      return
    }
    if (step === 2) {
      saveGoal(goalDraft)
      setOnboardingStep(3)
      return
    }
    if (step === 3) {
      saveEquipment({ garments, equipment })
      setOnboardingStep(4)
      return
    }
    completeOnboarding()
    navigate('/app/home')
  }

  return (
    <div
      className="mx-auto min-h-dvh max-w-lg px-4"
      style={{
        paddingTop: 'max(2.75rem, calc(env(safe-area-inset-top, 0px) + 1rem))',
        paddingBottom: 'max(1.5rem, env(safe-area-inset-bottom, 0px))',
      }}
    >
      <div className="flex items-start justify-between gap-2">
        <div>
          <p className="text-xs uppercase tracking-[0.25em] text-plasma">{t('onboarding.kicker')}</p>
          <h1 className="mt-1 text-2xl font-semibold">{t('onboarding.title')}</h1>
        </div>
        <select
          className="h-9 rounded-lg border border-border bg-bg-panel px-2 text-xs"
          value={locale}
          onChange={(e) => setLocale(e.target.value as typeof locale)}
          aria-label={t('settings.sectionLanguage')}
        >
          <option value="en">EN</option>
          <option value="es">ES</option>
          <option value="fr">FR</option>
        </select>
      </div>

      <div className="mt-5 grid grid-cols-5 gap-2">
        {STEPS.map((label, i) => (
          <div key={`${label}-${i}`} className="text-center">
            <div
              className={`h-1.5 rounded-full ${i <= step ? 'bg-plasma' : 'bg-white/10'}`}
            />
            <p className="mt-1 text-[10px] text-muted">{label}</p>
          </div>
        ))}
      </div>

      <div className="mt-6 animate-slide-up">
        {step === 0 && (
          <div className="space-y-3">
            <Panel>
              <p className="mb-3 text-sm text-ghost">
                {t('onboarding.unitsHint', {
                  units:
                    units === 'metric'
                      ? t('onboarding.unitsMetric')
                      : t('onboarding.unitsImperial'),
                })}
              </p>
              <div className="grid grid-cols-2 gap-3">
                <div>
                  <Label>{t('onboarding.gender')}</Label>
                  <select
                    className="h-11 w-full rounded-xl border border-border bg-bg-panel px-3"
                    value={profile.gender}
                    onChange={(e) =>
                      setProfile({
                        ...profile,
                        gender: e.target.value as PhysicalProfile['gender'],
                      })
                    }
                  >
                    <option value="female">{t('onboarding.female')}</option>
                    <option value="male">{t('onboarding.male')}</option>
                    <option value="other">{t('onboarding.other')}</option>
                  </select>
                </div>
                <div>
                  <Label>
                    {t('onboarding.weight', { unit: units === 'metric' ? 'kg' : 'lb' })}
                  </Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    value={profileDraft.weight}
                    onChange={(e) =>
                      setProfileDraft((current) => ({ ...current, weight: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <Label>
                    {t('onboarding.height', { unit: units === 'metric' ? 'cm' : 'in' })}
                  </Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    value={profileDraft.height}
                    onChange={(e) =>
                      setProfileDraft((current) => ({ ...current, height: e.target.value }))
                    }
                  />
                </div>
                <div>
                  <Label>{t('onboarding.bp')}</Label>
                  <div className="flex gap-2">
                    <Input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={profileDraft.systolic}
                      onChange={(e) =>
                        setProfileDraft((current) => ({ ...current, systolic: e.target.value }))
                      }
                    />
                    <Input
                      type="number"
                      inputMode="numeric"
                      min="0"
                      value={profileDraft.diastolic}
                      onChange={(e) =>
                        setProfileDraft((current) => ({ ...current, diastolic: e.target.value }))
                      }
                    />
                  </div>
                </div>
              </div>
            </Panel>
            <Panel>
              <p className="mb-2 text-sm font-medium">{t('onboarding.circumferences')}</p>
              <p className="mb-3 text-xs text-muted">{t('onboarding.circHint')}</p>
              {(
                [
                  ['leftArmCm', t('onboarding.leftArm')],
                  ['rightArmCm', t('onboarding.rightArm')],
                  ['leftLegCm', t('onboarding.leftLeg')],
                  ['rightLegCm', t('onboarding.rightLeg')],
                ] as const
              ).map(([key, label]) => (
                <div key={key} className="mb-2">
                  <Label>
                    {label} ({units === 'metric' ? 'cm' : 'in'})
                  </Label>
                  <Input
                    type="number"
                    inputMode="decimal"
                    min="0"
                    value={
                      profileDraft[
                        key === 'leftArmCm'
                          ? 'leftArm'
                          : key === 'rightArmCm'
                            ? 'rightArm'
                            : key === 'leftLegCm'
                              ? 'leftLeg'
                              : 'rightLeg'
                      ]
                    }
                    onChange={(e) => {
                      const draftKey =
                        key === 'leftArmCm'
                          ? 'leftArm'
                          : key === 'rightArmCm'
                            ? 'rightArm'
                            : key === 'leftLegCm'
                              ? 'leftLeg'
                              : 'rightLeg'
                      setProfileDraft((current) => ({
                        ...current,
                        [draftKey]: e.target.value,
                      }))
                    }}
                  />
                </div>
              ))}
            </Panel>
          </div>
        )}

        {step === 1 && (
          <Panel>
            <p className="mb-4 text-sm text-ghost">{t('onboarding.screeningHint')}</p>
            <div className="space-y-3">
              {QUESTIONS.map((q) => (
                <div
                  key={q.key}
                  className="flex items-center justify-between gap-3 rounded-xl border border-border px-3 py-3"
                >
                  <p className="text-sm text-bone">{q.label}</p>
                  <div className="flex gap-2">
                    <ToggleChip
                      selected={med[q.key] === false}
                      onClick={() => setMed({ ...med, [q.key]: false })}
                    >
                      {t('common.no')}
                    </ToggleChip>
                    <ToggleChip
                      selected={med[q.key] === true}
                      onClick={() => setMed({ ...med, [q.key]: true })}
                    >
                      {t('common.yes')}
                    </ToggleChip>
                  </div>
                </div>
              ))}
            </div>
          </Panel>
        )}

        {step === 2 && (
          <GoalEditor value={goalDraft} onChange={setGoalDraft} />
        )}

        {step === 3 && (
          <div className="space-y-4">
            <p className="text-sm text-ghost">{t('onboarding.kitHint')}</p>
            <MyKitPanel
              garments={garments}
              equipment={equipment}
              onChange={(nextGarments, nextEquipment) => {
                setGarments(nextGarments)
                setEquipment(nextEquipment)
              }}
            />
          </div>
        )}

        {step === 4 && (
          <div className="space-y-3">
            <p className="text-sm text-ghost">{t('onboarding.wearablesHint')}</p>
            <div className="grid gap-2">
              {FITNESS_INTEGRATIONS.map((w) => {
                const device = state.devices.find((d) => d.provider === w.id)
                const live = w.availability === 'live'
                const connected = live && device?.status !== 'disconnected'
                return (
                  <button
                    key={w.id}
                    type="button"
                    disabled={!live}
                    onClick={() => live && toggleDevice(w.id)}
                    className={`flex w-full items-center justify-between gap-2 rounded-xl border px-3 py-3 text-left text-sm ${
                      live
                        ? connected
                          ? 'border-bio/50 bg-bio/10 text-bone'
                          : 'border-border bg-bg-panel text-ghost'
                        : 'cursor-not-allowed border-border/50 bg-bg-panel/40 text-muted opacity-70'
                    }`}
                  >
                    <span className="font-medium">{t(w.labelKey)}</span>
                    <span className="text-xs">
                      {!live
                        ? t('settings.fitnessComingSoon')
                        : connected
                          ? t('settings.deviceConnected')
                          : t('settings.deviceOff')}
                    </span>
                  </button>
                )
              })}
            </div>
          </div>
        )}
      </div>

      <div className="mt-8 flex gap-2">
        <Button
          variant="secondary"
          className="flex-1"
          disabled={step === 0}
          onClick={() => setOnboardingStep(Math.max(0, step - 1))}
        >
          {t('onboarding.back')}
        </Button>
        <Button className="flex-1" disabled={!canContinue} onClick={goNext}>
          {step === 4 ? t('onboarding.finish') : t('onboarding.next')}
        </Button>
      </div>

      {step === 4 && (
        <Button
          variant="ghost"
          className="mt-2 w-full"
          onClick={() => {
            completeOnboarding()
            navigate('/app/home')
          }}
        >
          {t('onboarding.skipWearables')}
        </Button>
      )}

      {blockedModal && (
        <div className="fixed inset-0 z-50 flex items-end justify-center bg-black/70 p-4 sm:items-center">
          <Panel className="w-full max-w-md border-arterial/50">
            <h2 className="text-lg font-semibold text-arterial">{t('banner.blockedTitle')}</h2>
            <p className="mt-2 text-sm text-ghost">{t('banner.blockedBody')}</p>
            <div className="mt-4 flex gap-2">
              <Button
                variant="secondary"
                className="flex-1"
                onClick={() => setBlockedModal(false)}
              >
                {t('onboarding.back')}
              </Button>
              <Button
                variant="danger"
                className="flex-1"
                onClick={() => {
                  setBlockedModal(false)
                  setOnboardingStep(2)
                }}
              >
                {t('onboarding.next')}
              </Button>
            </div>
          </Panel>
        </div>
      )}
    </div>
  )
}
