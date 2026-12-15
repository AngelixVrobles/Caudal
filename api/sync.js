// Caudal's device sync: a Vercel Function that keeps encrypted copies of each person's data.
//
// Every device encrypts its data before it leaves (AES-256-GCM, with a key derived from the sync
// code), so this server only ever holds ciphertext under opaque names. It cannot read the data,
// and the code itself never reaches it: devices send a token derived from the code, and the
// vault's name is a hash of that token.
//
// Storage: Upstash Redis over its REST API (connect it in Vercel: Storage → Upstash for Redis).
//   cv:<vault>:i          hash  <doc> → version, plus "#b" → bytes stored
//   cv:<vault>:d:<doc>    string, the encrypted document
//   cv:<vault>:x          set once the vault is deleted, so no device writes it again
//   cv:vaults             set of vault names (caps how many this deployment holds)
//
// POST /api/sync, Authorization: Bearer <64 hex token>, JSON body:
//   {op:"pull", have:{doc:version}}         → {ok, vs:{doc:version}, docs:{doc:{v,d}}, more}
//   {op:"push", docs:{doc:{base, d}}}       → {ok, results:{doc:{v} | {v, d, conflict:true} | {error}}}
//   {op:"destroy"}                          → {ok}
// GET /api/sync                             → {ok, configured, partial?}: whether the database is connected

const MAX_BODY = 4_000_000
const MAX_DOC = 900_000
const MAX_PUSH_BYTES = 950_000
const MAX_PULL_BYTES = 3_000_000
const LIMITS = {
  vaults: Number(process.env.CAUDAL_MAX_VAULTS) || 10,
  bytes: Number(process.env.CAUDAL_MAX_VAULT_BYTES) || 20_000_000,
  docs: 400,
}
const DOC_ID = /^[0-9a-f]{32}$/
const DATA = /^[A-Za-z0-9_-]+$/
const TOKEN = /^Bearer ([0-9a-f]{64})$/

function redisConfig() {
  const env = process.env
  for (const [u, t] of [
    ['KV_REST_API_URL', 'KV_REST_API_TOKEN'],
    ['UPSTASH_REDIS_REST_URL', 'UPSTASH_REDIS_REST_TOKEN'],
  ])
    if (env[u] && env[t]) return { url: env[u], token: env[t] }
  // A custom prefix chosen when the database was connected (STORAGE_KV_REST_API_URL, …).
  for (const k of Object.keys(env)) {
    const m = /^(.+_)(KV_REST_API|UPSTASH_REDIS_REST)_URL$/.exec(k)
    const t = m && env[`${m[1]}${m[2]}_TOKEN`]
    if (m && t && env[k]) return { url: env[k], token: t }
  }
  return null
}

class Failure extends Error {
  constructor(status, code) {
    super(code)
    this.status = status
    this.code = code
  }
}

