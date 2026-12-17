import { Button, Input, ToggleChip } from './ui'
import { useI18n } from '../i18n'
import { getProtocol } from '../lib/protocols'
import { goalArchetypes, goalConstraints, validGoal } from '../../server/src/goalRules.mjs'
import type { GoalInput } from '../lib/goals'

export function GoalEditor({ value, onChange, onSave }: { value: GoalInput; onChange: (goal: GoalInput) => void; onSave?: () => void }) {
  const { locale } = useI18n()
  const es = locale === 'es', fr = locale === 'fr'
  const text = (a: string, b: string, c: string) => es ? a : fr ? c : b
  const labels = {
    no_impact: text('Sin impacto', 'No impact', 'Sans impact'), bodyweight_only: text('Solo peso corporal', 'Bodyweight only', 'Poids du corps uniquement'), upper_body_only: text('Solo tren superior', 'Upper body only', 'Haut du corps uniquement'), lower_body_only: text('Solo tren inferior', 'Lower body only', 'Bas du corps uniquement'), seated_only: text('Solo ejercicios sentado', 'Seated exercises only', 'Exercices assis uniquement'),
  }
  const milestone = (i: number, patch: Partial<GoalInput['milestones'][number]>) => onChange({ ...value, milestones: value.milestones.map((m, n) => n === i ? { ...m, ...patch } : m) })
  const date = (raw: string) => raw ? new Date(raw + 'T00:00:00.000Z').toISOString() : ''
  return <div className="space-y-4">
    <div className="grid gap-2">{goalArchetypes.map(a => <ToggleChip key={a} selected={value.archetype === a} onClick={() => onChange({ ...value, archetype: a })}>{getProtocol(a).label}</ToggleChip>)}</div>
    {value.archetype === 'sport_specific' && <label className="block text-sm">{text('Deporte', 'Sport', 'Sport')}<Input value={value.sport ?? ''} onChange={e => onChange({ ...value, sport: e.target.value })} /></label>}
    <div className="grid grid-cols-2 gap-2">{(['startDate', 'endDate'] as const).map(key => <label key={key} className="block text-sm">{key === 'startDate' ? text('Fecha de inicio', 'Start date', 'Date de début') : text('Fecha de término', 'End date', 'Date de fin')}<Input type="date" value={value.timeline[key].slice(0, 10)} onChange={e => { const timeline = { ...value.timeline, [key]: date(e.target.value) }; timeline.weekCount = Math.ceil((Date.parse(timeline.endDate) - Date.parse(timeline.startDate)) / 604800000); onChange({ ...value, timeline }) }} /></label>)}</div>
    <fieldset className="space-y-3"><legend className="mb-2 font-medium">{text('Hitos de sesiones', 'Session milestones', 'Objectifs de séances')}</legend>
    {value.milestones.map((m, i) => <div key={i} className="space-y-2 rounded-xl border border-border p-3">
      <label className="block text-sm">{text('Descripción', 'Description', 'Description')}<Input value={m.description} onChange={e => milestone(i, { description: e.target.value })} /></label>
      <label className="block text-sm">{text('Número de sesiones', 'Number of sessions', 'Nombre de séances')}<Input type="number" min={1} max={10000} step={1} value={Number.isFinite(m.targetValue) ? m.targetValue : ''} onChange={e => milestone(i, { targetValue: e.target.valueAsNumber })} /></label>
      <label className="block text-sm">{text('Fecha del hito (opcional)', 'Milestone date (optional)', 'Date de l’objectif (facultatif)')}<Input type="date" min={value.timeline.startDate.slice(0, 10)} max={value.timeline.endDate.slice(0, 10)} value={m.targetDate?.slice(0, 10) ?? ''} onChange={e => milestone(i, { targetDate: date(e.target.value) || undefined })} /></label>
      {value.milestones.length > 1 && <Button type="button" variant="ghost" onClick={() => onChange({ ...value, milestones: value.milestones.filter((_, n) => n !== i) })}>{text('Eliminar hito', 'Remove milestone', 'Supprimer l’objectif')}</Button>}
    </div>)}
    <Button type="button" variant="secondary" disabled={value.milestones.length >= 20} onClick={() => onChange({ ...value, milestones: [...value.milestones, { description: text('Completar sesiones', 'Complete sessions', 'Terminer les séances'), targetValue: 1, unit: 'sesiones' }] })}>{text('Agregar hito', 'Add milestone', 'Ajouter un objectif')}</Button></fieldset>
    <fieldset className="space-y-2"><legend className="mb-2 font-medium">{text('Restricciones', 'Constraints', 'Restrictions')}</legend>{goalConstraints.map(c => <label key={c} className="flex items-center gap-2 text-sm"><input type="checkbox" checked={value.constraints.includes(c)} onChange={e => onChange({ ...value, constraints: e.target.checked ? [...value.constraints.filter(x => !(c === 'upper_body_only' && x === 'lower_body_only') && !(c === 'lower_body_only' && x === 'upper_body_only')), c] : value.constraints.filter(x => x !== c) })} />{labels[c]}</label>)}</fieldset>
    {!validGoal(value) && <p role="alert" className="text-sm text-arterial">{text('Completa el deporte si corresponde, hitos positivos y fechas válidas dentro del plazo (máximo 104 semanas).', 'Enter a sport when applicable, positive milestones and valid dates within the timeline (maximum 104 weeks).', 'Renseignez le sport si nécessaire, des objectifs positifs et des dates valides (104 semaines maximum).')}</p>}
    {onSave && <Button type="button" disabled={!validGoal(value)} onClick={onSave}>{text('Guardar meta', 'Save goal', 'Enregistrer l’objectif')}</Button>}
  </div>
}
