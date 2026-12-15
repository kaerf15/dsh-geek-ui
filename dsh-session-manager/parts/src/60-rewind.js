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
