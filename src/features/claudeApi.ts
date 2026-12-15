import Anthropic from '@anthropic-ai/sdk'
import type { ChatTurn, SampleFn, SampleLimits, SampleOptions, SampleTool } from '../app/platform'

// Claude for the standalone web app: the person's own Anthropic API key, kept on this device,
// talking to the API straight from the browser. Same shape as Claude's built-in sampling, so the
// receipt reader, the bank-text reader and the assistant run unchanged on top of it.
// Loaded only in the web build, and only once a key is saved.

type MessageParam = Anthropic.Beta.BetaMessageParam
type ContentBlockParam = Anthropic.Beta.BetaContentBlockParam
type ImageBlockParam = Anthropic.Beta.BetaImageBlockParam
type ToolResultBlockParam = Anthropic.Beta.BetaToolResultBlockParam
type Message = Anthropic.Beta.BetaMessage
type Tool = Anthropic.Beta.BetaTool

const MODEL = 'claude-opus-5-5'
const EFFORT = { quick: 'low', default: 'medium', complex: 'high' } as const
/** A question that needs more lookups than this is cut short rather than left running. */
const MAX_TOOL_ROUNDS = 8
const MEDIA_TYPES = ['image/jpeg', 'image/png', 'image/gif', 'image/webp'] as const
type MediaType = (typeof MEDIA_TYPES)[number]
/** The API takes up to 10 MB per image, base64 included. */
const MAX_IMAGE_BYTES = 7_000_000

const fail = (code: string) => Object.assign(new Error(code), { code })
const hasCode = (e: unknown): e is { code: string } => !!e && typeof e === 'object' && typeof (e as { code?: unknown }).code === 'string'

function newClient(apiKey: string): Anthropic {
  // The key never leaves this device except to Anthropic. The page loads no third-party scripts (see the CSP).
  return new Anthropic({ apiKey, dangerouslyAllowBrowser: true, maxRetries: 2, timeout: 120_000 })
}

/** One code per failure, in the shape the rest of the app reads (`code`). */
function mapError(e: unknown, signal?: AbortSignal): Error {
  if (signal?.aborted || e instanceof Anthropic.APIUserAbortError) return fail('cancelled')
  if (e instanceof Anthropic.AuthenticationError) return fail('bad_key')
  if (e instanceof Anthropic.PaymentRequiredError) return fail('no_credit')
  if (e instanceof Anthropic.PermissionDeniedError || e instanceof Anthropic.NotFoundError) return fail('no_access')
  if (e instanceof Anthropic.EnforcedSpendLimitReachedError) return fail('spend_limit')
  if (e instanceof Anthropic.RateLimitError) return fail('rate_limited')
  if (e instanceof Anthropic.ContentTooLargeError) return fail('prompt_too_large')
  if (e instanceof Anthropic.InternalServerError) return fail('overloaded')
  if (e instanceof Anthropic.APIConnectionError) return fail('offline')
  if (e instanceof Anthropic.BadRequestError) return fail('bad_request')
  if (e instanceof Anthropic.APIError) {
    // An error event inside a stream arrives as a plain APIError: branch on its type.
    const type = (e as { type?: string | null }).type
    if (type === 'overloaded_error' || type === 'api_error' || type === 'timeout_error') return fail('overloaded')
    if (type === 'rate_limit_error') return fail('rate_limited')
    return fail('unknown')
  }
  if (hasCode(e)) return fail(e.code)
  return fail('unknown')
}

// --- images ----------------------------------------------------------------------------------

async function toJpeg(b: Blob, maxSide: number): Promise<Blob> {
  let bmp: ImageBitmap
  try {
    bmp = await createImageBitmap(b)
  } catch {
    throw fail('image_rejected')
  }
  const scale = Math.min(1, maxSide / Math.max(bmp.width, bmp.height))
  const c = document.createElement('canvas')
  c.width = Math.max(1, Math.round(bmp.width * scale))
  c.height = Math.max(1, Math.round(bmp.height * scale))
  const g = c.getContext('2d')
  if (!g) throw fail('image_rejected')
  g.drawImage(bmp, 0, 0, c.width, c.height)
  bmp.close()
  const out = await new Promise<Blob | null>((res) => c.toBlob(res, 'image/jpeg', 0.86))
  if (!out) throw fail('image_rejected')
  return out
}

