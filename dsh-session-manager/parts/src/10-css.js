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
