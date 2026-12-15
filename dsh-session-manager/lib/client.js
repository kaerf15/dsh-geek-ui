/* 这份文件由 parts/build.mjs 从 parts/src/*.js 拼出来，不要直接改。 */
/* 改源码 → node parts/build.mjs；lib/client.js 是唯一发布产物。 */
/** 会话管理客户端工厂；插件槽注册在 70-register.js。 */
window.__ModuleLoader__.load({
  id: 'dsh-session-manager',
  factory: (require) => {
    var module = { exports: {} }
    var exports = module.exports

    const React = require('react')
    const ReactDOM = require('react-dom')
    const { useEffect, useLayoutEffect, useRef, useState } = React
    const h = React.createElement
    const createPortal = ReactDOM && typeof ReactDOM.createPortal === 'function' ? ReactDOM.createPortal : null
    const API = '/__dsh-session-manager__'

    /* 宿主侧生成标题最多 60s（AbortSignal.timeout），这里给它三倍余量。
     * 没有超时的话，请求一旦挂住，调用方 finally 里的 busy 复位永远不跑，那一行会永久转圈。 */
    const CALL_TIMEOUT_MS = 180000

    async function api(method, path, body) {
      const signal = typeof AbortSignal !== 'undefined' && typeof AbortSignal.timeout === 'function'
        ? AbortSignal.timeout(CALL_TIMEOUT_MS)
        : undefined
      let res
      try {
        res = await fetch(API + path, {
          method,
          headers: body ? { 'content-type': 'application/json' } : undefined,
          body: body ? JSON.stringify(body) : undefined,
          signal,
        })
      } catch (err) {
        if (err && err.name === 'TimeoutError') throw new Error('宿主没有响应（180 秒超时）')
        if (err && err.name === 'AbortError') throw new Error('请求已取消')
        throw err
      }
      const data = await res.json().catch(() => ({}))
      if (!res.ok || data.error) throw new Error(data.error || ('HTTP ' + res.status))
      return data
    }
    const host = { call: (name, args) => api('POST', '/wb/' + String(name), args || {}) }

    const CSS = [
      '.am-arch { display:flex;flex-direction:column;gap:6px;padding:4px 0 }',
      '.am-row { display:flex;align-items:center;gap:10px;padding:8px 10px;background:var(--dsw-alias-bg-layer-1);border:1px solid var(--dsw-alias-border-l1);border-radius:8px }',
      '.am-row:hover { border-color:var(--dsw-alias-border-l2) }',
      '.am-main { flex:1;min-width:0 }',
      '.am-ttl { font-size:12.5px;font-weight:500;white-space:nowrap;overflow:hidden;text-overflow:ellipsis }',
      '.am-meta { display:flex;align-items:center;gap:8px;margin-top:2px;font-size:11px;color:var(--dsw-alias-label-tertiary) }',
      '.am-meta .p { white-space:nowrap;overflow:hidden;text-overflow:ellipsis;max-width:340px }',
      '.am-acts { display:flex;gap:6px;flex:none }',
      '.am-btn { padding:4px 10px;background:var(--dsw-alias-bg-layer-2);border:1px solid var(--dsw-alias-border-l1);border-radius:6px;color:var(--dsw-alias-label-primary);font-size:11px;font-weight:500;cursor:pointer;white-space:nowrap }',
      '.am-btn:hover { border-color:var(--dsw-alias-brand-primary);color:var(--dsw-alias-brand-primary) }',
      '.am-btn.danger { color:var(--dsw-alias-state-error-primary) }',
      '.am-btn.danger:hover { border-color:var(--dsw-alias-state-error-primary);color:var(--dsw-alias-state-error-primary) }',
      '.am-hint { color:var(--dsw-alias-label-secondary);font-size:12px;text-align:center;padding:24px 8px }',
      '.am-h { display:flex;align-items:center;justify-content:space-between;gap:8px;margin:14px 0 6px;font-size:12px;font-weight:600;color:var(--dsw-alias-label-secondary) }',
      '.am-h:first-child { margin-top:0 }',
      '.am-bar { display:flex;flex-wrap:wrap;align-items:center;gap:8px;margin:2px 0 8px }',
      '.am-search { flex:1 1 160px;min-width:0;height:28px;padding:0 8px;border:1px solid var(--dsw-alias-border-l1);border-radius:6px;background:var(--dsw-alias-bg-layer-1);color:var(--dsw-alias-label-primary);font:inherit;font-size:12px }',
      '.am-search:focus { outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px }',
      '.am-note { min-height:18px;font-size:12px;color:var(--dsw-alias-label-secondary) }',
      '.am-err { margin-top:4px;font-size:11px;line-height:16px;color:var(--dsw-alias-state-error-primary) }',
      '.am-check { flex:none;width:14px;height:14px;margin:0 }',
      '.am-btn:disabled { opacity:0.45;cursor:default }',

      '.sm-del { flex:none;display:inline-flex;align-items:center;justify-content:center;gap:3px;width:24px;height:24px;margin:-4px 0;padding:0;border:none;border-radius:var(--dsw-radius-xs, 4px);background:transparent;color:var(--dsw-alias-label-tertiary);cursor:pointer }',
      '.sm-del:hover { color:var(--dsw-alias-state-error-primary) }',
      '.sm-del:focus-visible { outline:2px solid var(--dsw-alias-state-error-primary);outline-offset:-2px }',
      '.sm-del.armed { width:auto;height:22px;margin:-3px -2px;padding:0 6px;border-radius:5px;background:var(--dsw-alias-state-error-primary);color:#fff;font-weight:600 }',
      '.sm-del.armed:hover { color:#fff }',
      '.sm-del.busy { opacity:0.5;pointer-events:none }',
      '.sm-del-label { font-size:11px;white-space:nowrap }',
      '[data-row-key^="session:"]:has(.sm-del.armed) > span:last-child { display:inline-flex !important }',

      '.sm-title-host { display:none !important }',
      '[data-slot="conversation.session.header.actions"] > :has(> .sm-title-host) { display:none !important }',
      '.sm-title-anchor { display:inline-flex;align-items:flex-end;align-self:flex-end;position:relative;z-index:1;flex:none }',
      '.sm-title-row { grid-column:1 / -1;display:flex;align-items:center;min-height:25px;margin-top:6px;padding:0 0 4px 8px }',
      '.sm-title-row .sm-title { min-height:0;height:22px;margin:0;padding:0 8px }',
      '.sm-title { display:inline-flex;align-items:center;box-sizing:border-box;min-height:35px;margin:-10px 0 0;padding:10px 8px 9px;border:0;border-radius:6px;background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:13px;font-weight:500;line-height:16px;cursor:pointer;white-space:nowrap }',
      '.sm-title:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover, var(--dsw-alias-bg-layer-1));color:var(--dsw-alias-label-primary) }',
      '.sm-title:focus-visible { outline:2px solid var(--dsw-alias-brand-primary);outline-offset:1px }',
      '.sm-title:disabled { opacity:0.45;cursor:default }',
      '.sm-title.busy { cursor:progress }',
      '.sm-title.done { color:var(--dsw-alias-state-success-primary) }',
      '.sm-title.err { color:var(--dsw-alias-state-error-primary) }',

      /* 工作区上方（导航）钉住，只有工作区列表滚动。收起侧栏时交回官方布局。 */
      '[data-slot="sidebar"] [data-sidebar-scrollport] { overflow:hidden !important;grid-template-rows:8px max-content 2px minmax(0, 1fr) !important }',
      '[data-sidebar-collapsed] [data-slot="sidebar"] [data-sidebar-scrollport] { overflow:visible !important;grid-template-rows:none !important }',
      '[data-slot="sidebar"] [data-slot="sidebar.workspaces"] { display:flex !important;flex-direction:column !important;flex:1 1 auto !important;min-height:0 !important;max-height:none !important;height:100% !important;overflow:hidden !important }',
      '[data-slot="sidebar"] [data-slot="sidebar.workspaces"] > * { flex:1 1 auto !important;min-height:0 !important;max-height:none !important;height:auto !important }',
      '[data-sidebar-collapsed] [data-slot="sidebar"] [data-slot="sidebar.workspaces"], [data-sidebar-collapsed] [data-slot="sidebar"] [data-slot="sidebar.workspaces"] > * { flex:none !important;height:auto !important;overflow:visible !important }',
      '[data-slot="sidebar"] [data-sidebar-list-area] { overflow-y:auto !important }',
      '[data-sidebar-collapsed] [data-slot="sidebar"] [data-sidebar-list-area] { overflow:visible !important }',
      '[data-sidebar-workspace-header] { position:sticky;top:0;z-index:2;background:var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base)) }',

      /* 三种状态三种形状：运行中是会呼吸的实心圆，等待交互是菱形，执行完成是对勾。 */
      '[data-row-key^="session:"][data-sm-state] > span:first-child > * { position:absolute !important;width:1px !important;height:1px !important;overflow:hidden !important;clip:rect(0 0 0 0) !important }',
      '[data-row-key^="session:"][data-sm-state] > span:first-child::after { content:"";flex:none;box-sizing:border-box }',
      '[data-row-key^="session:"][data-sm-state="run"] > span:first-child::after { width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary);animation:sm-pulse 1.4s ease-in-out infinite }',
      '[data-row-key^="session:"][data-sm-state="wait"] > span:first-child::after { width:5px;height:5px;border-radius:1px;background:var(--dsw-alias-state-warn-primary);transform:rotate(45deg) }',
      '[data-row-key^="session:"][data-sm-state="done"] > span:first-child::after { width:8px;height:4px;margin-bottom:2px;border-radius:0;background:transparent;border-left:1.5px solid var(--dsw-alias-state-success-primary);border-bottom:1.5px solid var(--dsw-alias-state-success-primary);transform:rotate(-45deg) }',
      /* 收起的项目文件夹：形状压在文件夹图标角上，悬停换成箭头时仍在同一格。总数写在名字前面。 */
      '[data-row-key^="workspace:"][data-sm-state] > span:nth-child(1), [data-row-key^="workspace:"][data-sm-state] > span:nth-child(2) { position:relative }',
      '[data-row-key^="workspace:"][data-sm-state] > span:nth-child(1)::after, [data-row-key^="workspace:"][data-sm-state] > span:nth-child(2)::after { content:"";position:absolute;right:-1px;bottom:1px;z-index:1;box-sizing:border-box;pointer-events:none }',
      '[data-row-key^="workspace:"][data-sm-state="run"] > span:nth-child(1)::after, [data-row-key^="workspace:"][data-sm-state="run"] > span:nth-child(2)::after { width:6px;height:6px;border-radius:50%;background:var(--dsw-alias-state-success-primary);box-shadow:0 0 0 1px var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base));animation:sm-pulse 1.4s ease-in-out infinite }',
      '[data-row-key^="workspace:"][data-sm-state="wait"] > span:nth-child(1)::after, [data-row-key^="workspace:"][data-sm-state="wait"] > span:nth-child(2)::after { width:5px;height:5px;border-radius:1px;background:var(--dsw-alias-state-warn-primary);box-shadow:0 0 0 1px var(--dsw-specific-sidebar-fill, var(--dsw-alias-bg-base));transform:rotate(45deg) }',
      '[data-row-key^="workspace:"][data-sm-state="done"] > span:nth-child(1)::after, [data-row-key^="workspace:"][data-sm-state="done"] > span:nth-child(2)::after { width:8px;height:4px;border-radius:0;background:transparent;border-left:1.5px solid var(--dsw-alias-state-success-primary);border-bottom:1.5px solid var(--dsw-alias-state-success-primary);transform:rotate(-45deg) }',
      '[data-row-key^="workspace:"][data-sm-state] > span:nth-child(3) > span:first-child[data-sm-count]::before { content:attr(data-sm-count);display:inline-block;margin-right:4px;font-size:10px;font-weight:600;line-height:14px;font-variant-numeric:tabular-nums;vertical-align:1px }',
      '[data-row-key^="workspace:"][data-sm-state="run"] > span:nth-child(3) > span:first-child[data-sm-count]::before, [data-row-key^="workspace:"][data-sm-state="done"] > span:nth-child(3) > span:first-child[data-sm-count]::before { color:var(--dsw-alias-state-success-primary) }',
      '[data-row-key^="workspace:"][data-sm-state="wait"] > span:nth-child(3) > span:first-child[data-sm-count]::before { color:var(--dsw-alias-state-warn-primary) }',
      /* 回滚并重新编辑：插进这条消息自己的操作行（时间 / 复制 / 分支那一排），
         紧跟在「复制」后面，跟着整行一起按悬停显隐。占位 span 只用来定位和取节点 key。 */
      '.sm-rewind-seat { display:none }',
      '.sm-rewind-slot { display:contents }',
      /* 尺寸按官方 .action 那一格写死、内边距清零：ds-bot 会把这一排每个 button 压成 24×24
         （[data-chat-flow-kind=user] [class*="_actions"] button），留内边距会把铅笔挤到盒子外面，
         看得见却点不到。 */
      '.sm-rewind { display:inline-flex;align-items:center;justify-content:center;flex:none;box-sizing:border-box;width:calc(28px + var(--dsh-content-font-delta, 0px));height:calc(28px + var(--dsh-content-font-delta, 0px));margin:0;padding:0;border:0;border-radius:var(--dsw-radius-sm, 4px);background:transparent;color:var(--dsw-alias-label-tertiary);font:inherit;font-size:12px;line-height:18px;white-space:nowrap;cursor:pointer }',
      '.sm-rewind svg { flex:none;width:calc(15px + var(--dsh-content-font-delta, 0px));height:calc(15px + var(--dsh-content-font-delta, 0px)) }',
      '.sm-rewind:hover:not(:disabled) { background:var(--dsw-alias-interactive-bg-hover);color:var(--dsw-alias-label-secondary) }',
      '.sm-rewind:focus-visible { outline:2px solid var(--dsw-brand-primary, var(--dsw-alias-brand-primary));outline-offset:1px }',
      '.sm-rewind:disabled { opacity:0.4;cursor:default }',
      '.sm-rewind.err { width:auto !important;min-width:calc(28px + var(--dsh-content-font-delta, 0px)) !important;padding:0 8px !important;color:var(--dsw-alias-state-error-primary) }',
      /* 待确认 / 失败的胶囊要显字，宽度必须从上面那条 24px 规则手里抢回来。 */
      '.sm-rewind.armed { width:auto !important;min-width:calc(28px + var(--dsh-content-font-delta, 0px)) !important;padding:0 8px !important;background:var(--dsw-alias-state-error-primary);color:#fff }',
      '.sm-rewind.armed:hover:not(:disabled) { background:var(--dsw-alias-state-error-primary);color:#fff }',
      '.sm-rewind.busy { opacity:0.5;pointer-events:none }',
      '.sm-rewind-label { font-size:12px;font-weight:600;white-space:nowrap }',
      '@keyframes sm-pulse { 0%,100% { opacity:1;transform:scale(1) } 50% { opacity:0.4;transform:scale(0.82) } }',
      '@media (prefers-reduced-motion: reduce) { [data-row-key^="session:"][data-sm-state="run"] > span:first-child::after, [data-row-key^="workspace:"][data-sm-state="run"] > span:nth-child(1)::after, [data-row-key^="workspace:"][data-sm-state="run"] > span:nth-child(2)::after { animation:none } }',
    ].join('\n')

    function mountStyle() {
      const prev = document.getElementById('dsh-session-manager-style')
      if (prev) prev.remove()
      const el = document.createElement('style')
      el.id = 'dsh-session-manager-style'
      el.textContent = CSS
      document.head.appendChild(el)
      return () => { if (el.parentNode) el.parentNode.removeChild(el) }
    }

    function relTime(t) {
      if (!t) return ''
      const d = Date.now() - t
      const m = Math.floor(d / 60000)
      if (m < 1) return '刚刚'
      if (m < 60) return m + ' 分钟前'
      const hh = Math.floor(m / 60)
      if (hh < 24) return hh + ' 小时前'
      const dd = Math.floor(hh / 24)
      return dd < 30 ? dd + ' 天前' : new Date(t).toLocaleDateString()
    }

    /* 一个会话「叫什么」只有这一个读法：displayTitle 优先，其次 title，去空白。 */
    function titleOf(row) {
      const text = row && (row.displayTitle || row.title)
      return text ? String(text).trim() : ''
    }

    function sessionLabel(row) {
      return titleOf(row) || '未命名'
    }

    function isUntitled(row) {
      return !!(row && !row.blank && !titleOf(row))
    }

    function isActive(row, status, hasRunningChild) {
      if (pendingKind(status && status.pendingInteraction) || pendingKind(row && row.pendingInteraction)) return true
      const running = status && typeof status.running === 'boolean' ? status.running : !!(row && row.running)
      return running || hasRunningChild === true
    }

    function pendingKind(value) {
      const kind = typeof value === 'string' ? value : value && value.kind
      return kind === 'approval' || kind === 'plan-review' || kind === 'question' ? kind : ''
    }

    /* 这条会话的子 agent 里有没有还在跑的；给 sessionMark/isActive 共用。
     * 注意返回 boolean，不是计数——之前两份同名声明后者覆盖前者，正是这个歧义埋的雷。 */
    function hasRunningChild(list, id, statuses) {
      const projections = list && list.projectionsBySession
      const projection = projections && id != null ? projections[id] : null
      const catalog = projection && projection.values && projection.values.subagentCatalog
      if (!Array.isArray(catalog)) return false
      const byId = list.byId || {}
      for (const child of catalog) {
        if (!child || child.id == null) continue
        const status = statuses && typeof statuses.get === 'function' ? statuses.get(child.id) : null
        const row = byId[child.id]
        const running = status && typeof status.running === 'boolean' ? status.running : !!(row && row.running)
        if (running) return true
      }
      return false
    }
    function statusOf(statuses, id) {
      return statuses && typeof statuses.get === 'function' ? statuses.get(id) : null
    }

    function readStatus(ctx, id) {
      try {
        const ui = typeof ctx.get === 'function' ? ctx.get('uiSession') : null
        const snap = ui && ui.sessionStatus && typeof ui.sessionStatus.getSnapshot === 'function'
          ? ui.sessionStatus.getSnapshot() : null
        return statusOf(snap, id)
      } catch {
        return null
      }
    }

    async function renameWithCurrentModel(sessionId, getModelDirectories) {
      let route = {}
      try {
        const dirs = typeof getModelDirectories === 'function' ? getModelDirectories() : null
        if (dirs && typeof dirs.directoryFor === 'function') {
          const models = await dirs.directoryFor(sessionId).load()
          const current = models && models.current
          if (current && current.provider && current.model) {
            route = { provider: current.provider, model: current.model }
          }
        }
      } catch { /* 读不到当前模型时，host 回落到会话自己的路由 */ }
      return host.call('renameSession', { sessionId: String(sessionId), ...route })
    }

    function SectionIcon(props) {
      const size = props && typeof props.size === 'number' ? props.size : 16
      return h('svg', {
        width: size, height: size, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
      }, h('path', {
        d: 'M3 4.5h10M3 8h10M3 11.5h7',
        stroke: 'currentColor', strokeWidth: '1.4', strokeLinecap: 'round',
      }))
    }

    function TrashIcon() {
      return h('svg', {
        width: 14, height: 14, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
      }, h('path', {
        d: 'M3.5 4.5h9M6.5 4.5V3.2h3V4.5M5 4.5l.4 8.2h5.2L11 4.5',
        stroke: 'currentColor', strokeWidth: '1.3', strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /* uiWorkspace 上的 archive/unarchive 走 RemoteResult：失败返回 { ok:false, error } 而不是抛异常，
     * 照旧往下走会让后面「必须已在归档集里」的删除路由回 404，用户只看到「删除失败」而不知道卡在哪。 */
    function remoteFailure(res) {
      if (!res || res.ok !== false) return null
      const err = res.error
      return (err && (err.message || err.code || err.kind)) || '宿主拒绝了请求'
    }

    async function archiveBestEffort(nav, id, label, method = 'archiveSession') {
      if (!nav || typeof nav[method] !== 'function') return
      try {
        const res = await nav[method](id, method === 'archiveSession' ? { stopActivity: true } : undefined)
        const reason = remoteFailure(res)
        if (reason) console.warn('[dsh-session-manager] 客户端' + label + '被拒，交给宿主处理', id, reason)
      } catch (err) {
        console.warn('[dsh-session-manager] 客户端' + label + '失败，交给宿主处理', id, (err && err.message) || err)
      }
    }

    async function permanentDelete(props) {
      const id = props.sessionId
      const snap = props.sessions && props.sessions.list && typeof props.sessions.list.getSnapshot === 'function'
        ? props.sessions.list.getSnapshot() : null
      const row = snap && snap.byId ? snap.byId[id] : null
      let status = null
      try { status = typeof props.getStatus === 'function' ? props.getStatus(id) : null } catch { status = null }
      const nav = typeof props.uiWorkspace === 'function' ? props.uiWorkspace() : props.uiWorkspace
      const workspaces = typeof props.workspaces === 'function' ? props.workspaces() : props.workspaces
      const wsSnap = workspaces && workspaces.list && typeof workspaces.list.getSnapshot === 'function'
        ? workspaces.list.getSnapshot() : null
      const archived = props.archived === true
        || !!(wsSnap && Array.isArray(wsSnap.archivedSessionIds) && wsSnap.archivedSessionIds.includes(id))
      const active = isActive(row, status, hasRunningChild(snap, id))
      if ((!archived || active) && (!nav || typeof nav.archiveSession !== 'function')) {
        /* 没有 uiWorkspace 也能删：归档由宿主路由负责，这里只是顺手停一下、清主视图。 */
        console.warn('[dsh-session-manager] 没有 uiWorkspace，跳过客户端归档，交给宿主', id)
      }
      /* 客户端这一步只是「顺手停一下 + 清主视图」，best-effort 就好：
       * 真正保证「删之前一定已归档」的是宿主路由（进程内调 registry.archiveSession）。
       * 这里是 RemoteResult 语义，失败不抛，硬依赖会白崩。 */
      if (!archived) {
        await archiveBestEffort(nav, id, '归档')
      } else if (active) {
        /* 已在归档里的会话再调 archive 不会停运行。先放回，再用 stopActivity 归档。 */
        await archiveBestEffort(nav, id, '放回列表', 'unarchiveSession')
        await archiveBestEffort(nav, id, '停止运行')
      }
      await host.call('deleteSession', { id, cwd: row && row.cwd ? row.cwd : undefined })
    }

    function DeleteButton(props) {
      const [armed, setArmed] = useState(false)
      const [busy, setBusy] = useState(false)
      const [hint, setHint] = useState('')

      useEffect(() => {
        if (!armed) return
        const timer = setTimeout(() => setArmed(false), 3500)
        const onKey = (ev) => { if (ev.key === 'Escape') setArmed(false) }
        window.addEventListener('keydown', onKey, true)
        return () => {
          clearTimeout(timer)
          window.removeEventListener('keydown', onKey, true)
        }
      }, [armed])

      const run = () => {
        setArmed(false)
        setBusy(true)
        setHint('')
        permanentDelete(props).then(() => {
          setBusy(false)
        }, (err) => {
          setBusy(false)
          const msg = (err && err.message) || '删除失败'
          setHint(msg)
          console.warn('[dsh-session-manager] 删除失败', props.sessionId, msg)
        })
      }
      const onClick = (ev) => {
        ev.stopPropagation()
        ev.preventDefault()
        if (busy) return
        if (armed || ev.shiftKey) { run(); return }
        setArmed(true)
      }
      return h('button', {
        type: 'button',
        className: 'sm-del' + (armed ? ' armed' : '') + (busy ? ' busy' : ''),
        disabled: busy,
        title: hint || (armed ? '再次点击确认永久删除（Esc 取消）' : '永久删除（再点确认，Shift 直接删）'),
        'aria-label': armed ? '确认永久删除会话' : '永久删除会话',
        onClick,
      }, h(TrashIcon), armed ? h('span', { className: 'sm-del-label' }, '删除?') : null)
    }

    function ArchiveManager(props) {
      const byId = props.useSessions((n) => n.byId)
      const ids = props.useWorkspaces((n) => n.archivedSessionIds)
      const [query, setQuery] = useState('')
      const [selected, setSelected] = useState(() => new Set())
      const [busy, setBusy] = useState(() => new Set())
      const [errors, setErrors] = useState({})
      const [notice, setNotice] = useState('')
      const [confirming, setConfirming] = useState(null)
      const [confirmBatch, setConfirmBatch] = useState(false)
      const [confirmTitles, setConfirmTitles] = useState(false)
      const [titleJob, setTitleJob] = useState(null)
      const inflight = useRef(new Set())
      const mounted = useRef(true)
      const titleStop = useRef(false)
      useEffect(() => {
        /* 挂载时置 true：StrictMode 双挂载（或将来的热重载）会先跑一遍 cleanup，
         * 只在 cleanup 里置 false 的话，之后所有 setState 都会被静默跳过——按钮看着在、点了没反应。 */
        mounted.current = true
        return () => { mounted.current = false }
      }, [])

      const archivedIds = ids || []
      const archivedSet = new Set(archivedIds)
      const rows = archivedIds
        .map((id) => ({ id, sm: byId ? byId[id] : undefined }))
        .filter((r) => r.sm)
        .sort((a, b) => (b.sm.updatedAt || 0) - (a.sm.updatedAt || 0))
      const q = query.trim().toLowerCase()
      const filtered = q
        ? rows.filter((r) => {
          const title = sessionLabel(r.sm).toLowerCase()
          const cwd = r.sm.cwd ? String(r.sm.cwd).toLowerCase() : ''
          return title.includes(q) || cwd.includes(q)
        })
        : rows
      const untitled = Object.keys(byId || {})
        .filter((id) => !archivedSet.has(id) && isUntitled(byId[id]))
        .map((id) => ({ id, sm: byId[id] }))
        .sort((a, b) => (b.sm.updatedAt || 0) - (a.sm.updatedAt || 0))
      /* byId 里没有的归档会话会被 rows 过滤掉：没数据确实没法操作，
       * 但必须让用户看见差了多少，否则看起来像记录自己消失了。 */
      const orphaned = archivedIds.length - rows.length
      const filteredIds = filtered.map((r) => r.id)
      const chosen = filteredIds.filter((id) => selected.has(id))
      const isTitleKey = (key) => String(key).slice(0, 'title:'.length) === 'title:'
      const archiveBusy = Array.from(busy).some((key) => !isTitleKey(key))
      const allOn = filteredIds.length > 0 && filteredIds.every((id) => selected.has(id))
      const visibleKey = filteredIds.join('\0')

      useEffect(() => {
        const visible = new Set(filteredIds)
        setSelected((prev) => {
          if (Array.from(prev).every((id) => visible.has(id))) return prev
          const next = new Set()
          for (const id of prev) if (visible.has(id)) next.add(id)
          return next
        })
      }, [visibleKey])

      useEffect(() => {
        if (!confirming && !confirmBatch && !confirmTitles) return
        const timer = setTimeout(() => {
          setConfirming(null)
          setConfirmBatch(false)
          setConfirmTitles(false)
        }, 3500)
        const onKey = (ev) => {
          if (ev.key !== 'Escape') return
          setConfirming(null)
          setConfirmBatch(false)
          setConfirmTitles(false)
        }
        window.addEventListener('keydown', onKey, true)
        return () => {
          clearTimeout(timer)
          window.removeEventListener('keydown', onKey, true)
        }
      }, [confirming, confirmBatch, confirmTitles])

      const markBusy = (id, on) => {
        if (on) inflight.current.add(id)
        else inflight.current.delete(id)
        if (mounted.current) setBusy(new Set(inflight.current))
      }
      const setError = (id, message) => {
        if (!mounted.current) return
        setErrors((prev) => ({ ...prev, [id]: message }))
      }
      const clearError = (id) => {
        if (!mounted.current) return
        setErrors((prev) => {
          if (!prev[id]) return prev
          const next = { ...prev }
          delete next[id]
          return next
        })
      }
      const say = (text) => { if (mounted.current) setNotice(text) }

      const restoreOne = async (id) => {
        if (inflight.current.has(id)) return false
        markBusy(id, true)
        try {
          await host.call('unarchiveSession', { id })
          clearError(id)
          if (mounted.current) setSelected((prev) => {
            if (!prev.has(id)) return prev
            const next = new Set(prev)
            next.delete(id)
            return next
          })
          return true
        } catch (err) {
          const message = (err && err.message) || '放回失败'
          console.warn('[dsh-session-manager] 放回失败', id, message)
          setError(id, message)
          throw err
        } finally {
          markBusy(id, false)
        }
      }
      const deleteOne = async (id) => {
        if (inflight.current.has(id)) return false
        markBusy(id, true)
        try {
          await permanentDelete({
            sessionId: id,
            sessions: props.sessions,
            uiWorkspace: props.uiWorkspace,
            workspaces: props.workspaces,
            getStatus: props.getStatus,
            archived: true,
          })
          clearError(id)
          if (mounted.current) setSelected((prev) => {
            if (!prev.has(id)) return prev
            const next = new Set(prev)
            next.delete(id)
            return next
          })
          return true
        } catch (err) {
          const message = (err && err.message) || '删除失败'
          console.warn('[dsh-session-manager] 删除失败', id, message)
          setError(id, message)
          throw err
        } finally {
          markBusy(id, false)
        }
      }
      const runMany = async (list, fn) => {
        let ok = 0
        let fail = 0
        for (const id of list) {
          try {
            if (await fn(id)) ok++
          } catch {
            fail++
          }
        }
        return { ok, fail }
      }
      const sayCount = (ok, fail, doneWord) => {
        if (ok === 0 && fail === 0) return
        say(fail ? doneWord + ' ' + ok + ' 个，' + fail + ' 个失败' : doneWord + ' ' + ok + ' 个')
      }

      const onRestore = (id) => {
        setConfirming(null)
        restoreOne(id).then((done) => { say(done ? '已放回对话' : '这一条正在处理中，稍等') }, () => say('放回失败'))
      }
      const onDelete = (id) => {
        if (confirming !== id) { setConfirming(id); setConfirmBatch(false); return }
        setConfirming(null)
        deleteOne(id).then((done) => { say(done ? '已永久删除' : '这一条正在处理中，稍等') }, () => say('删除失败'))
      }
      const archiveInflight = () => {
        for (const key of inflight.current) if (!isTitleKey(key)) return true
        return false
      }
      const onRestoreChosen = () => {
        if (chosen.length === 0 || archiveInflight()) return
        const list = chosen.slice()
        runMany(list, restoreOne).then(({ ok, fail }) => sayCount(ok, fail, '已放回'))
      }
      const onDeleteChosen = () => {
        if (chosen.length === 0 || archiveInflight()) return
        if (!confirmBatch) { setConfirmBatch(true); setConfirming(null); return }
        setConfirmBatch(false)
        const list = chosen.slice()
        runMany(list, deleteOne).then(({ ok, fail }) => sayCount(ok, fail, '已删除'))
      }
      const toggle = (id) => {
        setConfirmBatch(false)
        setSelected((prev) => {
          const next = new Set(prev)
          if (next.has(id)) next.delete(id)
          else next.add(id)
          return next
        })
      }
      const toggleAll = () => {
        setConfirmBatch(false)
        setSelected((prev) => {
          const next = new Set(prev)
          if (allOn) filteredIds.forEach((id) => next.delete(id))
          else filteredIds.forEach((id) => next.add(id))
          return next
        })
      }

      const titleOne = async (id) => {
        if (inflight.current.has('title:' + id)) return false
        markBusy('title:' + id, true)
        try {
          await renameWithCurrentModel(id, props.getModelDirectories)
          clearError(id)
          return true
        } catch (err) {
          const message = (err && err.message) || '生成失败'
          console.warn('[dsh-session-manager] 生成标题失败', id, message)
          setError(id, message)
          throw err
        } finally {
          markBusy('title:' + id, false)
        }
      }
      const titling = Array.from(busy).some(isTitleKey)
      const onTitleAll = () => {
        if (titleJob || titling || untitled.length === 0) return
        if (untitled.length > 8 && !confirmTitles) { setConfirmTitles(true); return }
        setConfirmTitles(false)
        const list = untitled.map((r) => r.id)
        titleStop.current = false
        setTitleJob({ done: 0, total: list.length })
        void (async () => {
          let ok = 0
          let fail = 0
          for (let i = 0; i < list.length; i++) {
            if (titleStop.current || !mounted.current) break
            if (mounted.current) setTitleJob({ done: i, total: list.length })
            try {
              if (await titleOne(list[i])) ok++
            } catch {
              fail++
            }
          }
          if (!mounted.current) return
          setTitleJob(null)
          if (ok === 0 && fail === 0) return
          if (titleStop.current) say('已停止，生成了 ' + ok + ' 个标题')
          else say(fail ? '已生成 ' + ok + ' 个，' + fail + ' 个失败' : '已生成 ' + ok + ' 个标题')
        })()
      }

      const rowError = (id) => errors[id] ? h('div', { className: 'am-err' }, errors[id]) : null
      const untitledNodes = untitled.length === 0 ? null : h(React.Fragment, null,
        h('div', { className: 'am-h' },
          h('span', null, '未命名 ' + untitled.length),
          titleJob
            ? h('button', {
              type: 'button', className: 'am-btn',
              onClick: () => { titleStop.current = true },
            }, '停止（' + (titleJob.done + 1) + '/' + titleJob.total + '）')
            : h('button', {
              type: 'button', className: 'am-btn', disabled: titling,
              title: confirmTitles ? '再次点击开始，Esc 取消' : '用各自当前的模型为这些会话起标题',
              onClick: onTitleAll,
            }, confirmTitles ? '确认生成 ' + untitled.length + ' 个' : '全部生成标题'),
        ),
        untitled.map((r) => {
          const naming = busy.has('title:' + r.id)
          return h('div', { key: r.id, className: 'am-row' },
            h('div', { className: 'am-main' },
              h('div', { className: 'am-ttl' }, '未命名'),
              h('div', { className: 'am-meta' },
                r.sm.cwd ? h('span', { className: 'p', title: r.sm.cwd }, r.sm.cwd) : null,
                h('span', null, relTime(r.sm.updatedAt)),
              ),
              rowError(r.id),
            ),
            h('div', { className: 'am-acts' },
              h('button', {
                type: 'button', className: 'am-btn', disabled: naming || !!titleJob,
                onClick: () => { titleOne(r.id).then((done) => { if (done) say('标题已更新') }, () => say('生成失败')) },
              }, naming ? '正在生成…' : '生成标题'),
            ),
          )
        }),
      )

      const archiveBody = rows.length === 0
        ? h('div', { className: 'am-hint' }, '没有已归档的会话')
        : h(React.Fragment, null,
          h('div', { className: 'am-bar' },
            h('input', {
              className: 'am-search', type: 'search', value: query, placeholder: '搜索标题或目录',
              'aria-label': '搜索已归档会话',
              onChange: (ev) => { setQuery(ev.target.value); setConfirmBatch(false) },
              onKeyDown: (ev) => ev.stopPropagation(),
            }),
            h('button', {
              type: 'button', className: 'am-btn', disabled: chosen.length === 0 || archiveBusy,
              onClick: onRestoreChosen,
            }, '放回所选' + (chosen.length ? ' ' + chosen.length : '')),
            h('button', {
              type: 'button', className: 'am-btn danger', disabled: chosen.length === 0 || archiveBusy,
              title: confirmBatch ? '再次点击确认永久删除，Esc 取消' : '永久删除所选会话',
              onClick: onDeleteChosen,
            }, confirmBatch ? '确认删除 ' + chosen.length + ' 个' : '删除所选'),
          ),
          filtered.length === 0
            ? h('div', { className: 'am-hint' }, '没有匹配的会话')
            : h(React.Fragment, null,
              h('label', { className: 'am-meta', style: { margin: '0 0 6px' } },
                h('input', {
                  className: 'am-check', type: 'checkbox', checked: allOn, onChange: toggleAll,
                  ref: (el) => { if (el) el.indeterminate = chosen.length > 0 && !allOn },
                }),
                '全选当前结果',
              ),
              filtered.map((r) => {
                const title = sessionLabel(r.sm)
                const naming = busy.has('title:' + r.id)
                const rowBusy = busy.has(r.id) || naming
                return h('div', { key: r.id, className: 'am-row' },
                  h('input', {
                    className: 'am-check', type: 'checkbox', checked: selected.has(r.id),
                    'aria-label': '选择 ' + title, disabled: rowBusy, onChange: () => toggle(r.id),
                  }),
                  h('div', { className: 'am-main' },
                    h('div', { className: 'am-ttl', title }, title),
                    h('div', { className: 'am-meta' },
                      r.sm.cwd ? h('span', { className: 'p', title: r.sm.cwd }, r.sm.cwd) : null,
                      h('span', null, relTime(r.sm.updatedAt)),
                    ),
                    rowError(r.id),
                  ),
                  h('div', { className: 'am-acts' },
                    isUntitled(r.sm) && confirming !== r.id ? h('button', {
                      type: 'button', className: 'am-btn', disabled: rowBusy || !!titleJob,
                      onClick: () => { titleOne(r.id).then((done) => { if (done) say('标题已更新') }, () => say('生成失败')) },
                    }, naming ? '正在生成…' : '生成标题') : null,
                    h('button', {
                      type: 'button', className: 'am-btn', disabled: rowBusy,
                      title: '把该会话放回对话列表', onClick: () => onRestore(r.id),
                    }, '放回对话'),
                    confirming === r.id
                      ? h('span', { style: { display: 'flex', gap: 4 } },
                        h('button', {
                          type: 'button', className: 'am-btn danger', disabled: rowBusy,
                          title: '再次点击确认永久删除', onClick: () => onDelete(r.id),
                        }, '确认删除'),
                        h('button', { type: 'button', className: 'am-btn', title: '取消', onClick: () => setConfirming(null) }, '取消'),
                      )
                      : h('button', {
                        type: 'button', className: 'am-btn danger', disabled: rowBusy,
                        title: '永久删除该会话及其历史', onClick: () => onDelete(r.id),
                      }, '删除'),
                  ),
                )
              }),
            ),
        )

      return h('div', { className: 'am-arch' },
        notice ? h('div', { className: 'am-note', role: 'status' }, notice) : null,
        untitledNodes,
        h('div', { className: 'am-h' },
          h('span', null, '已归档' + (archivedIds.length ? ' ' + archivedIds.length : '')),
          orphaned > 0
            ? h('span', { className: 'am-meta', title: '这些会话的数据不在本机内存里（重启后还没加载），只能从落盘记录恢复' }, '　其中 ' + orphaned + ' 条数据不在本机')
            : null),
        archiveBody,
      )
    }

    function useBlank(sessions, sessionId) {
      const read = () => {
        if (!sessions || !sessions.list || typeof sessions.list.getSnapshot !== 'function' || sessionId == null) return true
        const row = sessions.list.getSnapshot().byId[sessionId]
        return !row || row.blank === true
      }
      const [blank, setBlank] = useState(read)
      useEffect(() => {
        const pull = () => setBlank(read())
        pull()
        if (!sessions || !sessions.list || typeof sessions.list.subscribe !== 'function') return
        return sessions.list.subscribe(pull)
      }, [sessions, sessionId])
      return blank
    }

    function placeTitleAnchor(header, anchor) {
      const tablist = header.querySelector('[data-conversation-tabs]')
      const chat = tablist && tablist.querySelector('[role="tab"]')
      if (chat) {
        if (anchor.parentNode !== chat.parentNode || anchor.previousElementSibling !== chat) chat.after(anchor)
        const stray = header.querySelector('.sm-title-row')
        if (stray && !stray.contains(anchor) && stray.childElementCount === 0) stray.remove()
        return
      }
      const corner = header.querySelector('[data-conversation-header-corner]')
      const titleRow = corner && corner.parentElement
      if (!titleRow || !header.contains(titleRow)) return
      let row = header.querySelector('.sm-title-row')
      if (!row) {
        row = document.createElement('div')
        row.className = 'sm-title-row'
      }
      if (row.previousElementSibling !== titleRow) titleRow.after(row)
      if (anchor.parentNode !== row) row.appendChild(anchor)
    }

    /* 会话状态的唯一读法：一份快照 + 一次 get。调用点自己持有快照时用 statusOf(snap, id)。 */

    function TitleButton(props) {
      const sessionId = props.sessionId
      const blank = useBlank(props.sessions, sessionId)
      const [state, setState] = useState({ kind: 'idle' })
      const [anchor, setAnchor] = useState(null)
      const hostRef = useRef(null)
      const timer = useRef(0)
      const ticket = useRef(0)
      const seenSession = useRef(sessionId)
      useEffect(() => () => { clearTimeout(timer.current) }, [])
      useEffect(() => {
        if (seenSession.current === sessionId) return
        seenSession.current = sessionId
        ticket.current += 1
        clearTimeout(timer.current)
        setState({ kind: 'idle' })
      }, [sessionId])
      useLayoutEffect(() => {
        const host = hostRef.current
        if (!host || !createPortal) return
        const header = host.closest('header')
        if (!header) return
        const node = document.createElement('span')
        node.className = 'sm-title-anchor'
        const place = () => { if (header.isConnected) placeTitleAnchor(header, node) }
        place()
        setAnchor(node)
        const obs = typeof MutationObserver === 'function'
          ? new MutationObserver(place)
          : null
        if (obs) obs.observe(header, { childList: true, subtree: true })
        return () => {
          if (obs) obs.disconnect()
          const row = node.parentElement && node.parentElement.classList.contains('sm-title-row') ? node.parentElement : null
          if (node.parentNode) node.parentNode.removeChild(node)
          if (row && row.parentNode && row.childElementCount === 0) row.parentNode.removeChild(row)
        }
      }, [])

      const busy = state.kind === 'busy'
      const disabled = blank || busy || sessionId == null
      const label = busy ? '正在生成…'
        : state.kind === 'done' ? '标题已更新'
        : state.kind === 'error' ? '生成失败'
        : '生成标题'
      const tip = blank ? '请先发送消息，再为会话命名'
        : state.kind === 'error' ? state.message
        : '用当前模型为这个会话生成标题'

      const onClick = () => {
        if (disabled) return
        const mine = ++ticket.current
        const sid = sessionId
        setState({ kind: 'busy' })
        const finish = (next, ms) => {
          if (mine !== ticket.current) return
          clearTimeout(timer.current)
          setState(next)
          timer.current = setTimeout(() => {
            if (mine !== ticket.current) return
            setState({ kind: 'idle' })
          }, ms)
        }
        renameWithCurrentModel(sid, props.getModelDirectories).then(() => {
          finish({ kind: 'done' }, 2000)
        }, (err) => {
          const message = String((err && err.message) || err)
          console.warn('[dsh-session-manager] 生成标题失败', message)
          finish({ kind: 'error', message }, 4000)
        })
      }

      const button = h('button', {
        type: 'button',
        className: 'sm-title' + (state.kind === 'idle' ? '' : ' ' + (state.kind === 'error' ? 'err' : state.kind)),
        disabled,
        title: tip,
        'aria-label': label,
        onClick,
      }, label)
      if (anchor && createPortal) {
        return h(React.Fragment, null,
          h('span', { ref: hostRef, className: 'sm-title-host', 'aria-hidden': 'true' }),
          createPortal(button, anchor),
        )
      }
      return h('span', { ref: hostRef, className: createPortal ? 'sm-title-host' : undefined }, button)
    }

    const MARK_LABEL = { run: '运行中', wait: '等待交互', done: '执行完成' }

    /* 会话行第一格里可能有别的插件挂的 tooltip。我们借用 title 显示状态时，
     * 原值必须存进 data-sm-orig-title，清标记时还原——否则一次运行就把别人的提示永久吃掉。 */
    function setSeatTitle(seat, label) {
      const current = seat.getAttribute('title')
      if (label) {
        if (current === label) return
        if (!seat.hasAttribute('data-sm-orig-title')) {
          seat.setAttribute('data-sm-orig-title', current === null ? '' : current)
        }
        seat.setAttribute('title', label)
        return
      }
      if (seat.hasAttribute('data-sm-orig-title')) {
        const orig = seat.getAttribute('data-sm-orig-title')
        seat.removeAttribute('data-sm-orig-title')
        if (orig === '') seat.removeAttribute('title')
        else seat.setAttribute('title', orig)
        return
      }
      const ours = current === MARK_LABEL.run || current === MARK_LABEL.wait || current === MARK_LABEL.done
      if (ours) seat.removeAttribute('title')
    }

    function markSeat(el, mark) {
      const seat = el.firstElementChild
      if (!seat) return
      setSeatTitle(seat, mark ? MARK_LABEL[mark] : '')
    }


    function sessionMark(row, status, extra) {
      if (!row || row.blank || row.origin === 'subagent') return ''
      const archived = extra && extra.archived
      if (archived && row.id != null && archived.has(String(row.id))) return ''
      if (pendingKind(status && status.pendingInteraction) || pendingKind(row.pendingInteraction)) return 'wait'
      const running = status && typeof status.running === 'boolean' ? status.running : row.running === true
      if (running || hasRunningChild(extra && extra.list, row.id, extra && extra.statuses)) return 'run'
      const done = status && typeof status.completionUnread === 'boolean' ? status.completionUnread : row.completed === true
      return done ? 'done' : ''
    }

    function folderPath(path) {
      const text = String(path || '')
      const windows = /^[A-Za-z]:[/\\]/.test(text) || text.startsWith('\\\\')
      return (windows ? text.replace(/\\/g, '/') : text).replace(/\/+$/, '')
    }

    /* 嵌套项目收起时，子文件夹不在树上，会话记到最近一层仍显示的祖先上。 */
    function nearestOwnerPath(path, paths) {
      const child = folderPath(path)
      let owner = ''
      let length = -1
      for (const parent of paths) {
        const root = folderPath(parent)
        if (root.length > length && child !== root && child.startsWith(root + '/')) {
          owner = parent
          length = root.length
        }
      }
      return owner
    }

    function folderSummary(ids, byId, statuses, list, archived) {
      let wait = 0
      let run = 0
      let done = 0
      const extra = { list, statuses, archived }
      for (const id of ids) {
        const one = statusOf(statuses, id)
        const mark = sessionMark(byId[id], one, extra)
        if (mark === 'wait') wait++
        else if (mark === 'run') run++
        else if (mark === 'done') done++
      }
      const total = wait + run + done
      if (!total) return null
      const parts = []
      if (wait) parts.push(MARK_LABEL.wait + ' ' + wait)
      if (run) parts.push(MARK_LABEL.run + ' ' + run)
      if (done) parts.push(MARK_LABEL.done + ' ' + done)
      return {
        mark: wait ? 'wait' : run ? 'run' : 'done',
        total,
        title: parts.join('，'),
      }
    }

    function clearFolderMark(el) {
      if (el.hasAttribute('data-sm-state')) el.removeAttribute('data-sm-state')
      const title = el.children[2] && el.children[2].firstElementChild
      if (title && title.hasAttribute('data-sm-count')) title.removeAttribute('data-sm-count')
      for (let i = 0; i < 2; i++) {
        const seat = el.children[i]
        if (!seat || !seat.hasAttribute('data-sm-tip')) continue
        seat.removeAttribute('data-sm-tip')
        setSeatTitle(seat, '')
      }
    }

    function paintFolderMark(el, summary) {
      if (!summary) {
        clearFolderMark(el)
        return
      }
      if (el.getAttribute('data-sm-state') !== summary.mark) el.setAttribute('data-sm-state', summary.mark)
      const title = el.children[2] && el.children[2].firstElementChild
      if (title) {
        if (summary.total > 1) {
          const count = String(summary.total)
          if (title.getAttribute('data-sm-count') !== count) title.setAttribute('data-sm-count', count)
        } else if (title.hasAttribute('data-sm-count')) title.removeAttribute('data-sm-count')
      }
      for (let i = 0; i < 2; i++) {
        const seat = el.children[i]
        if (!seat) continue
        if (seat.getAttribute('data-sm-tip') !== summary.title) seat.setAttribute('data-sm-tip', summary.title)
        setSeatTitle(seat, summary.title)
      }
    }

    function archiveSet(wsSnap) {
      const ids = wsSnap && Array.isArray(wsSnap.archivedSessionIds) ? wsSnap.archivedSessionIds : []
      return new Set(ids.map((id) => String(id)))
    }

    function paintFolders(root, list, statuses, wsSnap) {
      const byId = (list && list.byId) || {}
      const archived = archiveSet(wsSnap)
      const rows = root.querySelectorAll('[data-row-key^="workspace:"]')
      if (!rows.length) return
      const rendered = new Set()
      for (const el of rows) rendered.add((el.getAttribute('data-row-key') || '').slice('workspace:'.length))
      const items = wsSnap && Array.isArray(wsSnap.items) ? wsSnap.items : []
      const members = new Map()
      const pathById = new Map()
      const accounted = new Set()
      for (const item of items) {
        if (!item || item.workspaceId == null) continue
        const id = String(item.workspaceId)
        const ids = Array.isArray(item.sessionIds) ? item.sessionIds.map((sid) => String(sid)) : []
        members.set(id, ids)
        if (item.path) pathById.set(id, String(item.path))
        for (const sid of ids) accounted.add(sid)
      }
      const stray = []
      const listed = list && Array.isArray(list.ids) ? list.ids : Object.keys(byId)
      for (const id of listed) {
        const key = String(id)
        if (accounted.has(key)) continue
        const row = byId[id] || byId[key]
        if (!row || row.origin === 'subagent') continue
        stray.push(key)
      }
      members.set('', stray)
      const idByPath = new Map()
      for (const [id, path] of pathById) idByPath.set(folderPath(path), id)
      const paths = [...pathById.values()]
      const parentOf = new Map()
      for (const [id, path] of pathById) {
        const owner = nearestOwnerPath(path, paths)
        const pid = owner ? idByPath.get(folderPath(owner)) : ''
        if (pid) parentOf.set(id, pid)
      }
      const nearestRendered = (id) => {
        let cur = parentOf.get(id)
        while (cur && !rendered.has(cur)) cur = parentOf.get(cur)
        return cur || ''
      }
      for (const el of rows) {
        const key = (el.getAttribute('data-row-key') || '').slice('workspace:'.length)
        if (el.getAttribute('aria-expanded') !== 'false') {
          clearFolderMark(el)
          continue
        }
        const ids = (members.get(key) || []).slice()
        for (const [id, memberIds] of members) {
          if (!id || id === key || rendered.has(id)) continue
          if (nearestRendered(id) === key) ids.push(...memberIds)
        }
        paintFolderMark(el, folderSummary(ids, byId, statuses, list, archived))
      }
    }

    function installMarks(ctx) {
      let stopped = false
      let frame = 0
      let boot = 0
      const sessions = ctx.sessions
      let uiSession = null
      let workspaces = null
      try { uiSession = typeof ctx.get === 'function' ? ctx.get('uiSession') : null } catch { uiSession = null }
      try { workspaces = typeof ctx.get === 'function' ? ctx.get('workspaces') : null } catch { workspaces = null }

      const paint = () => {
        if (stopped || typeof document === 'undefined') return
        const root = document.querySelector('[data-slot="sidebar"]') || document
        const snap = sessions && sessions.list && typeof sessions.list.getSnapshot === 'function'
          ? sessions.list.getSnapshot() : { byId: {} }
        const statuses = uiSession && uiSession.sessionStatus && typeof uiSession.sessionStatus.getSnapshot === 'function'
          ? uiSession.sessionStatus.getSnapshot() : null
        const byId = (snap && snap.byId) || {}
        const wsSnap = workspaces && workspaces.list && typeof workspaces.list.getSnapshot === 'function'
          ? workspaces.list.getSnapshot() : null
        const archived = archiveSet(wsSnap)
        const extra = { list: snap, statuses, archived }
        const rows = root.querySelectorAll('[data-row-key^="session:"]')
        for (const el of rows) {
          const id = (el.getAttribute('data-row-key') || '').slice('session:'.length)
          const row = byId[id]
          const one = statusOf(statuses, id)
          const mark = sessionMark(row, one, extra)
          if (mark) {
            if (el.getAttribute('data-sm-state') !== mark) el.setAttribute('data-sm-state', mark)
          } else if (el.hasAttribute('data-sm-state')) el.removeAttribute('data-sm-state')
          markSeat(el, mark)
        }
        paintFolders(root, snap, statuses, wsSnap)
      }
      const schedule = () => {
        if (stopped || frame) return
        frame = requestAnimationFrame(() => { frame = 0; paint() })
      }

      const offs = []
      if (sessions && sessions.list && typeof sessions.list.subscribe === 'function') offs.push(sessions.list.subscribe(schedule))
      if (uiSession && uiSession.sessionStatus && typeof uiSession.sessionStatus.subscribe === 'function') {
        offs.push(uiSession.sessionStatus.subscribe(schedule))
      }
      if (workspaces && workspaces.list && typeof workspaces.list.subscribe === 'function') {
        offs.push(workspaces.list.subscribe(schedule))
      }

      let obs = null
      let watched = null
      let tries = 0
      const attach = () => {
        if (stopped || typeof document === 'undefined') return false
        const root = document.querySelector('[data-slot="sidebar"]')
        if (!root) return false
        if (root !== watched && typeof MutationObserver === 'function') {
          if (obs) obs.disconnect()
          watched = root
          obs = new MutationObserver(schedule)
          obs.observe(root, { subtree: true, childList: true })
        }
        schedule()
        return true
      }
      const retry = () => {
        if (stopped) return
        if (attach()) return
        /* 冷启动偶尔会慢过 10s；放宽到 ~60s，并在放弃时留一条日志。 */
        if (tries++ > 240) {
          console.warn('[dsh-session-manager] 侧栏一直没出现，状态标记没有挂上')
          return
        }
        boot = setTimeout(retry, 250)
      }
      if (!attach()) boot = setTimeout(retry, 250)

      return () => {
        stopped = true
        if (frame) cancelAnimationFrame(frame)
        if (boot) clearTimeout(boot)
        for (const off of offs) { try { off() } catch { /* 订阅方已卸 */ } }
        if (obs) obs.disconnect()
        if (typeof document !== 'undefined') {
          document.querySelectorAll('[data-sm-state]').forEach((el) => {
            if ((el.getAttribute('data-row-key') || '').startsWith('workspace:')) clearFolderMark(el)
            else {
              el.removeAttribute('data-sm-state')
              markSeat(el, '')
            }
          })
          document.querySelectorAll('[data-sm-count]').forEach((el) => el.removeAttribute('data-sm-count'))
        }
      }
    }

    /** 回滚实现见 60-rewind.js。 */

    function PencilIcon() {
      return h('svg', {
        width: 15, height: 15, viewBox: '0 0 16 16', fill: 'none', 'aria-hidden': 'true',
      }, h('path', {
        d: 'M10.8 2.9l2.3 2.3M3 13l.5-2.8 6.6-6.6 2.3 2.3-6.6 6.6L3 13z',
        stroke: 'currentColor', strokeWidth: '1.3', strokeLinecap: 'round', strokeLinejoin: 'round',
      }))
    }

    /**
     * 从一个 Chat 视图中取出「这条提问之前」的 fork 边界与原文。
     * 边界取上一轮的 turn/end：这样新会话最后一条事件是收尾，不会留下半开的轮次。
     * @returns { atSeq, text, turn } 或 null
     */
    function rewindTarget(snapshot, key) {
      if (!snapshot || !snapshot.nodes || typeof snapshot.nodes.get !== 'function') return null
      const node = snapshot.nodes.get(key)
      if (!node || node.kind !== 'user') return null
      const location = node.location
      const turn = location && (location.kind === 'turn' || location.kind === 'step') ? location.turn : undefined
      const timeline = snapshot.timeline
      if (!turn || !timeline || !timeline.turns || !Array.isArray(timeline.turnOrder)) return null
      const at = timeline.turnOrder.indexOf(turn.turn)
      const previous = at > 0 ? timeline.turns.get(timeline.turnOrder[at - 1]) : undefined
      const end = previous && previous.end
      const atSeq = end && typeof end.seq === 'number' ? end.seq : undefined
      let text = ''
      const content = node.data && node.data.content ? node.data.content : []
      for (const block of content) {
        if (block && block.type === 'text' && typeof block.text === 'string') text += block.text
      }
      return { atSeq, text, turn: turn.turn }
    }

    /** 等子会话成为可用的绑定后，把原文写进它的草稿（替换而不是追加）。 */
    /**
     * 把这条提问的原文写进子会话的草稿。
     * @returns 是否写成功——写不进去就**不能**删原会话，否则用户这段话两处都没有。
     */
    async function seedRewindDraft(conversation, sessions, sessionId, text) {
      if (text === '') return true
      if (!conversation || typeof conversation.input?.requestDraftInitialization !== 'function') return false
      for (let attempt = 0; attempt < 40; attempt += 1) {
        let binding = null
        try { binding = sessions.binding(sessionId) } catch { binding = null }
        if (binding) {
          try {
            const result = conversation.input.requestDraftInitialization(binding, {
              prompt: text,
              whenDraftExists: 'replace',
            })
            if (result !== 'blocked') return true
          } catch (err) {
            /* 绑定还没就绪/已被替换，下一轮再试 */
          }
        }
        await new Promise((resolve) => setTimeout(resolve, 40))
      }
      return false
    }

    /**
     * 回滚一条会话到某条提问之前：fork → 打开子会话 → 回填原文 → 删旧会话。
     * 回填失败时**不删**原会话：退回原会话，把刚开的临时分支清掉，再抛错让按钮显示失败。
     * @param args.sessionId 源会话
     * @param args.atSeq fork 边界（上一轮的 turn/end）
     * @param args.text 放回输入框的原文
     */
    async function rewindConversation(ctx, args) {
      const sessions = ctx.sessions
      const get = (name) => { try { return ctx.get(name) } catch { return undefined } }
      const uiWorkspace = get('uiWorkspace')
      const conversation = get('conversation')
      const snapshot = sessions.list.getSnapshot()
      const row = snapshot && snapshot.byId ? snapshot.byId[args.sessionId] : undefined
      const open = (id) => {
        if (uiWorkspace && typeof uiWorkspace.openSession === 'function') uiWorkspace.openSession(id)
      }
      const drop = (id) => permanentDelete({
        sessionId: id,
        sessions,
        getStatus: (sid) => readStatus(ctx, sid),
        uiWorkspace: () => uiWorkspace,
        workspaces: () => get('workspaces'),
        archived: false,
        cwd: row && row.cwd ? row.cwd : undefined,
      })
      const childId = await sessions.fork({
        sessionId: args.sessionId,
        atSeq: args.atSeq,
        increaseTitle: false,
      })
      /* 必须先打开子会话：草稿初始化要拿到它的输入绑定，不然 requestDraftInitialization
       * 只会一直 blocked，回填永远失败。 */
      open(childId)
      const seeded = await seedRewindDraft(conversation, sessions, childId, args.text)
      if (!seeded) {
        /* 回填失败就绝不删原会话：否则这段提问在新旧两处都不存在了。 */
        console.warn('[dsh-session-manager] 回滚：原文没能写回输入框，保留原会话', args.sessionId)
        open(args.sessionId)
        try { await drop(childId) } catch (err) {
          console.warn('[dsh-session-manager] 回滚：临时分支没清理掉', childId, (err && err.message) || err)
        }
        throw new Error('原文没能写回输入框，已保留原会话')
      }
      try {
        await drop(args.sessionId)
      } catch (err) {
        /* 原会话没删掉就退回原会话：用户至少能看到「什么都没变」，
         * 而不是停在一个新会话里不知道旧会话还在。 */
        console.warn('[dsh-session-manager] 回滚：新会话已就绪，但原会话没删掉', args.sessionId, (err && err.message) || err)
        open(args.sessionId)
        throw err
      }
    }

    function RewindAction(props) {
      const useChat = props.useChat
      const sessionId = props.sessionId
      const rewind = props.rewind
      const ref = useRef(null)
      const [host, setHost] = useState(null)
      const [key, setKey] = useState(null)
      const [armed, setArmed] = useState(false)
      const [busy, setBusy] = useState(false)
      const [hint, setHint] = useState('')

      /* 组件渲染在消息行内部，从最近的 Chat 节点外壳上读出这一行的节点 key；
         同时把按钮挪进这条消息自己的操作行——气泡下面那排「时间 / 复制 / 分支」，
         插在这一排最前面。官方把这排做成右对齐的 flex，插进去就和图标同排同高，
         既不再单独占一行，也不会浮在对话中间。 */
      useLayoutEffect(() => {
        const seat = ref.current
        if (!seat || typeof seat.closest !== 'function') return undefined
        const node = seat.closest('[data-chat-node-key]')
        const next = node ? node.getAttribute('data-chat-node-key') : ''
        if (next) setKey(next)
        const row = node ? node.querySelector('[data-clock="start"]') : null
        if (!row || typeof document === 'undefined') return undefined
        const slot = document.createElement('span')
        slot.className = 'sm-rewind-slot'
        const place = () => {
          /* 紧跟在「复制」后面：这一排是 [时间][复制][分支]，
             复制是第一个 button，插到它后面就落在复制与分支之间。 */
          const target = node.querySelector('[data-clock="start"]')
          if (!target) return
          const copy = target.querySelector('button')
          target.insertBefore(slot, copy ? copy.nextSibling : target.firstChild)
        }
        if (row) place()
        setHost(slot)
        /* 消息行可能被 React 重建（切会话回来、虚拟化回收）：slot 随着旧 DOM 一起消失，
           portal 的宿主就成了孤儿，这条消息的铅笔会永久不见。重插回去就好。
           自己插入也会触发 observer，用 isConnected 判断，不会递归。 */
        const obs = typeof MutationObserver === 'function' && node
          ? new MutationObserver(() => { if (!slot.isConnected) place() })
          : null
        if (obs) obs.observe(node, { childList: true, subtree: true })
        return () => {
          if (obs) obs.disconnect()
          if (slot.parentNode) slot.parentNode.removeChild(slot)
        }
      }, [])

      const atSeq = useChat((snapshot) => {
        if (key === null) return -1
        const target = rewindTarget(snapshot, key)
        return target && typeof target.atSeq === 'number' ? target.atSeq : -1
      })
      const text = useChat((snapshot) => {
        if (key === null) return ''
        const target = rewindTarget(snapshot, key)
        return target ? target.text : ''
      })

      useEffect(() => {
        if (!armed) return
        const timer = setTimeout(() => setArmed(false), 3500)
        const onKey = (ev) => { if (ev.key === 'Escape') setArmed(false) }
        window.addEventListener('keydown', onKey, true)
        return () => {
          clearTimeout(timer)
          window.removeEventListener('keydown', onKey, true)
        }
      }, [armed])

      const reason = typeof atSeq !== 'number' || atSeq < 0
        ? '这条提问之前没有可回滚的上下文（它是第一条）'
        : text === '' ? '这条提问没有可编辑的文字' : ''
      const ready = reason === ''
      const run = () => {
        setArmed(false)
        setBusy(true)
        setHint('')
        Promise.resolve()
          .then(() => rewind({ sessionId, atSeq, text }))
          .then(() => {
            /* 旧会话被删掉，这个组件随旧视图一起卸载，不需要复位。 */
          }, (err) => {
            setBusy(false)
            const message = (err && err.message) || '回滚失败'
            setHint(message)
            console.warn('[dsh-session-manager] 回滚失败', sessionId, message)
          })
      }
      const onClick = (ev) => {
        ev.stopPropagation()
        ev.preventDefault()
        if (!ready || busy) return
        if (armed || ev.shiftKey) { run(); return }
        setArmed(true)
      }
      const title = hint !== ''
        ? hint
        : !ready
          ? reason
          : armed
            ? '再次点击：回滚到这里并删除当前对话（Esc 取消）'
            : '回滚到这里：以这条提问之前的上下文开一条新对话，原文放回输入框，再删除当前对话（工作区文件不回滚；点一次待确认，Shift 直接执行）'
      const button = h('button', {
        type: 'button',
        className: 'sm-rewind' + (armed ? ' armed' : '') + (busy ? ' busy' : '') + (hint !== '' ? ' err' : ''),
        disabled: busy,
        title,
        'aria-label': armed ? '确认回滚并删除当前对话' : hint !== '' ? '回滚失败：' + hint : '回滚到这里并重新编辑',
        onClick,
      }, h(PencilIcon), armed ? h('span', { className: 'sm-rewind-label' }, '回滚?')
        : hint !== '' ? h('span', { className: 'sm-rewind-label' }, '失败') : null)
      /* 不能回滚的提问（第一条、纯附件）直接不给按钮：留一个按不动的灰铅笔只会让人以为坏了。 */
      return h(React.Fragment, null,
        h('span', { ref, className: 'sm-rewind-seat', 'aria-hidden': 'true' }),
        !ready ? null : createPortal && host ? createPortal(button, host) : button)
    }

    function register(ctx, slot, setup) {
      const run = () => ctx.slots.inject(slot, setup)
      if (typeof ctx.effect === 'function') ctx.effect(run, 'dsh-session-manager: ' + slot)
      else run()
    }

    exports.name = 'dsh-session-manager'
    exports.inject = ['slots', 'sessions']
    exports.apply = function apply(ctx) {
      const dropStyle = mountStyle()
      if (typeof ctx.effect === 'function') ctx.effect(() => dropStyle, 'dsh-session-manager: style')

      register(ctx, 'settings.section', () =>
        ctx.slots.register(
          { name: 'settings.section', id: 'archive-manager', order: 40, label: '会话管理工具' },
          (u) => h(ArchiveManager, {
            useSessions: u.useSessions,
            useWorkspaces: u.useWorkspaces,
            sessions: ctx.sessions,
            uiWorkspace: () => {
              try { return ctx.get('uiWorkspace') } catch { return null }
            },
            workspaces: () => {
              try { return ctx.get('workspaces') } catch { return null }
            },
            getStatus: (id) => readStatus(ctx, id),
            getModelDirectories: () => {
              try { return ctx.get('modelDirectories') } catch { return null }
            },
          }),
        ),
      )
      register(ctx, 'settings.section.icon', () =>
        ctx.slots.register(
          { name: 'settings.section.icon', id: 'archive-manager' },
          SectionIcon,
        ),
      )
      register(ctx, 'sidebar.workspaces.session.row.action', () =>
        ctx.slots.register(
          { name: 'sidebar.workspaces.session.row.action', id: 'session-delete', order: 300 },
          (u) => h(DeleteButton, {
            sessionId: u.sessionId,
            sessions: ctx.sessions,
            workspaces: () => {
              try { return ctx.get('workspaces') } catch { return null }
            },
            uiWorkspace: () => {
              try { return ctx.get('uiWorkspace') } catch { return null }
            },
            getStatus: (id) => readStatus(ctx, id),
          }),
        ),
      )
      register(ctx, 'conversation.session.header.actions', () =>
        ctx.slots.register(
          {
            name: 'conversation.session.header.actions',
            id: 'session-title',
            order: 30,
            inject: (sessionId) => ({ sessionId }),
          },
          (u) => h(TitleButton, {
            sessionId: u.sessionId,
            sessions: ctx.sessions,
            getModelDirectories: () => {
              try { return ctx.get('modelDirectories') } catch { return null }
            },
          }),
        ),
      )

      register(ctx, 'conversation.chat.user.before', () =>
        ctx.slots.register(
          {
            name: 'conversation.chat.user.before',
            /* 排在别的贡献（如会话分享的来源徽标）之后：它们选中时优先显示。 */
            order: 900,
            select: (owner) => (owner.kind === 'user' ? true : null),
            inject: () => ({ rewind: (args) => rewindConversation(ctx, args) }),
          },
          RewindAction,
        ),
      )

      const marks = () => installMarks(ctx)
      if (typeof ctx.effect === 'function') ctx.effect(marks, 'dsh-session-manager: marks')
      else marks()
    }

    return module.exports
  },
})
