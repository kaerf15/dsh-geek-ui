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
