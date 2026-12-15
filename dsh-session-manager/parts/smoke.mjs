#!/usr/bin/env node
// dsh-session-manager host 冒烟：archiveApi 路由的校验/私有面行为。
import { existsSync } from 'node:fs'
import { mkdir, mkdtemp, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { archiveApi } from '../lib/archive.js'
import { collectConversation, fitBudget, normalizeTitle } from '../lib/title.js'

let passed = 0, failed = 0
function ok(label, cond) {
  if (cond) { passed++ } else { failed++; console.error('  ✗', label) }
}
async function thrownStatus(fn) {
  try { await fn(); return 0 } catch (e) { return Number(e && e.status) || 500 }
}

const noReg = archiveApi({ get: () => undefined, emit: () => {} })

/* 0.2.2+ 形状：registry 自带 unarchiveSession（插件应优先走它）。 */
const ws = {
  state: { workspaceIds: [], archivedSessionIds: ['session-a', 'session-b'] },
  unarchiveCalls: 0,
  requireState() { return this.state },
  async setState(s) { this.state = s },
  async enqueueOperation(fn) { return fn() },
  async unarchiveSession(id) {
    this.unarchiveCalls += 1
    this.state = { ...this.state, archivedSessionIds: this.state.archivedSessionIds.filter((x) => String(x) !== id) }
  },
  async archiveSession(id) {
    if (!this.state.archivedSessionIds.includes(id)) {
      this.state = { ...this.state, archivedSessionIds: [...this.state.archivedSessionIds, id] }
    }
  },
}
const routes = archiveApi({ get: (n) => (n === 'workspaceRegistry' ? ws : undefined), emit: () => {} })

/* 0.1.x 形状：没有 unarchiveSession，只能回落到直接重写状态。 */
const legacyWs = {
  state: { workspaceIds: [], archivedSessionIds: ['session-a', 'session-b'] },
  requireState() { return this.state },
  async setState(s) { this.state = s },
  async enqueueOperation(fn) { return fn() },
}
const legacyRoutes = archiveApi({ get: (n) => (n === 'workspaceRegistry' ? legacyWs : undefined), emit: () => {} })

const main = async () => {
  ok('unarchiveSession 拒空 id（400）', (await thrownStatus(() => noReg['POST /wb/unarchiveSession']({ body: {} }))) === 400)
  ok('deleteSession 拒空 id（400）', (await thrownStatus(() => noReg['POST /wb/deleteSession']({ body: {} }))) === 400)
  ok('unarchiveSession 无 registry 503', (await thrownStatus(() => noReg['POST /wb/unarchiveSession']({ body: { id: 'session-a' } }))) === 503)
  ok('deleteSession 无 registry 503', (await thrownStatus(() => noReg['POST /wb/deleteSession']({ body: { id: 'session-a' } }))) === 503)

  const un1 = await routes['POST /wb/unarchiveSession']({ body: { id: 'session-a' } })
  ok('unarchiveSession 移除归档 id', un1.ok === true && JSON.stringify(un1.ids) === JSON.stringify(['session-b']) && JSON.stringify(ws.state.archivedSessionIds) === JSON.stringify(['session-b']))
  ok('unarchiveSession 走 registry.unarchiveSession（不自己改状态）', ws.unarchiveCalls === 1)
  const un2 = await routes['POST /wb/unarchiveSession']({ body: { id: 'session-a' } })
  ok('unarchiveSession 重复移除幂等', un2.ok === true && JSON.stringify(un2.ids) === JSON.stringify(['session-b']))
  ok('已在归档集外不重复调用 unarchiveSession', ws.unarchiveCalls === 1)

  const lg = await legacyRoutes['POST /wb/unarchiveSession']({ body: { id: 'session-a' } })
  ok('老宿主回落：没有 unarchiveSession 也能放回', lg.ok === true && JSON.stringify(legacyWs.state.archivedSessionIds) === JSON.stringify(['session-b']))

  const del1 = await routes['POST /wb/deleteSession']({ body: { id: 'session-b', cwd: '/nonexistent-proj-for-smoke' } })
  ok('deleteSession 解除归档并删除', del1.ok === true && del1.ids.length === 0 && ws.state.archivedSessionIds.length === 0)
  ok('deleteSession 目录不存在时如实回报 removedFiles:false', del1.removedFiles === false)
  /* 未归档的会话：宿主先自己归档再删（客户端那条 archiveSession RPC 失败不抛，靠不住）。 */
  const del2 = await routes['POST /wb/deleteSession']({ body: { id: 'session-z', cwd: '/nonexistent-proj-for-smoke' } })
  ok('deleteSession 对未归档 id 也先归档再删除', del2.ok === true && ws.state.archivedSessionIds.length === 0)

  /* 归档不了就必须拒绝，而不是删一半。 */
  const noArchiveWs = {
    state: { workspaceIds: [], archivedSessionIds: [] },
    requireState() { return this.state },
    async setState(st) { this.state = st },
    async enqueueOperation(fn) { return fn() },
  }
  const noArchive = archiveApi({ get: (n) => (n === 'workspaceRegistry' ? noArchiveWs : undefined), emit: () => {} })
  ok('宿主不支持归档时拒绝删除（503）', (await thrownStatus(() => noArchive['POST /wb/deleteSession']({ body: { id: 's1' } }))) === 503)

  const refuseWs = {
    state: { workspaceIds: [], archivedSessionIds: [] },
    requireState() { return this.state },
    async setState(st) { this.state = st },
    async enqueueOperation(fn) { return fn() },
    async archiveSession() { throw new Error('stop provider exploded') },
  }
  const refuse = archiveApi({ get: (n) => (n === 'workspaceRegistry' ? refuseWs : undefined), emit: () => {} })
  ok('归档抛错时拒绝删除（409）', (await thrownStatus(() => refuse['POST /wb/deleteSession']({ body: { id: 's1' } }))) === 409)

  const noopWs = {
    state: { workspaceIds: [], archivedSessionIds: [] },
    requireState() { return this.state },
    async setState(st) { this.state = st },
    async enqueueOperation(fn) { return fn() },
    async archiveSession() { /* 静默不生效，模拟 RPC 被拒 */ },
  }
  const noop = archiveApi({ get: (n) => (n === 'workspaceRegistry' ? noopWs : undefined), emit: () => {} })
  ok('归档静默不生效时拒绝删除（409）', (await thrownStatus(() => noop['POST /wb/deleteSession']({ body: { id: 's1' } }))) === 409)

  ok('renameSession 拒空 id（400）', (await thrownStatus(() => noReg['POST /wb/renameSession']({ body: {} }))) === 400)
  ok('renameSession 无标题服务 503', (await thrownStatus(() => noReg['POST /wb/renameSession']({ body: { sessionId: 's1' } }))) === 503)

  const session = {
    id: 's1',
    snapshotEvents() {
      return [{ type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '把侧栏工作区钉住' }] } }]
    },
    requestHeader() { return { config: { provider: 'p', model: 'm' } } },
  }
  let written = ''
  const titled = archiveApi({
    get(name) {
      if (name === 'sessions') return { get: (id) => (id === 's1' ? session : null) }
      if (name === 'llm') return {
        async *stream() {
          yield { type: 'text-delta', text: '钉住工作区' }
          yield { type: 'finish', reason: { kind: 'stop' } }
        },
      }
      if (name === 'sessionTitle') return { rename(_s, title) { written = title; return { title } } }
      return undefined
    },
    emit() {},
  })
  const renamed = await titled['POST /wb/renameSession']({ body: { sessionId: 's1' } })
  ok('renameSession 写入模型标题', renamed.title === '钉住工作区' && written === '钉住工作区')
  ok('renameSession 会话不在线 409', (await thrownStatus(() => titled['POST /wb/renameSession']({ body: { sessionId: 'missing' } }))) === 409)
  const empty = { ...session, snapshotEvents() { return [] } }
  const emptyCtx = archiveApi({
    get(name) {
      if (name === 'sessions') return { get: () => empty }
      if (name === 'llm') return { async *stream() { yield { type: 'text-delta', text: '不该出现' } } }
      if (name === 'sessionTitle') return { rename(_s, title) { return { title } } }
      return undefined
    },
    emit() {},
  })
  ok('renameSession 没有用户消息 422', (await thrownStatus(() => emptyCtx['POST /wb/renameSession']({ body: { sessionId: 's1' } }))) === 422)

  /* 落盘目录布局是平台私有格式的手抄副本：用黄金路径钉死，platform 一改就红。 */
  const home = await mkdtemp(join(tmpdir(), 'sm-home-'))
  process.env.DSH_HOME = home
  const dirWs = {
    state: { workspaceIds: [], archivedSessionIds: ['session-golden', 'session-space'] },
    requireState() { return this.state },
    async setState(s) { this.state = s },
    async enqueueOperation(fn) { return fn() },
    async unarchiveSession(id) {
      this.state = { ...this.state, archivedSessionIds: this.state.archivedSessionIds.filter((x) => String(x) !== id) }
    },
    async archiveSession(id) {
      this.state = { ...this.state, archivedSessionIds: [...this.state.archivedSessionIds, id] }
    },
  }
  const dirRoutes = archiveApi({ get: (n) => (n === 'workspaceRegistry' ? dirWs : undefined), emit: () => {} })
  const golden = join(home, 'sessions', '--Users-lym-proj--', 'session-golden')
  await mkdir(golden, { recursive: true })
  await writeFile(join(golden, 'session.jsonl.zstd'), 'x')
  const delDir = await dirRoutes['POST /wb/deleteSession']({ body: { id: 'session-golden', cwd: '/Users/lym/proj' } })
  ok('deleteSession 按平台布局删到落盘目录', delDir.removedFiles === true && !existsSync(golden))

  const spaced = join(home, 'sessions', '--Users-lym-a~0020b--', 'session-space')
  await mkdir(spaced, { recursive: true })
  const delSpace = await dirRoutes['POST /wb/deleteSession']({ body: { id: 'session-space', cwd: '/Users/lym/a b' } })
  ok('path 编码 ~XXXX 与平台一致（空格 → ~0020）', delSpace.removedFiles === true && !existsSync(spaced))
  await rm(home, { recursive: true, force: true })
  delete process.env.DSH_HOME

  /* 标题模块（从 archive.js 拆出来的那层） */
  ok('normalizeTitle 去掉引号/标点/空白', normalizeTitle('  「钉住工作区。」 \n 第二行') === '钉住工作区')
  ok('normalizeTitle 超长截到 80', normalizeTitle('字'.repeat(120)).length === 80)
  ok('normalizeTitle 全空白 → 空串', normalizeTitle(' \n\t ') === '')

  const evs = [
    { type: 'user/message', data: { source: { kind: 'user' }, content: [{ type: 'text', text: '问题一' }] } },
    { type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '回答一' }] } } },
    { type: 'user/message', data: { source: { kind: 'steering' }, content: [{ type: 'text', text: '插话' }] } },
  ]
  const conv = collectConversation(evs)
  ok('collectConversation 只收 user/assistant 正文', conv.length === 2 && conv[0].role === 'user' && conv[1].role === 'assistant')

  const big = 'x'.repeat(100 * 1024)
  const budget = fitBudget([
    { role: 'user', content: [{ type: 'text', text: '首条' }] },
    { role: 'assistant', content: [{ type: 'text', text: big }] },
    { role: 'user', content: [{ type: 'text', text: '尾条' }] },
  ])
  const size = budget.reduce((n, m) => n + Buffer.byteLength(JSON.stringify(m.content), 'utf8'), 0)
  ok('fitBudget 不超 64KB 且保留首条', size <= 64 * 1024 && budget[0].content[0].text === '首条')
  ok('fitBudget 放不下时丢掉巨块、保留首尾', budget.every((m) => m.content[0].text !== big) && budget.some((m) => m.content[0].text === '尾条'))

  console.log(passed + ' passed, ' + failed + ' failed')
  process.exit(failed ? 1 : 0)
}
main().catch((e) => { console.error(e); process.exit(1) })