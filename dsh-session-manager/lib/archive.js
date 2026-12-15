/** 放回优先走 workspaceRegistry；删除需同步归档状态、api-session/removed 与宿主落盘格式。 */
import { existsSync, rmSync } from 'node:fs'
import { homedir } from 'node:os'
import { join, resolve } from 'node:path'
import { httpError } from './http.js'
import { optionalService } from './services.js'
import { generateTitle } from './title.js'

/* 会话落盘目录（对齐 @deepseek-ai/dsh-session-persistence-jsonl/format） */
function encodeSegment(raw) {
  if (raw.length === 0) throw new Error('cannot encode an empty path segment')
  if (raw === '.') return '~002E'
  if (raw === '..') return '~002E~002E'
  let out = ''
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i)
    const ch = String.fromCharCode(code)
    out += ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch) ? ch : '~' + code.toString(16).toUpperCase().padStart(4, '0')
  }
  return out
}

function projectKey(cwd) {
  if (cwd.length === 0) throw new Error('cannot encode an empty project path')
  let readable = ''
  let separatorRun = false
  for (let i = 0; i < cwd.length; i++) {
    const code = cwd.charCodeAt(i)
    const ch = String.fromCharCode(code)
    if (ch === '/' || ch === '\\' || ch === ':') {
      if (!separatorRun) readable += '-'
      separatorRun = true
    } else if (ch !== '~' && /^[A-Za-z0-9._-]$/.test(ch)) {
      readable += ch
      separatorRun = false
    } else {
      readable += '~' + code.toString(16).toUpperCase().padStart(4, '0')
      separatorRun = false
    }
  }
  const slug = readable.replace(/^-+/, '') || 'root'
  return '--' + slug.slice(0, 251) + '--'
}

/* 对齐 util/home-paths 的 resolveDshHome：$DSH_HOME（非空）优先，否则 ~/.dsh。 */
function resolveDshHome() {
  const env = process.env.DSH_HOME
  const expandHome = (p) => (p === '~' ? homedir() : (p.startsWith('~/') ? homedir() + p.slice(1) : p))
  const selected = env !== undefined && env.trim().length > 0 ? env : join(homedir(), '.dsh')
  return resolve(expandHome(selected))
}

/* 会话所在文件夹的绝对路径；cwd 缺失时归入 _no-cwd 桶（与 projectDir 一致）。 */
function sessionDirPath(cwd, id) {
  const root = join(resolveDshHome(), 'sessions')
  const proj = cwd == null || cwd === '' ? join(root, '_no-cwd') : join(root, projectKey(cwd))
  return join(proj, encodeSegment(String(id)))
}

/* workspace registry 私有面统一取用（可选注入走 ctx.get，绝不能写进 inject——见 geek-sidebar 教训）。 */
function workspaceRegistryOf(ctx) {
  try {
    return ctx && typeof ctx.get === 'function' ? ctx.get('workspaceRegistry') : null
  } catch {
    /* 和 optionalService 一致：拿不到就当没有，由调用方回 503，而不是 500。 */
    return null
  }
}

/* 抽公共：校验 registry 私有面可用，否则 503。两路由原先各拷一份四连 && 检查，收敛于此。 */
function workspaceOrThrow(ctx) {
  const ws = workspaceRegistryOf(ctx)
  if (!ws || typeof ws.requireState !== 'function' || typeof ws.setState !== 'function' || typeof ws.enqueueOperation !== 'function') {
    throw httpError(503, 'workspace registry unavailable')
  }
  return ws
}

/** 优先通过 registry 放回；无此 API 的宿主才直接写归档状态。 */
async function removeFromArchive(ws, id) {
  const before = ws.requireState()
  const current = (Array.isArray(before.archivedSessionIds) ? before.archivedSessionIds : []).map(String)
  if (!current.includes(id)) return { ids: current, removed: false }
  if (typeof ws.unarchiveSession === 'function') {
    await ws.unarchiveSession(id)
  } else {
    /* 老宿主兜底（0.1.x）：没有 unarchiveSession 时只能自己重写状态。 */
    await ws.enqueueOperation(async () => {
      const st = ws.requireState()
      const filtered = (st.archivedSessionIds || []).filter((x) => String(x) !== id)
      if (filtered.length !== (st.archivedSessionIds || []).length) {
        await ws.setState({ ...st, archivedSessionIds: filtered })
      }
    })
  }
  const after = ws.requireState()
  return { ids: (Array.isArray(after.archivedSessionIds) ? after.archivedSessionIds : []).map(String), removed: true }
}