function toBase64(b: Blob): Promise<string> {
  return new Promise((resolve, reject) => {
    const r = new FileReader()
    r.onload = () => resolve(String(r.result).replace(/^data:[^,]*,/, ''))
    r.onerror = () => reject(fail('image_rejected'))
    r.readAsDataURL(b)
  })
}

async function imageBlock(src: Blob): Promise<ImageBlockParam> {
  let b = src
  // HEIC and other formats the API does not read become JPEG; oversized photos are scaled down.
  if (!(MEDIA_TYPES as readonly string[]).includes(b.type)) b = await toJpeg(b, 2400)
  if (b.size > MAX_IMAGE_BYTES) b = await toJpeg(b, 2000)
  return { type: 'image', source: { type: 'base64', media_type: b.type as MediaType, data: await toBase64(b) } }
}

async function toMessages(input: string | ChatTurn[], images?: Blob | Blob[]): Promise<MessageParam[]> {
  const turns: ChatTurn[] = typeof input === 'string' ? [{ role: 'user', content: input }] : input
  const list = images ? (Array.isArray(images) ? images : [images]) : []
  const blocks = await Promise.all(list.map(imageBlock))
  let lastUser = -1
  turns.forEach((t, i) => {
    if (t.role === 'user') lastUser = i
  })
  return turns.map((t, i): MessageParam => {
    if (i !== lastUser || !blocks.length) return { role: t.role, content: t.content }
    const content: ContentBlockParam[] = [...blocks, { type: 'text', text: t.content }]
    return { role: 'user', content }
  })
}

// --- tools -------------------------------------------------------------------------------------

function toolDef(t: SampleTool): Tool {
  return {
    name: t.name,
    description: t.description,
    input_schema: (t.inputSchema ?? { type: 'object', properties: {} }) as Tool['input_schema'],
    // Inputs stream as they are written; each one is checked below before the tool runs.
    eager_input_streaming: true,
  }
}

const isPlain = (v: unknown): v is Record<string, unknown> => !!v && typeof v === 'object' && !Array.isArray(v)

/** The input must be an object holding every required field; the tools coerce the values themselves. */
function validInput(t: SampleTool, input: unknown): input is Record<string, unknown> {
  if (!isPlain(input)) return false
  return (t.inputSchema?.required ?? []).every((k) => input[k] !== undefined && input[k] !== null)
}

async function runTools(message: Message, tools: SampleTool[], signal: AbortSignal | undefined): Promise<ToolResultBlockParam[]> {
  const calls = message.content.filter((b): b is Anthropic.Beta.BetaToolUseBlock => b.type === 'tool_use')
  return Promise.all(
    calls.map(async (call): Promise<ToolResultBlockParam> => {
      const tool = tools.find((t) => t.name === call.name)
      if (!tool) return { type: 'tool_result', tool_use_id: call.id, is_error: true, content: `No existe la herramienta ${call.name}.` }
      if (!validInput(tool, call.input)) return { type: 'tool_result', tool_use_id: call.id, is_error: true, content: JSON.stringify({ INVALID_JSON: JSON.stringify(call.input) }) }
      try {
        const out = await tool.execute(call.input, { signal: signal ?? new AbortController().signal })
        return { type: 'tool_result', tool_use_id: call.id, content: typeof out === 'string' ? out : JSON.stringify(out ?? null) }
      } catch (e) {
        return { type: 'tool_result', tool_use_id: call.id, is_error: true, content: e instanceof Error ? e.message : 'La herramienta falló.' }
      }
    }),
  )
}

// --- sampling ----------------------------------------------------------------------------------

interface RunOptions extends SampleOptions {
  maxTokens: number
}

