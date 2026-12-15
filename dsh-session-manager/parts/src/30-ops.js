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
