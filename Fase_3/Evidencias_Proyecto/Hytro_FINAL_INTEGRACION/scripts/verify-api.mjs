/** Smoke against Capstone/Alloxentric API. Usage: node scripts/verify-api.mjs [baseUrl] */
const base = (process.argv[2] || process.env.VITE_API_BASE || 'http://127.0.0.1:8787').replace(
  /\/$/,
  '',
)

function assert(cond, msg) {
  if (!cond) throw new Error(msg)
}

function codeOf(body) {
  if (typeof body?.error === 'string') return body.error
  return body?.error?.code
}

let ipSeq = 0
async function json(path, init = {}) {
  ipSeq += 1
  const r = await fetch(`${base}${path}`, {
    ...init,
    headers: {
      'Content-Type': 'application/json',
      'X-Client-Id': 'client_demo',
      'X-Forwarded-For': `203.0.113.${(ipSeq % 200) + 1}`,
      ...(init.headers || {}),
    },
  })
  const body = await r.json().catch(() => ({}))
  return { r, body }
}

const health = await fetch(`${base}/health`).then((r) => r.json())
assert(health.ok, 'health failed')

const openapi = await fetch(`${base}/openapi.yaml`)
assert(openapi.ok, 'openapi.yaml missing')

{
  const { r } = await json('/api/v1/auth/register', {
    method: 'POST',
    body: JSON.stringify({
      email: `weak_${Date.now()}@hytro.test`,
      password: 'short',
      displayName: 'Weak',
    }),
  })
  assert(r.status === 400, `weak password should 400, got ${r.status}`)
}

const email = `capstone_${Date.now()}@hytro.test`
const password = 'HytroCap1'
const blockedEmail = `blocked_${Date.now()}@hytro.test`

const reg = await json('/api/v1/auth/register', {
  method: 'POST',
  body: JSON.stringify({ email, password, displayName: 'Capstone Tester' }),
})
assert(reg.r.ok, `register failed: ${JSON.stringify(reg.body)}`)
const accessToken = reg.body.accessToken || reg.body.token
assert(accessToken, 'missing access token')
if (reg.body.verifyEmailToken) {
  await json('/api/v1/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token: reg.body.verifyEmailToken }),
  })
}

await json('/api/v1/medical-screenings', {
  method: 'POST',
  headers: { Authorization: `Bearer ${accessToken}` },
  body: JSON.stringify({
    dvt: false,
    highBloodPressure: false,
    pregnant: false,
    recentSurgery: false,
    clottingDisorders: false,
  }),
})

const workoutId = `w_${Date.now()}`
const workout = await json('/api/v1/workouts', {
  method: 'POST',
  headers: { Authorization: `Bearer ${accessToken}` },
  body: JSON.stringify({ id: workoutId, exerciseName: 'Squat', totalDurationSeconds: 120 }),
})
assert(workout.r.status === 201, `workout create failed: ${JSON.stringify(workout.body)}`)

const dup = await json('/api/v1/workouts', {
  method: 'POST',
  headers: { Authorization: `Bearer ${accessToken}` },
  body: JSON.stringify({ id: workoutId, exerciseName: 'Squat' }),
})
assert(dup.r.status === 409, `expected DUPLICATE_WORKOUT 409, got ${dup.r.status}`)
assert(codeOf(dup.body) === 'DUPLICATE_WORKOUT', 'missing DUPLICATE_WORKOUT code')

const blockedReg = await json('/api/v1/auth/register', {
  method: 'POST',
  body: JSON.stringify({ email: blockedEmail, password, displayName: 'Blocked User' }),
})
const blockedToken = blockedReg.body.accessToken || blockedReg.body.token
if (blockedReg.body.verifyEmailToken) {
  await json('/api/v1/auth/verify-email', {
    method: 'POST',
    body: JSON.stringify({ token: blockedReg.body.verifyEmailToken }),
  })
}
await json('/api/v1/medical-screenings', {
  method: 'POST',
  headers: { Authorization: `Bearer ${blockedToken}` },
  body: JSON.stringify({
    dvt: true,
    highBloodPressure: false,
    pregnant: false,
    recentSurgery: false,
    clottingDisorders: false,
  }),
})
const blockedWorkout = await json('/api/v1/workouts', {
  method: 'POST',
  headers: { Authorization: `Bearer ${blockedToken}` },
  body: JSON.stringify({ id: `bw_${Date.now()}`, exerciseName: 'Should fail' }),
})
assert(blockedWorkout.r.status === 403, `expected medical 403, got ${blockedWorkout.r.status}`)
assert(codeOf(blockedWorkout.body) === 'MEDICAL_CLEARANCE_REQUIRED', 'missing MEDICAL code')

const equipGet = await json('/api/v1/equipment', {
  headers: { Authorization: `Bearer ${accessToken}` },
})
assert(equipGet.r.status === 200, `equipment GET failed: ${equipGet.r.status}`)

const equipBody = { garments: ['hytro_upper', 'manual_band'], equipment: ['bodyweight', 'home_gym'] }
const equipPut = await json('/api/v1/equipment', {
  method: 'PUT',
  headers: { Authorization: `Bearer ${accessToken}` },
  body: JSON.stringify(equipBody),
})
assert(equipPut.r.status === 200, `equipment PUT failed: ${JSON.stringify(equipPut.body)}`)

const equipAgain = await json('/api/v1/equipment', {
  headers: { Authorization: `Bearer ${accessToken}` },
})
assert(equipAgain.r.status === 200, `equipment GET after PUT failed: ${equipAgain.r.status}`)
assert(
  JSON.stringify(equipAgain.body.item?.garments) === JSON.stringify(equipBody.garments) &&
    JSON.stringify(equipAgain.body.item?.equipment) === JSON.stringify(equipBody.equipment),
  'equipment GET did not return saved values',
)

const badEquip = await json('/api/v1/equipment', {
  method: 'PUT',
  headers: { Authorization: `Bearer ${accessToken}` },
  body: JSON.stringify({ equipment: ['sala_inventada'] }),
})
assert(badEquip.r.status === 400, `expected INVALID_EQUIPMENT 400, got ${badEquip.r.status}`)
assert(codeOf(badEquip.body) === 'INVALID_EQUIPMENT', 'missing INVALID_EQUIPMENT code')

const noAuth = await json('/api/v1/equipment', {
  method: 'PUT',
  body: JSON.stringify(equipBody),
})
assert(noAuth.r.status === 401, `equipment PUT without auth should 401, got ${noAuth.r.status}`)

const relogin = await json('/api/v1/auth/login', {
  method: 'POST',
  body: JSON.stringify({ email, password }),
})
assert(relogin.r.ok, `login failed: ${JSON.stringify(relogin.body)}`)
const loginToken = relogin.body.accessToken || relogin.body.token
const equipAfterLogin = await json('/api/v1/equipment', {
  headers: { Authorization: `Bearer ${loginToken}` },
})
assert(equipAfterLogin.r.status === 200, `equipment GET after login failed: ${equipAfterLogin.r.status}`)
assert(
  JSON.stringify(equipAfterLogin.body.item?.garments) === JSON.stringify(equipBody.garments) &&
    JSON.stringify(equipAfterLogin.body.item?.equipment) === JSON.stringify(equipBody.equipment),
  'equipment after login did not match',
)

console.log(
  JSON.stringify(
    {
      ok: true,
      base,
      email,
      checks: [
        'health',
        'openapi',
        'password-policy',
        'register-verify',
        'medical-block-403',
        'duplicate-workout-409',
        'equipment-validation',
      ],
    },
    null,
    2,
  ),
)