async function run(client: Anthropic, input: string | ChatTurn[], opts: RunOptions): Promise<{ text: string; truncated: boolean }> {
  const { signal, tools = [], onText } = opts
  const messages = await toMessages(input, opts.images)
  const effort = EFFORT[opts.modelTier ?? 'default']
  let full = ''
  let jsonRetries = 0
  for (let round = 0; ; round++) {
    let gap = !!full
    const stream = client.beta.messages.stream(
      {
        model: MODEL,
        max_tokens: opts.maxTokens,
        messages,
        output_config: { effort, ...(opts.schema ? { format: { type: 'json_schema', schema: opts.schema } } : {}) },
        // When the model declines on safety grounds, the API retries on another model in the same call.
        betas: ['server-side-fallback-2026-07-01'],
        fallbacks: 'default',
        ...(tools.length ? { tools: tools.map(toolDef), cache_control: { type: 'ephemeral' } as const } : {}),
      },
      { signal },
    )
    stream.on('text', (delta) => {
      if (gap) {
        full += '\n\n'
        gap = false
      }
      full += delta
      onText?.({ text: full, delta })
    })
    let message: Message
    try {
      message = await stream.finalMessage()
      jsonRetries = 0
    } catch (e) {
      // A tool input that could not be parsed at all, or a dropped connection: send the same turn again, twice at most.
      if (signal?.aborted || e instanceof Anthropic.APIError || jsonRetries++ >= 2) throw mapError(e, signal)
      continue
    }
    if (message.stop_reason === 'refusal') {
      if (full.trim()) return { text: full.trim(), truncated: true }
      throw fail('refused')
    }
    const calls = message.content.some((b) => b.type === 'tool_use')
    if (!calls || !tools.length) return { text: full.trim(), truncated: message.stop_reason === 'max_tokens' }
    // A tool input cut off by the token limit can look complete: never run it.
    if (message.stop_reason === 'max_tokens') return { text: full.trim(), truncated: true }
    if (round >= MAX_TOOL_ROUNDS) return { text: full.trim(), truncated: true }
    messages.push({ role: 'assistant', content: message.content })
    messages.push({ role: 'user', content: await runTools(message, tools, signal) })
  }
}

function parseJson<T>(text: string): T {
  const t = text.trim()
  try {
    return JSON.parse(t) as T
  } catch {
    const a = t.indexOf('{')
    const b = t.lastIndexOf('}')
    if (a >= 0 && b > a) {
      try {
        return JSON.parse(t.slice(a, b + 1)) as T
      } catch {
        /* fall through */
      }
    }
    throw fail('invalid_json')
  }
}

const LIMITS: SampleLimits = {
  maxPromptBytes: 400_000,
  images: { maxCount: 5, maxInputBytes: 20_000_000, mediaTypes: [...MEDIA_TYPES, 'image/heic', 'image/heif'] },
  tools: { maxCount: 20 },
}

/** Claude through the person's own key, with the same calls as Claude's built-in sampling. */
export function makeSample(apiKey: string): SampleFn {
  const client = newClient(apiKey)
  const sample = (async (input: string | ChatTurn[], opts: SampleOptions = {}) => {
    try {
      return await run(client, input, { ...opts, maxTokens: 64_000 })
    } catch (e) {
      throw mapError(e, opts.signal)
    }
  }) as SampleFn
  sample.json = async <T,>(input: string | ChatTurn[], opts: SampleOptions = {}): Promise<T> => {
    let r: { text: string; truncated: boolean }
    try {
      r = await run(client, input, { ...opts, tools: undefined, onText: undefined, maxTokens: 16_000 })
    } catch (e) {
      throw mapError(e, opts.signal)
    }
    if (!r.text) throw fail('empty_completion')
    return parseJson<T>(r.text)
  }
  sample.limits = async () => LIMITS
  return sample
}

/** Checks a key without spending anything: reads the model's card. */
export async function checkKey(apiKey: string): Promise<'ok' | 'bad_key' | 'no_access' | 'offline' | 'unknown'> {
  try {
    await newClient(apiKey).models.retrieve(MODEL)
    return 'ok'
  } catch (e) {
    const code = mapError(e) as Error & { code: string }
    return code.code === 'bad_key' || code.code === 'no_access' || code.code === 'offline' ? code.code : 'unknown'
  }
}
