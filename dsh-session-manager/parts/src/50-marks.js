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
