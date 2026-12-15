/**
 * 用会话自己的模型生成标题：把历史压到预算内 → 追加一条「只回标题」的指令 → 流式收文本 → 规整。
 *
 * 单独成文件的原因：这层只依赖 llm / sessionTitle 两个服务，和归档、删盘没有任何关系，
 * 拆出来才能不起 ctx 就能测（见 parts/smoke.mjs 里 fitBudget / normalizeTitle 的用例）。
 */
import { httpError } from './http.js'
import { optionalService } from './services.js'

const TITLE_INSTRUCTION = `Create a concise title for this session based on the conversation above.

Requirements:
- Match the primary language used by the user.
- Describe the user's concrete goal or the outcome, not the act of chatting.
- Use 4-12 words for space-separated languages, or 8-24 characters for CJK text when practical.
- Do not call any tools.
- Return only the title as plain text, with no quotes, label, markdown, or explanation.`

const MAX_CONTEXT_BYTES = 64 * 1024

function blocksText(content) {
  if (!Array.isArray(content)) return ''
  return content
    .filter((b) => b && b.type === 'text' && typeof b.text === 'string')
    .map((b) => b.text)
    .join('\n')
    .trim()
}

export function collectConversation(events) {
  const out = []
  let n = 0
  for (const ev of events || []) {
    let role
    let text = ''
    if (ev && ev.type === 'user/message' && ev.data && ev.data.source && ev.data.source.kind === 'user') {
      role = 'user'
      text = blocksText(ev.data.content)
    } else if (ev && ev.type === 'assistant/message' && ev.data && ev.data.message) {
      role = 'assistant'
      text = blocksText(ev.data.message.content)
    }
    if (!role || !text) continue
    out.push({
      id: 'sm-title-' + (++n),
      role,
      content: [{ type: 'text', text }],
      source: role === 'user' ? { kind: 'user' } : { kind: 'model', provider: 'history', model: 'history' },
    })
  }
  return out
}

export function fitBudget(messages) {
  const size = (m) => Buffer.byteLength(JSON.stringify(m.content), 'utf8')
  const firstUser = messages.findIndex((m) => m.role === 'user')
  const head = firstUser >= 0 ? [messages[firstUser]] : []
  let budget = MAX_CONTEXT_BYTES - head.reduce((s, m) => s + size(m), 0)
  const tail = []
  for (let i = messages.length - 1; i >= 0; i--) {
    if (i === firstUser) continue
    const s = size(messages[i])
    if (s > budget) break
    tail.unshift(messages[i])
    budget -= s
  }
  return [...head, ...tail]
}

export function normalizeTitle(text) {
  const line = String(text).split('\n').map((s) => s.trim()).find((s) => s.length > 0) || ''
  return line.replace(/^[\s"'“”「」『』`*#]+|[\s"'“”「」『』`*#.!。！?？:：;；]+$/g, '').slice(0, 80)
}

export async function generateTitle(ctx, session, body) {
  const llm = optionalService(ctx, 'llm')
  if (!llm || typeof llm.stream !== 'function') throw httpError(503, '宿主未加载 LLM 服务')
  const conversation = fitBudget(collectConversation(typeof session.snapshotEvents === 'function' ? session.snapshotEvents() : []))
  if (!conversation.some((m) => m.role === 'user')) throw httpError(422, '没有可用于命名的消息')
  const header = typeof session.requestHeader === 'function' ? session.requestHeader() : undefined
  const route = (typeof body.provider === 'string' && body.provider && typeof body.model === 'string' && body.model)
    ? { provider: body.provider, model: body.model }
    : header && header.config
      ? { provider: header.config.provider, model: header.config.model }
      : undefined
  if (!route || !route.provider || !route.model) throw httpError(409, '会话还没有可用的模型路由')
  const ask = {
    id: 'sm-title-ask',
    role: 'user',
    content: [{ type: 'text', text: TITLE_INSTRUCTION }],
    source: { kind: 'plugin', plugin: 'dsh-session-manager' },
  }
  let text = ''
  let failure
  try {
    for await (const chunk of llm.stream({
      provider: route.provider,
      model: route.model,
      messages: [...conversation, ask],
      maxTokens: 2048,
      sessionId: session.id,
      purpose: 'session-title',
      signal: AbortSignal.timeout(60000),
    })) {
      if (chunk && chunk.type === 'text-delta') text += chunk.text
      else if (chunk && chunk.type === 'finish' && chunk.reason && chunk.reason.kind !== 'stop') failure = chunk.reason
    }
  } catch (e) {
    if (e && e.status) throw e
    throw httpError(502, '标题生成失败: ' + ((e && e.message) || e))
  }
  if (failure) {
    const detail = failure.kind === 'length'
      ? 'length（模型思考占满输出上限，未产出标题）'
      : failure.failure && failure.failure.message ? failure.failure.message : failure.kind
    throw httpError(502, '标题生成中断: ' + String(detail))
  }
  const title = normalizeTitle(text)
  if (!title) throw httpError(502, '模型没有产出标题文本')
  return title
}
