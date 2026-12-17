import test from 'node:test'
import assert from 'node:assert/strict'
import { EXERCISES, filterExercisesForEquipment, normalizeEquipment } from '../src/data/exercises.ts'

const ids = (levels) => filterExercisesForEquipment(EXERCISES, levels).map((e) => e.id)
const gymOnly = (levels) =>
  filterExercisesForEquipment(EXERCISES, levels).filter((e) =>
    e.equipmentTags.every((t) => t === 'home_gym' || t === 'full_gym'),
  )

test('bodyweight hides gym-only exercises; home_gym adds them and removing it hides them', () => {
  const bodyweight = ids(['bodyweight'])
  assert.equal(gymOnly(['bodyweight']).length, 0)
  const withHome = ids(['bodyweight', 'home_gym'])
  assert.ok(withHome.length > bodyweight.length)
  assert.ok(withHome.some((id) => !bodyweight.includes(id)))
  assert.deepEqual(ids(['bodyweight']), bodyweight)
})

test('normalizeEquipment drops duplicates and unknown values and keeps bodyweight', () => {
  assert.deepEqual(normalizeEquipment(['home_gym', 'home_gym', 'sala_inventada', 'bodyweight']), [
    'home_gym',
    'bodyweight',
  ])
  assert.deepEqual(normalizeEquipment(['full_gym']), ['full_gym', 'bodyweight'])
  assert.deepEqual(normalizeEquipment(undefined), ['bodyweight'])
})