async function redis(cfg, commands) {
  const res = await fetch(`${cfg.url.replace(/\/$/, '')}/pipeline`, {
    method: 'POST',
    headers: { Authorization: `Bearer ${cfg.token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify(commands.map((c) => c.map(String))),
  })
  if (!res.ok) throw new Failure(503, res.status === 401 ? 'db_auth' : 'db_unavailable')
  const out = await res.json()
  if (!Array.isArray(out)) throw new Failure(503, 'db_unavailable')
  return out.map((r) => {
    if (r && r.error) throw new Failure(503, 'db_error')
    return r ? r.result : null
  })
}

const json = (status, body) =>
  new Response(JSON.stringify(body), {
    status,
    headers: { 'Content-Type': 'application/json', 'Cache-Control': 'no-store', 'X-Content-Type-Options': 'nosniff' },
  })

async function vaultOf(token) {
  const hash = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(`caudal-vault|${token}`))
  return [...new Uint8Array(hash)]
    .slice(0, 16)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('')
}

const keys = (vault) => ({
  index: `cv:${vault}:i`,
  gone: `cv:${vault}:x`,
  doc: (id) => `cv:${vault}:d:${id}`,
})

const isPlain = (v) => !!v && typeof v === 'object' && !Array.isArray(v)

// --- pull ---------------------------------------------------------------------------------------

async function pull(cfg, vault, body) {
  const have = isPlain(body.have) ? body.have : {}
  const k = keys(vault)
  const [flat, gone] = await redis(cfg, [
    ['HGETALL', k.index],
    ['EXISTS', k.gone],
  ])
  if (gone) throw new Failure(410, 'gone')
  const vs = {}
  for (let i = 0; i + 1 < (flat?.length ?? 0); i += 2) if (DOC_ID.test(flat[i])) vs[flat[i]] = Number(flat[i + 1]) || 0
  const changed = Object.keys(vs).filter((id) => vs[id] > 0 && vs[id] !== Number(have[id]))
  const docs = {}
  let size = 0
  let more = false
  for (let i = 0; i < changed.length && !more; i += 25) {
    const batch = changed.slice(i, i + 25)
    const [values] = await redis(cfg, [['MGET', ...batch.map(k.doc)]])
    batch.forEach((id, j) => {
      const d = values?.[j]
      if (typeof d !== 'string' || more) return
      if (size && size + d.length > MAX_PULL_BYTES) {
        more = true
        return
      }
      size += d.length
      docs[id] = { v: vs[id], d }
    })
  }
  return json(200, { ok: true, vs, docs, more })
}

// --- push ---------------------------------------------------------------------------------------

// One atomic step for all the documents of a push: each is written only if the device saw the
// latest version (base), otherwise the current copy goes back so the device can merge and retry.
const PUSH = `
if redis.call('EXISTS', KEYS[2]) == 1 then return {'gone'} end
if redis.call('SISMEMBER', KEYS[3], ARGV[1]) == 0 then
  if redis.call('SCARD', KEYS[3]) >= tonumber(ARGV[2]) then return {'full'} end
  redis.call('SADD', KEYS[3], ARGV[1])
end
local bytes = tonumber(redis.call('HGET', KEYS[1], '#b') or '0')
local count = redis.call('HLEN', KEYS[1])
local out = {'ok'}
local n = (#ARGV - 4) / 3
for i = 1, n do
  local sid = ARGV[4 + (i - 1) * 3 + 1]
  local base = tonumber(ARGV[4 + (i - 1) * 3 + 2])
  local data = ARGV[4 + (i - 1) * 3 + 3]
  local key = KEYS[3 + i]
  local cur = tonumber(redis.call('HGET', KEYS[1], sid) or '0')
  if cur ~= base then
    table.insert(out, sid)
    table.insert(out, cur)
    table.insert(out, redis.call('GET', key) or '')
  else
    local nb = bytes - redis.call('STRLEN', key) + string.len(data)
    if nb > tonumber(ARGV[3]) or (cur == 0 and count >= tonumber(ARGV[4])) then
      table.insert(out, sid)
      table.insert(out, -1)
      table.insert(out, '')
    else
      redis.call('SET', key, data)
      redis.call('HSET', KEYS[1], sid, cur + 1)
      bytes = nb
      if cur == 0 then count = count + 1 end
      table.insert(out, sid)
      table.insert(out, cur + 1)
      table.insert(out, '')
    end
  end
end
redis.call('HSET', KEYS[1], '#b', bytes)
return out
`

async function push(cfg, vault, body) {
  if (!isPlain(body.docs)) throw new Failure(400, 'bad_request')
  const entries = Object.entries(body.docs)
  if (!entries.length) return json(200, { ok: true, results: {} })
  if (entries.length > 100) throw new Failure(413, 'too_large')
  let total = 0
  for (const [id, doc] of entries) {
    if (!DOC_ID.test(id) || !isPlain(doc)) throw new Failure(400, 'bad_request')
    if (!Number.isSafeInteger(doc.base) || doc.base < 0) throw new Failure(400, 'bad_request')
    if (typeof doc.d !== 'string' || !DATA.test(doc.d)) throw new Failure(400, 'bad_request')
    if (doc.d.length > MAX_DOC) throw new Failure(413, 'too_large')
    total += doc.d.length
  }
  if (total > MAX_PUSH_BYTES) throw new Failure(413, 'too_large')
  const k = keys(vault)
  const docKeys = entries.map(([id]) => k.doc(id))
  const args = [vault, LIMITS.vaults, LIMITS.bytes, LIMITS.docs, ...entries.flatMap(([id, doc]) => [id, doc.base, doc.d])]
  const [out] = await redis(cfg, [['EVAL', PUSH, 3 + docKeys.length, k.index, k.gone, 'cv:vaults', ...docKeys, ...args]])
  if (!Array.isArray(out)) throw new Failure(503, 'db_error')
  if (out[0] === 'gone') throw new Failure(410, 'gone')
  if (out[0] === 'full') throw new Failure(507, 'full')
  const results = {}
  for (let i = 1; i + 2 < out.length; i += 3) {
    const [id, v, d] = [out[i], Number(out[i + 1]), out[i + 2]]
    const sent = body.docs[id]
    if (!sent) continue
    if (v < 0) results[id] = { error: 'full' }
    else if (v === sent.base + 1 && !d) results[id] = { v }
    else results[id] = { v, d: typeof d === 'string' ? d : '', conflict: true }
  }
  return json(200, { ok: true, results })
}

// --- destroy ------------------------------------------------------------------------------------

async function destroy(cfg, vault) {
  const k = keys(vault)
  const [ids] = await redis(cfg, [['HKEYS', k.index]])
  const docs = (Array.isArray(ids) ? ids : []).filter((id) => DOC_ID.test(id)).map(k.doc)
  await redis(cfg, [['SET', k.gone, '1'], ...(docs.length ? [['DEL', k.index, ...docs]] : [['DEL', k.index]]), ['SREM', 'cv:vaults', vault]])
  return json(200, { ok: true })
}

// --- handlers -----------------------------------------------------------------------------------

export async function GET() {
  const configured = !!redisConfig()
  // Names only, never values: a database connected in a form this function cannot use (no REST address or token).
  const partial = !configured && Object.keys(process.env).some((k) => /(KV_URL|REDIS_URL|KV_REST_API_URL|KV_REST_API_TOKEN|UPSTASH_REDIS_REST_URL|UPSTASH_REDIS_REST_TOKEN)$/.test(k))
  return json(200, { ok: true, configured, ...(partial ? { partial: true } : {}) })
}

export async function POST(request) {
  try {
    const cfg = redisConfig()
    if (!cfg) throw new Failure(503, 'not_configured')
    const auth = TOKEN.exec(request.headers.get('authorization') ?? '')
    if (!auth) throw new Failure(401, 'unauthorized')
    if (Number(request.headers.get('content-length') ?? 0) > MAX_BODY) throw new Failure(413, 'too_large')
    const text = await request.text()
    if (text.length > MAX_BODY) throw new Failure(413, 'too_large')
    let body
    try {
      body = JSON.parse(text)
    } catch {
      throw new Failure(400, 'bad_request')
    }
    if (!isPlain(body)) throw new Failure(400, 'bad_request')
    const vault = await vaultOf(auth[1])
    if (body.op === 'pull') return await pull(cfg, vault, body)
    if (body.op === 'push') return await push(cfg, vault, body)
    if (body.op === 'destroy') return await destroy(cfg, vault)
    throw new Failure(400, 'bad_request')
  } catch (e) {
    if (e instanceof Failure) return json(e.status, { ok: false, error: e.code })
    return json(503, { ok: false, error: 'db_unavailable' })
  }
}
