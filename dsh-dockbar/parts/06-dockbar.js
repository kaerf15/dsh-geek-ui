      /** Bottom 38px Dock bar mounted in `shell.bottom`. */
      function BotModeButton() {
        const [, bump] = useState(0);
        useEffect(() => {
          const onChange = () => bump((n) => n + 1);
          window.addEventListener("dsbot-surface", onChange);
          return () => window.removeEventListener("dsbot-surface", onChange);
        }, []);
        const api = globalThis.__dsBotSurface;
        if (!api || typeof api.toggle !== "function" || typeof api.label !== "function" || typeof api.title !== "function") return null;
        const mode = api.mode?.() === "agent" ? "agent" : "bot";
        const label = api.label();
        const title = api.title();
        return h(
          "span",
          { style: { display: "contents" } },
          h(
            "button",
            {
              type: "button",
              className: "dockbar-app is-active",
              title,
              "aria-label": title,
              "aria-pressed": mode === "bot" ? "true" : "false",
              onClick: () => api.toggle(),
            },
            h("span", { className: "dockbar-app-label" }, label),
          ),
          h("span", { className: "dockbar-divider" }),
        );
      }

      function DockBar({ store, renderSlot }) {
        const { snapshot, ui } = useDockStore(store);
        const leftItems = getLeftItems(snapshot.config);
        const runtimeActions = snapshot.runtimeActions || [];
        const hasLeftScroll = leftItems.length > 0 || runtimeActions.length > 0;
        const summary = snapshot.summary || {};
        const attention = snapshot.attention || [];
        const visibleAttn = attention.slice(0, 3);
        const overflowCount = Math.max(0, attention.length - visibleAttn.length);

        const [dragState, setDragState] = useState(null); // { group: 'left'|'widgets', id, overId, after }
        const dragMetaRef = useRef(null);
        const appsScrollRef = useRef(null);
        const trayScrollRef = useRef(null);

        useEffect(() => {
          const handleHorizontalWheel = (ev) => {
            const el = ev.currentTarget;
            if (!el || el.scrollWidth <= el.clientWidth) return;
            const scale = ev.deltaMode === 1 ? 32 : (ev.deltaMode === 2 ? 120 : 1);
            const dx = ev.deltaX * scale;
            const dy = ev.deltaY * scale;
            if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 0) {
              el.scrollLeft += dy;
              ev.preventDefault();
            }
          };
          const nodes = [appsScrollRef.current, trayScrollRef.current].filter(Boolean);
          for (const node of nodes) {
            node.addEventListener('wheel', handleHorizontalWheel, { passive: false });
          }
          return () => {
            for (const node of nodes) {
              node.removeEventListener('wheel', handleHorizontalWheel);
            }
          };
        }, [hasLeftScroll]);

        const dragPropsFor = (group, id, onActivate) => ({
          draggable: true,
          onPointerDown: (ev) => {
            if (ev.button !== 0) return;
            dragMetaRef.current = {
              group,
              id,
              x: ev.clientX,
              y: ev.clientY,
              t: Date.now(),
              moved: false,
              dropped: false,
              clicked: false,
            };
          },
          onClick: (ev) => {
            if (dragMetaRef.current && dragMetaRef.current.group === group && dragMetaRef.current.id === id) {
              dragMetaRef.current.clicked = true;
            }
            if (typeof onActivate === 'function') onActivate(ev);
          },
          onDragStart: (ev) => {
            try {
              ev.dataTransfer.effectAllowed = 'move';
              ev.dataTransfer.setData('text/plain', `${group}:${id}`);
            } catch { /* ignore */ }
            setDragState({ group, id, overId: '', after: false });
          },
          onDrag: (ev) => {
            const meta = dragMetaRef.current;
            if (!meta || meta.moved || meta.group !== group || meta.id !== id) return;
            if ((ev.clientX !== 0 || ev.clientY !== 0) && Math.hypot(ev.clientX - meta.x, ev.clientY - meta.y) >= 12) {
              meta.moved = true;
            }
          },
          onDragOver: (ev) => {
            if (!dragState || dragState.group !== group || dragState.id === id) return;
            ev.preventDefault();
            try { ev.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
            const rect = ev.currentTarget.getBoundingClientRect();
            const after = (ev.clientX - rect.left) > rect.width / 2;
            if (dragState.overId !== id || dragState.after !== after) {
              setDragState((cur) => (cur ? { ...cur, overId: id, after } : cur));
            }
          },
          onDrop: (ev) => {
            if (!dragState || dragState.group !== group || dragState.id === id) return;
            ev.preventDefault();
            if (dragMetaRef.current) dragMetaRef.current.dropped = true;
            const rect = ev.currentTarget.getBoundingClientRect();
            const after = (ev.clientX - rect.left) > rect.width / 2;
            store.reorderList(group, dragState.id, id, after);
            setDragState(null);
          },
          onDragEnd: (ev) => {
            const meta = dragMetaRef.current;
            dragMetaRef.current = null;
            setDragState(null);
            // Recover clicks swallowed by macOS Force-Touch trackpad 2-6px micro-drags.
            // Chromium often reports (0, 0) on cancelled dragend, so also check `meta.moved`.
            if (meta && meta.group === group && meta.id === id && !meta.dropped && !meta.clicked && !meta.moved && typeof onActivate === 'function') {
              const hasCoords = (ev.clientX !== 0 || ev.clientY !== 0);
              const dist = hasCoords ? Math.hypot(ev.clientX - meta.x, ev.clientY - meta.y) : 0;
              if (dist < 12 && (Date.now() - meta.t) < 450) {
                onActivate(ev);
              }
            }
          },
        });

        const dragClassFor = (group, id) => {
          if (!dragState || dragState.group !== group) return 'dockbar-draggable';
          if (dragState.id === id) return 'dockbar-draggable is-dragging';
          if (dragState.overId === id) return `dockbar-draggable ${dragState.after ? 'is-drag-after' : 'is-drag-before'}`;
          return 'dockbar-draggable';
        };

        return h(
          'div',
          { className: 'dockbar-bar', 'data-dockbar': 'bar', tabIndex: -1, style: { outline: 'none' } },
          // Left: Pinned Workbench + Unified Scrollable Items (Apps, Terminals & Plugin Buttons) + Pinned Add Button
          h(
            'div',
            { className: 'dockbar-left' },
            h(BotModeButton),
            h(
              'button',
              {
                type: 'button',
                className: `dockbar-app ${ui.activeAppId === 'workbench' ? 'is-active' : ''}`,
                title: `工作台 (${ui.shortcuts?.workbench || '⌘1'} 回到工作台 · ${ui.shortcuts?.toggleLast || '⌘⇧1'} 往返切换)`,
                onClick: () => store.selectApp('workbench'),
              },
              h('span', {
                className: 'dockbar-app-icon',
                style: {
                  background: ui.activeAppId === 'workbench' ? 'var(--dockbar-accent)' : 'var(--dockbar-surface-hover)',
                  color: ui.activeAppId === 'workbench' ? '#fff' : 'var(--dockbar-fg)',
                },
              }, 'Λ'),
              h('span', { className: 'dockbar-app-label' }, '工作台'),
              ui.activeAppId !== 'workbench' && h('kbd', { className: 'dockbar-kbd dockbar-app-kbd' }, ui.shortcuts?.workbench || '⌘1'),
              summary.dshRunning > 0 && h('span', { className: 'dockbar-run-pill', title: `${summary.dshRunning} 个会话进行中` }, String(summary.dshRunning)),
              summary.dshAttention > 0 && h('span', { className: 'dockbar-dot is-amber', title: `${summary.dshAttention} 条待关注` }),
            ),
            hasLeftScroll && h('span', { className: 'dockbar-divider' }),
            hasLeftScroll && h(
              'div',
              { className: 'dockbar-apps-scroll', ref: appsScrollRef },
              leftItems.map((entry, idx) => {
                const isDesktop = Boolean(getDesktopBrowserBridge());
                const slotPrefix = isMacPlatform() ? (isDesktop ? '⌘' : '⌘⌥') : (isDesktop ? 'Ctrl+' : 'Ctrl+Alt+');
                const shortcutHint = idx < 8 ? ` · ${slotPrefix}${idx + 2}` : '';
                if (entry.kind === 'action') {
                  const act = entry.item;
                  const isOn = isActionActive(act, ui, snapshot);
                  const isSwitch = isActionSwitchKind(act);
                  const isPopover = act.target?.type === 'panel-popover';
                  const isPanel = isActionPanelKind(act);
                  const stateHint = isSwitch
                    ? (isOn ? `当前：${act.target?.onLabel || '已开启'}（点击关闭）` : `当前：${act.target?.offLabel || '已关闭'}（点击开启）`)
                    : (isPanel ? (isOn ? '已打开（再次点击收起）' : '点击打开面板') : '');
                  return h(
                    'button',
                    {
                      key: entry.ref,
                      type: 'button',
                      'data-dockbar-action-btn': act.id,
                      'aria-pressed': (isSwitch || isPanel) ? (isOn ? 'true' : 'false') : undefined,
                      ...dragPropsFor('left', entry.ref, (ev) => {
                        const rect = ev.currentTarget?.getBoundingClientRect?.();
                        const anchorX = rect ? (rect.left + rect.width / 2) : null;
                        store.triggerAction(act.id, { anchorX });
                      }),
                      className: `dockbar-action-btn ${dragClassFor('left', entry.ref)} ${isOn ? 'is-active' : ''}`,
                      title: `${act.tooltip || act.name}${stateHint ? ` · ${stateHint}` : ''}${shortcutHint} · 拖拽排序 / 右键管理`,
                      onContextMenu: (ev) => {
                        ev.preventDefault();
                        store.setUi({
                          contextMenu: {
                            x: Math.max(8, Math.min(ev.clientX, window.innerWidth - 184)),
                            kind: 'action',
                            action: act,
                            leftRef: entry.ref,
                          },
                          popoverOpen: false,
                        });
                      },
                    },
                    h(IconSvg, { name: act.icon || 'spark', size: 12.5 }),
                    h('span', null, act.name),
                    isSwitch && h('span', { className: 'dockbar-action-switch-dot', 'aria-hidden': 'true' }),
                    isPopover && h('span', { className: 'dockbar-action-caret', 'aria-hidden': 'true' },
                      h('svg', { width: 9, height: 9, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
                        h('path', { d: 'M3 7.5L6 4.5L9 7.5' }),
                      ),
                    ),
                  );
                }
                const app = entry.item;
                const isTerm = app.kind === 'terminal';
                const isLocal = !isTerm && isLocalWebUrl(app.url);
                const appSt = snapshot.appStatus?.[app.id] || null;
                const isActive = ui.activeAppId === app.id;
                const isMounted = ui.mountedAppIds.includes(app.id);
                const tipTarget = isTerm ? (app.cwd || '~') : app.url;
                const appUnread = isLocal
                  ? (snapshot.attention || []).some((a) => (a.source === 'local' || a.source === 'pi') && a.appId === app.id)
                  : false;
                return h(
                  'button',
                  {
                    key: entry.ref,
                    type: 'button',
                    ...dragPropsFor('left', entry.ref, () => store.selectApp(app.id)),
                    className: `dockbar-app ${dragClassFor('left', entry.ref)} ${isActive ? 'is-active' : ''}`,
                    title: `${app.name} (${tipTarget})${shortcutHint} · 拖拽排序 / 右键管理`,
                    onContextMenu: (ev) => {
                      ev.preventDefault();
                      store.setUi({
                        contextMenu: {
                          x: Math.max(8, Math.min(ev.clientX, window.innerWidth - 184)),
                          kind: 'app',
                          app,
                          leftRef: entry.ref,
                        },
                        popoverOpen: false,
                      });
                    },
                  },
                  h(
                    'span',
                    {
                      className: 'dockbar-app-icon',
                      style: {
                        background: isTerm && isActive ? 'var(--dockbar-accent)' : 'var(--dockbar-surface)',
                        color: isTerm && isActive ? '#fff' : 'var(--dockbar-fg)',
                      },
                    },
                    isTerm
                      ? h(IconSvg, { name: 'terminal', size: 11 })
                      : (app.icon
                        ? h('img', {
                          src: app.icon,
                          alt: '',
                          draggable: false,
                          onError: (e) => {
                            e.currentTarget.style.display = 'none';
                            if (e.currentTarget.parentElement) {
                              e.currentTarget.parentElement.textContent = appInitial(app.name);
                            }
                          },
                        })
                        : appInitial(app.name)),
                  ),
                  h('span', { className: 'dockbar-app-label' }, app.name),
                  isLocal && appSt?.online === false && h('span', {
                    className: 'dockbar-dot',
                    style: { background: '#ef4444', opacity: 0.72 },
                    title: `${app.name} 当前离线（点击进入后可一键启动）`,
                  }),
                  isLocal && (appSt?.runningCount || 0) > 0 && h('span', { className: 'dockbar-run-pill', title: `${app.name} 有 ${appSt.runningCount} 个任务进行中` }, String(appSt.runningCount)),
                  isLocal && appUnread && h('span', { className: 'dockbar-dot is-violet', title: `${app.name} 有已完成未查看的会话` }),
                  isTerm && appSt?.busy && h('span', { className: 'dockbar-dot is-green', title: '终端运行中' }),
                  isTerm && appSt?.completed && !appSt?.busy && h('span', { className: 'dockbar-dot is-violet', title: '终端有新回复 / 已完成' }),
                  !isLocal && !isTerm && isMounted && !isActive && h('span', {
                    className: 'dockbar-dot',
                    style: { background: 'var(--dockbar-muted)', opacity: 0.45 },
                    title: '后台保活中',
                  }),
                );
              }),
              runtimeActions.map((act) => {
                const rtPopoverOpen = ui.activePanelPopover?.actionId === act.id;
                const rtOn = Boolean(act.active || rtPopoverOpen);
                const rtSwitch = act.kind === 'toggle';
                const rtPanel = act.kind === 'panel';
                return h(
                  'button',
                  {
                    key: `rt-${act.id}`,
                    type: 'button',
                    'data-dockbar-action-btn': act.id,
                    'aria-pressed': (rtSwitch || rtPanel) ? (rtOn ? 'true' : 'false') : undefined,
                    className: `dockbar-action-btn ${rtOn ? 'is-active' : ''}`,
                    title: act.tooltip || act.name,
                    onClick: (ev) => {
                      const rect = ev.currentTarget?.getBoundingClientRect?.();
                      const anchorX = rect ? (rect.left + rect.width / 2) : null;
                      store.triggerAction(act.id, { anchorX });
                    },
                  },
                  h(IconSvg, { name: act.icon || 'spark', size: 12.5 }),
                  h('span', null, act.name),
                  rtSwitch && h('span', { className: 'dockbar-action-switch-dot', 'aria-hidden': 'true' }),
                  rtPanel && h('span', { className: 'dockbar-action-caret', 'aria-hidden': 'true' },
                    h('svg', { width: 9, height: 9, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
                      h('path', { d: 'M3 7.5L6 4.5L9 7.5' }),
                    ),
                  ),
                  act.badge && h('span', { className: 'dockbar-action-badge' }, act.badge),
                );
              }),
              typeof renderSlot === 'function' && h('span', { className: 'dockbar-tray-slot' }, renderSlot('dockbar.tray')),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dockbar-icon-btn',
                title: '添加本地/线上应用、终端、数据显示或插件按钮',
                onClick: () => store.setUi({ modalApp: { mode: 'add', category: 'local-web' }, popoverOpen: false, contextMenu: null }),
              },
              h(IconSvg, { name: 'plus', size: 14 }),
            ),
          ),

          // Center: Left-aligned Live Attention Strip
          h(
            'div',
            { className: 'dockbar-center' },
            visibleAttn.map((item) => h(
              'div',
              {
                key: item.key,
                role: 'button',
                tabIndex: 0,
                className: `dockbar-attn-pill kind-${item.kind}`,
                title: `${item.badge} · ${item.title}${item.subtitle ? ` (${item.subtitle})` : ''}`,
                onClick: () => store.handleAttentionClick(item),
                onKeyDown: (ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    store.handleAttentionClick(item);
                  }
                },
              },
              h('span', {
                className: `dockbar-dot ${item.kind === 'pending' ? 'is-amber' : ((item.kind === 'local-completed' || item.kind === 'terminal-completed') ? 'is-violet' : 'is-green')}`,
                style: item.kind === 'completed' ? { background: 'var(--dockbar-accent)', animation: 'none' } : undefined,
              }),
              h('span', { className: 'dockbar-attn-badge' }, item.badge),
              h('span', { className: 'dockbar-attn-title' }, item.title),
              item.kind !== 'pending' && h(
                'button',
                {
                  type: 'button',
                  className: 'dockbar-attn-close',
                  title: '忽略',
                  onClick: (ev) => {
                    ev.stopPropagation();
                    void store.ack({ source: item.source, appId: item.appId, sessionId: item.sessionId });
                  },
                },
                '×',
              ),
            )),
            overflowCount > 0 && h(
              'button',
              {
                type: 'button',
                className: 'dockbar-stage-chip-btn',
                title: `还有 ${overflowCount} 条待关注，点击打开消息中心`,
                onClick: () => store.setUi({ popoverOpen: true }),
              },
              `+${overflowCount}`,
            ),
          ),

          // Right: Data Display Widgets Only + Pinned Notification Bell
          h(
            'div',
            { className: 'dockbar-right' },
            h(
              'div',
              { className: 'dockbar-tray-scroll', ref: trayScrollRef },
              (snapshot.widgets || []).map((w) => {
                const cfgWidget = (snapshot.config?.widgets || []).find((x) => x.id === w.id) || null;
                const canRefresh = w.source === 'http' || w.source === 'command';
                const tipHints = [
                  ...(canRefresh ? ['点击刷新'] : []),
                  ...(cfgWidget ? ['拖拽排序 / 右键管理'] : []),
                ];
                const onWidgetActivate = () => {
                  if (canRefresh) {
                    void apiJson('POST', '/widget/refresh', { id: w.id }).then(() => {
                      store.emitUiCommand({ type: 'toast', text: `${w.name} 已刷新` });
                    }).catch(() => {});
                  }
                };
                return h(
                  'button',
                  {
                    key: w.id,
                    type: 'button',
                    ...(cfgWidget ? dragPropsFor('widgets', cfgWidget.id, onWidgetActivate) : { onClick: onWidgetActivate }),
                    className: `dockbar-widget-pill ${cfgWidget ? dragClassFor('widgets', cfgWidget.id) : ''} tone-${w.tone || 'neutral'}`,
                    title: `${w.detail || `${w.name}: ${w.text}`}${tipHints.length ? ` · ${tipHints.join(' / ')}` : ''}`,
                    onContextMenu: (ev) => {
                      if (!cfgWidget) return;
                      ev.preventDefault();
                      store.setUi({
                        contextMenu: {
                          x: Math.max(8, Math.min(ev.clientX, window.innerWidth - 184)),
                          kind: 'widget',
                          widget: cfgWidget,
                        },
                        popoverOpen: false,
                      });
                    },
                  },
                  h('span', { className: `dockbar-widget-dot tone-${w.tone || 'neutral'}` }),
                  h('span', { className: 'dockbar-widget-text' }, w.text || '--'),
                );
              }),
              snapshot.telemetry && h(
                'span',
                {
                  className: `dockbar-telemetry ${snapshot.telemetry.level === 'warn' ? 'is-warn' : ''}`,
                  title: snapshot.telemetry.detail || snapshot.telemetry.text,
                },
                snapshot.telemetry.text,
              ),
            ),
            ((snapshot.widgets || []).length > 0 || Boolean(snapshot.telemetry)) && h('span', { className: 'dockbar-tray-sep' }),
            h(
              'button',
              {
                type: 'button',
                'data-dockbar-bell': '1',
                className: `dockbar-icon-btn ${ui.popoverOpen ? 'is-active' : ''}`,
                title: snapshot.config?.notifications?.enabled === false
                  ? `消息中心（已静音 · ${ui.shortcuts?.notifications || '⌘⌥N'}）`
                  : `消息中心 (${ui.shortcuts?.notifications || '⌘⌥N'})`,
                onClick: () => store.togglePopover(),
              },
              h(IconSvg, { name: snapshot.config?.notifications?.enabled === false ? 'bellOff' : 'bell', size: 15 }),
              (() => {
                const pendingCount = typeof summary.pendingCount === 'number'
                  ? summary.pendingCount
                  : (snapshot.attention || []).filter((a) => a.kind === 'pending').length;
                const unreadCount = (snapshot.notifications || []).filter((n) => !n.read && n.kind !== 'pending').length;
                const bellTotal = pendingCount + unreadCount;
                return bellTotal > 0 && h(
                  'span',
                  { className: 'dockbar-bell-badge' },
                  String(Math.min(99, bellTotal)),
                );
              })(),
            ),
          ),
        );
      }
