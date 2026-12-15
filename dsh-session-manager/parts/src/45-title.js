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
