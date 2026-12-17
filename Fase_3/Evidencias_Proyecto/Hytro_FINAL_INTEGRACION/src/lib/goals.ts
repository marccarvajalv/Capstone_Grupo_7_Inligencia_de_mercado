import type { TrainingGoal, WorkoutSession } from '../types'
export type GoalInput = Omit<TrainingGoal, 'id' | 'isActive' | 'createdAt'>
export function defaultGoal(): GoalInput {
  const start = new Date(); start.setUTCHours(0, 0, 0, 0)
  const end = new Date(start); end.setUTCDate(end.getUTCDate() + 56)
  return { archetype: 'hypertrophy', sport: '', milestones: [{ description: 'Completar sesiones', targetValue: 16, unit: 'sesiones', targetDate: end.toISOString() }], timeline: { startDate: start.toISOString(), endDate: end.toISOString(), weekCount: 8 }, constraints: [] }
}
export function sessionsForGoal(sessions: WorkoutSession[], goal: TrainingGoal | null) {
  if (!goal) return []
  const end = Date.parse(goal.timeline.endDate) + (goal.timeline.endDate.includes('T00:00:00') ? 86399999 : 0)
  return sessions.filter(s => Date.parse(s.createdAt) >= Date.parse(goal.timeline.startDate) && Date.parse(s.createdAt) <= end && (s.goalId ? s.goalId === goal.id : s.goalArchetype === goal.archetype && Date.parse(s.createdAt) >= Date.parse(goal.createdAt)))
}

export function buildGoal(input: GoalInput, current: TrainingGoal | null, id: string, now: string): TrainingGoal {
  const editing = current?.archetype === input.archetype
  return { ...input, sport: input.archetype === 'sport_specific' ? input.sport?.trim() : undefined, id: editing ? current!.id : id, isActive: true, createdAt: editing ? current!.createdAt : now }
}
