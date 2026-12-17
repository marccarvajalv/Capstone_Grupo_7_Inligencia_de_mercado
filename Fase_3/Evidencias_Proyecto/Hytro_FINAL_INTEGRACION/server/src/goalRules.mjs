export const goalArchetypes = ['rehabilitation', 'hypertrophy', 'endurance', 'general_fitness', 'sport_specific']
export const goalConstraints = ['no_impact', 'bodyweight_only', 'upper_body_only', 'lower_body_only', 'seated_only']
export function validGoal(g) {
  if (!g || !goalArchetypes.includes(g.archetype)) return false
  if (g.archetype === 'sport_specific' && (typeof g.sport !== 'string' || g.sport.trim().length < 2)) return false
  const start = Date.parse(g.timeline?.startDate), end = Date.parse(g.timeline?.endDate)
  if (!Number.isFinite(start) || !Number.isFinite(end) || end <= start) return false
  if (!Number.isInteger(g.timeline.weekCount) || g.timeline.weekCount < 1 || g.timeline.weekCount > 104) return false
  if (g.timeline.weekCount !== Math.ceil((end - start) / 604800000)) return false
  if (!Array.isArray(g.milestones) || !g.milestones.length || g.milestones.length > 20) return false
  if (!g.milestones.every(m => m && typeof m.description === 'string' && m.description.trim().length > 0 && Number.isInteger(m.targetValue) && m.targetValue > 0 && m.targetValue <= 10000 && m.unit === 'sesiones' && (!m.targetDate || (Date.parse(m.targetDate) >= start && Date.parse(m.targetDate) <= end)))) return false
  if (!Array.isArray(g.constraints) || !g.constraints.every(c => goalConstraints.includes(c))) return false
  return !(g.constraints.includes('upper_body_only') && g.constraints.includes('lower_body_only'))
}