export function archiveApi(ctx) {
  return {
    /* 放回对话（解除归档） */
    'POST /wb/unarchiveSession': async ({ body }) => {
      const id = String((body && body.id) || '')
      if (!id) throw httpError(400, 'session id required')
      const ws = workspaceOrThrow(ctx)
      let result
      try {
        result = await removeFromArchive(ws, id)
      } catch (e) {
        throw httpError(500, 'unarchive failed: ' + (e && e.message ? e.message : String(e)))
      }
      return { ok: true, ids: result.ids }
    },

    /* 永久删除 */
    'POST /wb/deleteSession': async ({ body }) => {
      const id = String((body && body.id) || '')
      if (!id) throw httpError(400, 'session id required')
      const cwd = body && body.cwd ? String(body.cwd) : null
      const ws = workspaceOrThrow(ctx)
      /** 删除前由宿主归档并检查成功；客户端归档 RPC 失败时可能只返回 RemoteResult。 */
      const isArchived = () => {
        const st = ws.requireState()
        return Array.isArray(st.archivedSessionIds) && st.archivedSessionIds.map(String).includes(id)
      }
      if (!isArchived()) {
        if (typeof ws.archiveSession !== 'function') throw httpError(503, '宿主不支持归档，拒绝删除')
        try {
          await ws.archiveSession(id, { stopActivity: true })
        } catch (e) {
          throw httpError(409, '归档失败，未删除：' + ((e && e.message) || e))
        }
        if (!isArchived()) throw httpError(409, '会话没有进入归档集，未删除')
      }
      let result
      try {
        result = await removeFromArchive(ws, id)
      } catch (e) {
        throw httpError(500, 'delete failed: ' + (e && e.message ? e.message : String(e)))
      }
      if (!result.removed) throw httpError(409, '会话不在归档集里，未删除')
      /* 通知 client 会话已移除（api-session/removed Remote 事件；emit 沿 ctx 冒泡到根、由网关转发）。
       * 不解除归档的话，删除后会话会因 byId 残留而在对话列表里复活，故必须同发。 */
      try { ctx.emit('api-session/removed', id) } catch (e) { console.warn('[dsh-session-manager] api-session/removed emit failed:', String(e)) }
      /** 删除目录并如实报告是否存在；活动会话可能在下次 checkpoint 重建目录。 */
      const dir = (() => {
        try { return sessionDirPath(cwd, id) } catch (e) {
          console.warn('[dsh-session-manager] 拼不出落盘目录，跳过删盘', id, String(e))
          return null
        }
      })()
      let removedFiles = false
      if (dir !== null) {
        try {
          if (existsSync(dir)) {
            rmSync(dir, { recursive: true, force: true })
            removedFiles = true
          }
        } catch (e) {
          console.warn('[dsh-session-manager] 删除落盘目录失败', id, String(e))
        }
      }
      if (!removedFiles) {
        console.warn('[dsh-session-manager] 已移除会话但没找到落盘目录', id, cwd == null ? '(调用方没给 cwd)' : cwd)
      }
      return { ok: true, ids: result.ids, removedFiles }
    },

    /* 用当前模型重命名在线会话 */
    'POST /wb/renameSession': async ({ body }) => {
      const id = String((body && body.sessionId) || '')
      if (!id) throw httpError(400, 'sessionId is required')
      const sessions = optionalService(ctx, 'sessions')
      const sessionTitle = optionalService(ctx, 'sessionTitle')
      if (!sessions || typeof sessions.get !== 'function' || !sessionTitle || typeof sessionTitle.rename !== 'function') {
        throw httpError(503, '会话标题服务不可用')
      }
      const session = sessions.get(id)
      if (!session) throw httpError(409, '会话不在线（未打开或已关闭）')
      const title = await generateTitle(ctx, session, body || {})
      /* rename() 失败是抛异常（SessionTitleInvalidError 等），不返回 RemoteResult；
       * 返回的是已接受的标题快照。所以这里只判快照里有没有标题。 */
      let accepted
      try {
        accepted = sessionTitle.rename(session, title)
      } catch (e) {
        throw httpError(502, '写入标题失败: ' + ((e && e.message) || e))
      }
      if (!accepted || typeof accepted.title !== 'string' || accepted.title === '') {
        throw httpError(502, '写入标题被拒绝（宿主没有回传标题）')
      }
      return { title: accepted.title }
    },
  }
}