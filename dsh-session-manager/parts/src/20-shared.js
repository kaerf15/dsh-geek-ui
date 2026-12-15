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
