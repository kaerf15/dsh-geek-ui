      /** Sync DSH sessions.list + uiSession.sessionStatus to host /__dockbar__/api/sync. */
      function startSessionSync(ctx, store) {
        const sessions = ctx.sessions;
        const uiSession = ctx.uiSession;
        if (!sessions || !sessions.list) return () => {};

        const clientId = store?.clientId || `c-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
        const seen = new Map();
        const prevSelected = new Set();
        let lastViewportSig = '';
        let flushTimer = null;
        let disposed = false;

        function currentViewport() {
          const visible = isWindowActivelyVisible();
          const st = store ? store.getState() : null;
          const activeAppId = st?.ui?.activeAppId || 'workbench';
          let activeUrl = '';
          if (activeAppId !== 'workbench') {
            activeUrl = st?.snapshot?.visitState?.[activeAppId]?.lastUrl
              || (st?.snapshot?.config?.apps || []).find((a) => a.id === activeAppId)?.url
              || '';
          }
          return { visible, activeAppId, activeUrl };
        }

        function isViewingWorkbench() {
          const vp = currentViewport();
          return vp.visible && vp.activeAppId === 'workbench';
        }

        function currentSessionId(snap) {
          const byId = snap && snap.byId;
          if (!byId) return '';
          for (const id of Object.keys(byId)) {
            const row = byId[id];
            if (row && row.retainedBy && row.retainedBy.mainView > 0) return id;
          }
          return '';
        }

        function pendingKindFor(id, row, pendingSnap) {
          const ui = pendingSnap && typeof pendingSnap.get === 'function' ? pendingSnap.get(id) : null;
          const kind = ui && ui.pendingInteraction && ui.pendingInteraction.kind;
          if (kind === 'approval' || kind === 'plan-review' || kind === 'question') return kind;
          if (row && (row.pendingInteraction === 'approval' || row.pendingInteraction === 'plan-review' || row.pendingInteraction === 'question')) {
            return row.pendingInteraction;
          }
          return '';
        }

        function runningFor(id, pendingSnap) {
          const ui = pendingSnap && typeof pendingSnap.get === 'function' ? pendingSnap.get(id) : null;
          if (ui && typeof ui.running === 'boolean') return ui.running;
          return undefined;
        }

        function flush(forceCurrent = false) {
          if (disposed) return;
          const snap = sessions.list.getSnapshot();
          const byId = (snap && snap.byId) || {};
          const viewing = isViewingWorkbench();
          const activeMainId = currentSessionId(snap);
          const current = viewing ? activeMainId : '';
          const pendingSnap = uiSession && uiSession.sessionStatus && typeof uiSession.sessionStatus.getSnapshot === 'function'
            ? uiSession.sessionStatus.getSnapshot()
            : null;

          const items = [];
          const nextSelected = new Set();
          for (const id of Object.keys(byId)) {
            const row = byId[id];
            if (!row || row.parentId !== undefined || row.origin === 'subagent') {
              seen.delete(id);
              continue;
            }
            const isSelected = id === current;
            if (isSelected) nextSelected.add(id);
            const running = runningFor(id, pendingSnap);

            const fields = {
              title: typeof row.title === 'string' ? row.title : '',
              displayTitle: typeof row.displayTitle === 'string' ? row.displayTitle : '',
              cwd: typeof row.cwd === 'string' ? row.cwd : '',
              pendingInteraction: pendingKindFor(id, row, pendingSnap),
              ...(running !== undefined ? { running } : {}),
              ...(isSelected ? { selected: true } : (prevSelected.has(id) ? { selected: false } : {})),
            };
            const sig = JSON.stringify(fields);
            if (!(forceCurrent && isSelected) && seen.get(id) === sig) continue;
            seen.set(id, sig);
            items.push({ sessionId: id, fields });
          }

          prevSelected.clear();
          for (const id of nextSelected) prevSelected.add(id);

          const viewport = currentViewport();
          const vpSig = JSON.stringify(viewport);
          const vpChanged = vpSig !== lastViewportSig;
          if (vpChanged) lastViewportSig = vpSig;

          if (items.length > 0 || vpChanged || forceCurrent) {
            fetch(`${API}/sync`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ clientId, items, viewport }),
            }).catch(() => {
              // Retry on next snapshot
              for (const item of items) seen.delete(item.sessionId);
              lastViewportSig = '';
            });
          }
        }

        function scheduleFlush(forceCurrent = false) {
          if (disposed) return;
          if (forceCurrent) {
            if (flushTimer) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }
            flush(true);
            return;
          }
          if (flushTimer) return;
          flushTimer = setTimeout(() => {
            flushTimer = null;
            flush(false);
          }, 60);
        }

        const unsubList = typeof sessions.list.subscribe === 'function' ? sessions.list.subscribe(() => scheduleFlush(false)) : null;
        const unsubStatus = uiSession && uiSession.sessionStatus && typeof uiSession.sessionStatus.subscribe === 'function'
          ? uiSession.sessionStatus.subscribe(() => scheduleFlush(false))
          : null;

        // Re-evaluate selected state whenever user switches Dock apps or window focus changes
        let lastActiveApp = store ? store.getState().ui.activeAppId : 'workbench';
        let postSwitchTimer = null;
        const unsubStore = store ? store.subscribe(() => {
          const nextApp = store.getState().ui.activeAppId;
          if (nextApp !== lastActiveApp) {
            lastActiveApp = nextApp;
            scheduleFlush(nextApp === 'workbench');
            if (nextApp === 'workbench') {
              if (postSwitchTimer) clearTimeout(postSwitchTimer);
              postSwitchTimer = setTimeout(() => {
                postSwitchTimer = null;
                scheduleFlush(true);
              }, 90);
            }
          }
        }) : null;

        const onFocus = () => scheduleFlush(true);
        const onBlur = () => scheduleFlush(false);
        const onVisChange = () => scheduleFlush(!document.hidden);

        const clearSelected = () => {
          const items = [...prevSelected].map((id) => ({ sessionId: id, fields: { selected: false } }));
          prevSelected.clear();
          const viewport = { visible: false, activeAppId: 'workbench', activeUrl: '' };
          try {
            if (navigator.sendBeacon) {
              navigator.sendBeacon(`${API}/sync`, new Blob([JSON.stringify({ clientId, items, viewport })], { type: 'application/json' }));
            }
          } catch { /* ignore */ }
        };
        window.addEventListener('focus', onFocus);
        window.addEventListener('blur', onBlur);
        window.addEventListener('pagehide', clearSelected);
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVisChange);
        }

        scheduleFlush(false);

        return () => {
          disposed = true;
          if (flushTimer) clearTimeout(flushTimer);
          if (postSwitchTimer) clearTimeout(postSwitchTimer);
          window.removeEventListener('focus', onFocus);
          window.removeEventListener('blur', onBlur);
          window.removeEventListener('pagehide', clearSelected);
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVisChange);
          }
          clearSelected();
          if (typeof unsubList === 'function') unsubList();
          if (typeof unsubStatus === 'function') unsubStatus();
          if (typeof unsubStore === 'function') unsubStore();
        };
      }

      /** Connect SSE /__dockbar__/api/events with resilient reconnect & HTTP polling fallback. */
      function startEventStream(store) {
        let disposed = false;
        let es = null;
        let sseConnected = false;
        let reconnectTimer = null;
        let pollTimer = null;
        const knownNotifIds = new Set();
        let initialLoaded = false;

        async function fetchState(emitNewNotifs = false) {
          try {
            const data = await apiJson('GET', '/state');
            if (disposed || !data || !data.ok) return;
            const list = Array.isArray(data.notifications) ? data.notifications : [];
            if (!initialLoaded) {
              for (const n of list) { if (n && n.id) knownNotifIds.add(n.id); }
              initialLoaded = true;
            } else if (emitNewNotifs) {
              for (const n of list) {
                if (n && n.id && !knownNotifIds.has(n.id)) {
                  knownNotifIds.add(n.id);
                  if (!n.read) store.maybeShowSystemNotification(n, false);
                }
              }
            }
            store.setSnapshot(data);
          } catch {
            // Host might still be starting
          }
        }

        function startFallbackPoll() {
          if (disposed || pollTimer) return;
          pollTimer = setInterval(() => {
            if (!disposed && !sseConnected) void fetchState(true);
          }, 2500);
        }

        function stopFallbackPoll() {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        }

        function connect() {
          if (disposed || typeof EventSource === 'undefined') {
            startFallbackPoll();
            return;
          }
          try {
            es = new EventSource(`${API}/events`, { withCredentials: true });
            es.onopen = () => {
              sseConnected = true;
              stopFallbackPoll();
            };
            es.addEventListener('state', (ev) => {
              if (disposed) return;
              sseConnected = true;
              stopFallbackPoll();
              try {
                const snap = JSON.parse(ev.data);
                if (!initialLoaded && Array.isArray(snap?.notifications)) {
                  for (const n of snap.notifications) { if (n && n.id) knownNotifIds.add(n.id); }
                  initialLoaded = true;
                }
                store.setSnapshot(snap);
              } catch { /* ignore */ }
            });
            es.addEventListener('notification', (ev) => {
              if (disposed) return;
              try {
                const n = JSON.parse(ev.data);
                if (n && n.id) knownNotifIds.add(n.id);
                store.maybeShowSystemNotification(n, false);
              } catch { /* ignore */ }
            });
            es.addEventListener('ui-command', (ev) => {
              if (disposed) return;
              try {
                const cmd = JSON.parse(ev.data);
                store.emitUiCommand(cmd);
              } catch { /* ignore */ }
            });
            es.onerror = () => {
              sseConnected = false;
              if (es) {
                try { es.close(); } catch {}
                es = null;
              }
              startFallbackPoll();
              if (!disposed && !reconnectTimer) {
                reconnectTimer = setTimeout(() => {
                  reconnectTimer = null;
                  connect();
                }, 6000);
              }
            };
          } catch {
            startFallbackPoll();
          }
        }

        void fetchState(false);
        connect();

        return () => {
          disposed = true;
          stopFallbackPoll();
          if (reconnectTimer) clearTimeout(reconnectTimer);
          if (es) {
            try { es.close(); } catch {}
            es = null;
          }
        };
      }

      function startSurfaceObserver(ctx, store) {
        const cleanups = [];
        const getSvc = (k) => (typeof ctx?.get === 'function' ? ctx.get(k) : ctx?.[k]);

        const resolveEntryLabel = (raw, fallback) => {
          try {
            const v = typeof raw === 'function' ? raw() : raw;
            if (typeof v === 'string' && v.trim()) return v.trim();
          } catch { /* ignore */ }
          return String(fallback || '').trim();
        };

        const syncLiveCatalog = () => {
          const actions = [];
          const seen = new Set();
          const add = (entry) => {
            if (!entry || seen.has(entry.key)) return;
            seen.add(entry.key);
            actions.push(entry);
          };

          // 1. Live right-sidebar tabs registered by ANY plugin (excluding core guide/files/browser/terminal already in NATIVE_WORKBENCH_ACTIONS)
          const coreTabs = new Set(['guide', 'files', 'browser', 'terminal']);
          const sbrTabs = getSvc('sidebarRightTabs');
          if (sbrTabs && typeof sbrTabs.entries === 'function') {
            try {
              for (const def of (sbrTabs.entries() || [])) {
                const kind = String(def?.kind || def?.id || '').trim();
                if (!kind || coreTabs.has(kind)) continue;
                const label = resolveEntryLabel(def?.title, kind).slice(0, 24);
                add({
                  key: `live:right-tab:${kind}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'spark',
                  tooltip: `打开或收起右侧「${label}」面板`,
                  target: { type: 'dsh-nav', route: 'right-tab', tabId: kind },
                });
              }
            } catch { /* ignore */ }
          }

          // 2. Live main panels registered via sidebar.panellist / main
          if (ctx?.slots && typeof ctx.slots.entries === 'function') {
            try {
              const panelLabels = new Map();
              for (const e of (ctx.slots.entries('sidebar.panellist') || [])) {
                const id = String(e?.options?.id || '').trim();
                if (!id || id === 'plugins') continue;
                panelLabels.set(id, resolveEntryLabel(e?.options?.label, id));
              }
              for (const e of (ctx.slots.entries('main') || [])) {
                const key = String(e?.options?.key || '').trim();
                if (!key || key === 'plugins') continue;
                const label = (panelLabels.get(key) || key).slice(0, 24);
                add({
                  key: `live:main:${key}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'spark',
                  tooltip: `打开或收起「${label}」主面板`,
                  target: { type: 'dsh-nav', route: 'main-panel', panelId: key },
                });
              }
            } catch { /* ignore */ }

            // 3. Live settings sections registered by plugins (excluding core 'general')
            try {
              const coreSec = new Set(['general', 'account', 'models', 'shortcuts', 'appearance']);
              for (const e of (ctx.slots.entries('settings.section') || [])) {
                const id = String(e?.options?.id || '').trim();
                if (!id || coreSec.has(id)) continue;
                const label = resolveEntryLabel(e?.options?.label, id).slice(0, 24);
                add({
                  key: `live:settings:${id}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'sliders',
                  tooltip: `打开或关闭设置 → ${label}`,
                  target: { type: 'dsh-nav', route: 'settings', sectionId: id, sectionLabel: label },
                });
              }
            } catch { /* ignore */ }

            // 4. Live plugins.tab entries registered by plugins
            try {
              for (const e of (ctx.slots.entries('plugins.tab') || [])) {
                const id = String(e?.options?.id || '').trim();
                if (!id || id === 'installed' || id === 'discover') continue;
                const label = resolveEntryLabel(e?.options?.label, id).slice(0, 24);
                add({
                  key: `live:plugins-tab:${id}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'store',
                  tooltip: `打开或收起插件页「${label}」页签`,
                  target: { type: 'dsh-nav', route: 'plugin-tab', tabId: id, tabLabel: label },
                });
              }
            } catch { /* ignore */ }
          }

          store.setUi({ liveCatalogActions: actions });
        };

        const syncSurface = () => {
          const patch = {};
          const layout = getSvc('layout');
          try {
            const activePanelId = layout?.panelInfo?.getSnapshot?.()?.activePanelId ?? null;
            patch.activePanelId = activePanelId;
            if (activePanelId !== 'plugins') {
              patch.pluginBundle = '';
              patch.pluginTab = '';
            }
          } catch { /* ignore */ }

          const right = getSvc('sidebarRight');
          try {
            const expanded = Boolean(right?.isExpanded?.());
            const activeTab = expanded ? right?.active?.() : null;
            patch.rightExpanded = expanded;
            patch.rightTabKind = String(activeTab?.kind || '');
            patch.rightTabId = String(activeTab?.id || '');
          } catch { /* ignore */ }

          if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
            // Settings modal + active section
            const settingsDlg = document.querySelector('[data-shortcut-modal="settings"]');
            patch.settingsOpen = Boolean(settingsDlg);
            if (settingsDlg) {
              const activeNav = settingsDlg.querySelector('nav button[aria-current], nav button[aria-selected="true"], nav button[data-active="true"]');
              const lbl = activeNav ? (activeNav.textContent || '').trim() : '';
              if (lbl) patch.settingsSectionLabel = lbl;
            } else {
              patch.settingsSectionId = '';
              patch.settingsSectionLabel = '';
            }

            // Active Plugins tab when on plugins panel
            if (patch.activePanelId === 'plugins') {
              const selTab = document.querySelector('[role="tab"][aria-selected="true"]');
              if (selTab) patch.pluginTab = (selTab.textContent || '').trim();
            }

            // Left sidebar expanded state
            const sidebarEl = document.querySelector('[data-slot="sidebar"]');
            if (sidebarEl) {
              const rect = sidebarEl.getBoundingClientRect();
              patch.sidebarOpen = rect.width > 40;
            }

            // Track open state of any configured `slot-toggle` or `right-tab` fallback selectors
            const cfgActs = store.getState()?.snapshot?.config?.actions || [];
            const selectors = new Set();
            for (const a of cfgActs) {
              if (a?.target?.selector) selectors.add(a.target.selector);
            }
            if (selectors.size > 0) {
              const slotOpenMap = {};
              for (const sel of selectors) {
                try {
                  const el = document.querySelector(sel);
                  slotOpenMap[sel] = Boolean(
                    el && (el.getAttribute('data-open') === 'true' || el.getAttribute('aria-pressed') === 'true'),
                  );
                } catch {
                  slotOpenMap[sel] = false;
                }
              }
              patch.slotOpenMap = slotOpenMap;
            }
          }

          store.updateSurface(patch);
        };

        let disposed = false;
        // Subscribe to layout & sidebarRight services (available now or asynchronously via ctx.inject)
        const bindLayout = (layoutSvc, scope) => {
          if (disposed) return;
          if (layoutSvc?.panelInfo && typeof layoutSvc.panelInfo.subscribe === 'function') {
            const unsub = layoutSvc.panelInfo.subscribe(syncSurface);
            if (typeof unsub === 'function') {
              if (typeof scope?.effect === 'function') scope.effect(() => unsub);
              else cleanups.push(unsub);
            }
          }
        };
        const bindSidebarRight = (sbrSvc, tabsSvc, scope) => {
          if (disposed) return;
          const reg = (unsub) => {
            if (typeof unsub !== 'function') return;
            if (typeof scope?.effect === 'function') scope.effect(() => unsub);
            else cleanups.push(unsub);
          };
          if (sbrSvc?.mounted && typeof sbrSvc.mounted.subscribe === 'function') {
            reg(sbrSvc.mounted.subscribe(syncSurface));
          }
          if (sbrSvc?.openTabs && typeof sbrSvc.openTabs.subscribe === 'function') {
            reg(sbrSvc.openTabs.subscribe(syncSurface));
          }
          if (tabsSvc && typeof tabsSvc.subscribe === 'function') {
            reg(tabsSvc.subscribe(() => {
              syncLiveCatalog();
              syncSurface();
            }));
          }
        };

        if (typeof ctx?.inject === 'function') {
          ctx.inject(['layout'], (c) => {
            if (disposed) return;
            bindLayout(c.layout, c);
            syncSurface();
          });
          ctx.inject(['sidebarRight', 'sidebarRightTabs'], (c) => {
            if (disposed) return;
            bindSidebarRight(c.sidebarRight, c.sidebarRightTabs, c);
            syncLiveCatalog();
            syncSurface();
          });
        } else {
          bindLayout(getSvc('layout'));
          bindSidebarRight(getSvc('sidebarRight'), getSvc('sidebarRightTabs'));
        }

        // Debounced DOM observer for Settings modal / Plugins tabs / Slot buttons / Rightbar expand transitions.
        // Ignores high-frequency mutations inside conversation streaming scroll areas, xterm, and dockbar itself
        // so AI token streaming never forces 60fps layout reflows.
        let syncTimer = null;
        const scheduleSync = () => {
          if (disposed || syncTimer) return;
          syncTimer = setTimeout(() => {
            syncTimer = null;
            if (!disposed) syncSurface();
          }, 140);
        };
        const isIgnoredMutationTarget = (node) => {
          const el = node && node.nodeType === 1 ? node : node?.parentElement;
          if (!el || typeof el.closest !== 'function') return false;
          return Boolean(el.closest('[data-conversation-scroll], .xterm, [data-dockbar]'));
        };
        if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
          const mo = new MutationObserver((records) => {
            if (disposed) return;
            for (const rec of records) {
              if (!isIgnoredMutationTarget(rec.target)) {
                scheduleSync();
                return;
              }
            }
          });
          mo.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-open', 'aria-pressed', 'aria-selected', 'aria-current', 'data-active', 'data-shortcut-modal', 'inert'],
          });
          cleanups.push(() => mo.disconnect());
        }

        const catTimer = setTimeout(() => {
          if (disposed) return;
          syncLiveCatalog();
          syncSurface();
        }, 800);
        cleanups.push(() => clearTimeout(catTimer));
        cleanups.push(() => {
          disposed = true;
          if (syncTimer) {
            clearTimeout(syncTimer);
            syncTimer = null;
          }
        });

        syncLiveCatalog();
        syncSurface();

        return () => {
          for (const fn of cleanups) {
            try { fn(); } catch { /* ignore */ }
          }
        };
      }

      function apply(ctx) {
        injectStyles();
        const store = createDockStore(ctx);

        const DockBarEntry = (slotProps) => h(DockBar, { store, renderSlot: slotProps?.renderSlot });
        const DockOverlayEntry = () => h(DockOverlay, { store });

        const disposers = [];

        if (ctx.slots && typeof ctx.slots.inject === 'function' && typeof ctx.slots.register === 'function') {
          disposers.push(ctx.slots.inject('shell.bottom', () => ctx.slots.register({
            name: 'shell.bottom',
            children: {
              'dockbar.tray': { kind: 'list', scope: 'root' },
            },
          }, DockBarEntry)));
          disposers.push(ctx.slots.inject('shell.overlay', () => ctx.slots.register({
            name: 'shell.overlay',
            id: 'dockbar.stage',
          }, DockOverlayEntry)));
        }

        const stopSync = startSessionSync(ctx, store);
        const stopEvents = startEventStream(store);
        const stopSurface = startSurfaceObserver(ctx, store);

        // Register native DSH shortcuts (intercepted globally even inside <webview> and xterm,
        // and user-customizable via DSH Settings -> Shortcuts).
        if (typeof ctx.inject === 'function') {
          ctx.inject(['shortcuts'], (scCtx) => {
            const shortcuts = scCtx?.shortcuts;
            if (!shortcuts || typeof shortcuts.register !== 'function') return;
            const registerCmd = (cmd) => {
              try {
                if (typeof scCtx.effect === 'function') {
                  scCtx.effect(() => shortcuts.register(cmd), `dsh-dockbar:${cmd.id}`);
                } else {
                  disposers.push(shortcuts.register(cmd));
                }
              } catch (err) {
                console.warn(`[dsh-dockbar] shortcut register ${cmd.id} failed:`, err);
              }
            };

            registerCmd({
              id: 'dockbar.workbench',
              label: () => '底栏：回到工作台',
              aliases: ['dockbar', 'workbench', 'home', '回到工作台', '返回工作台'],
              defaults: {
                'desktop:macos': { code: 'Digit1', modifiers: ['primary'] },
                'desktop:windows': { code: 'Digit1', modifiers: ['primary'] },
                'desktop:linux': { code: 'Digit1', modifiers: ['primary'] },
                'web:macos': { code: 'Digit1', modifiers: ['primary', 'alt'] },
                'web:windows': { code: 'Digit1', modifiers: ['primary', 'alt'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.selectApp('workbench') }),
            });

            registerCmd({
              id: 'dockbar.toggleLast',
              label: () => '底栏：工作台与最近应用切换',
              aliases: ['dockbar', 'toggle', 'switch', '往返切换'],
              defaults: {
                'desktop:macos': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'desktop:windows': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'desktop:linux': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'web:macos': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'web:windows': { code: 'Digit1', modifiers: ['primary', 'shift'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.toggleWorkbench() }),
            });

            registerCmd({
              id: 'dockbar.prevApp',
              label: () => '底栏：切换到上一个应用',
              aliases: ['dockbar', 'prev', 'previous', '上一个应用'],
              defaults: {
                'desktop:macos': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'web:macos': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'web:windows': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.stepApp(-1) }),
            });

            registerCmd({
              id: 'dockbar.nextApp',
              label: () => '底栏：切换到下一个应用',
              aliases: ['dockbar', 'next', '下一个应用'],
              defaults: {
                'desktop:macos': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'web:macos': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'web:windows': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.stepApp(1) }),
            });

            registerCmd({
              id: 'dockbar.notifications',
              label: () => '底栏：打开/关闭消息中心',
              aliases: ['dockbar', 'notifications', 'messages', '消息中心'],
              defaults: {
                'desktop:macos': { code: 'KeyN', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'KeyN', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'KeyN', modifiers: ['primary', 'alt'] },
                'web:macos': { code: 'KeyN', modifiers: ['primary', 'alt', 'shift'] },
                'web:windows': { code: 'KeyN', modifiers: ['primary', 'alt', 'shift'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.togglePopover() }),
            });

            // Register stable Cmd/Ctrl+2..9 slot commands ONCE at startup so config updates never
            // churn shortcut revisions in Electron's main-process before-input-event bridge.
            for (let i = 0; i < 8; i += 1) {
              const digit = i + 2;
              const code = `Digit${digit}`;
              registerCmd({
                id: `dockbar.slot${digit}`,
                label: () => {
                  const entry = getLeftItems(store.getState().snapshot.config)[i];
                  if (!entry) return `底栏：触发/切换到第 ${digit} 项`;
                  return entry.kind === 'action'
                    ? `底栏：触发 ${entry.item.name}`
                    : `底栏：切换到 ${entry.item.name}`;
                },
                aliases: ['dockbar', `slot ${digit}`, `第 ${digit} 项`],
                defaults: {
                  'desktop:macos': { code, modifiers: ['primary'] },
                  'desktop:windows': { code, modifiers: ['primary'] },
                  'desktop:linux': { code, modifiers: ['primary'] },
                  'web:macos': { code, modifiers: ['primary', 'alt'] },
                  'web:windows': { code, modifiers: ['primary', 'alt'] },
                },
                regions: ['page', 'editable', 'terminal'],
                modals: [],
                resolve: () => {
                  const entry = getLeftItems(store.getState().snapshot.config)[i];
                  if (!entry) return { status: 'pass' };
                  return { status: 'handled', run: () => store.activateLeftItem(i) };
                },
              });
            }

            // Sync active shortcut keycap labels so UI tooltips reflect user customizations
            const syncLabels = () => {
              try {
                const entries = shortcuts.catalog?.getSnapshot?.() || [];
                const base = defaultShortcutLabels();
                const map = {
                  'dockbar.workbench': 'workbench',
                  'dockbar.toggleLast': 'toggleLast',
                  'dockbar.prevApp': 'prevApp',
                  'dockbar.nextApp': 'nextApp',
                  'dockbar.notifications': 'notifications',
                };
                for (const item of entries) {
                  const key = map[item?.id];
                  if (key && Array.isArray(item.keys) && item.keys.length > 0) {
                    base[key] = item.keys.join('');
                  }
                }
                store.setUi({ shortcuts: base });
              } catch { /* ignore */ }
            };
            syncLabels();
            if (shortcuts.catalog && typeof shortcuts.catalog.subscribe === 'function') {
              const unsub = shortcuts.catalog.subscribe(syncLabels);
              if (typeof scCtx.effect === 'function') scCtx.effect(() => unsub, 'dsh-dockbar:shortcut-labels');
              else disposers.push(unsub);
            }
          });
        }

        // Fallback & multi-app switcher shortcuts:
        //  - Alt+1..9 (all platforms) & Cmd/Ctrl+1..9 (Desktop) -> Workbench / App #2..9
        //  - Cmd/Ctrl+Shift+1 -> Toggle Workbench <-> Last App (fallback if ctx.shortcuts unavailable)
        //  - Cmd/Ctrl+Alt+[ / ] -> Prev / Next App (fallback)
        //  - Cmd/Ctrl+Alt+N -> Toggle Message Center (fallback)
        const onKeyDown = (ev) => {
          if (ev.defaultPrevented) return;
          if (store.getState().ui.modalApp) return;
          const mac = isMacPlatform();
          const primary = mac ? (ev.metaKey && !ev.ctrlKey) : (ev.ctrlKey && !ev.metaKey);
          const desktop = Boolean(getDesktopBrowserBridge());
          const leftItems = getLeftItems(store.getState().snapshot.config);

          if (ev.altKey && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && /^Digit[1-9]$/.test(ev.code)) {
            const idx = Number(ev.code.slice(5)) - 1;
            if (idx === 0) {
              ev.preventDefault();
              store.selectApp('workbench');
            } else if (leftItems[idx - 1]) {
              ev.preventDefault();
              store.activateLeftItem(idx - 1);
            }
            return;
          }
          if (desktop && primary && !ev.altKey && !ev.shiftKey && /^Digit[1-9]$/.test(ev.code)) {
            const idx = Number(ev.code.slice(5)) - 1;
            if (idx === 0) {
              ev.preventDefault();
              store.selectApp('workbench');
            } else if (leftItems[idx - 1]) {
              ev.preventDefault();
              store.activateLeftItem(idx - 1);
            }
            return;
          }
          if (primary && ev.shiftKey && !ev.altKey && ev.code === 'Digit1') {
            ev.preventDefault();
            store.toggleWorkbench();
            return;
          }
          if (primary && ev.altKey && !ev.shiftKey && ev.code === 'BracketLeft') {
            ev.preventDefault();
            store.stepApp(-1);
            return;
          }
          if (primary && ev.altKey && !ev.shiftKey && ev.code === 'BracketRight') {
            ev.preventDefault();
            store.stepApp(1);
            return;
          }
          if (primary && ev.altKey && (desktop ? !ev.shiftKey : ev.shiftKey) && ev.code === 'KeyN') {
            ev.preventDefault();
            store.togglePopover();
          }
        };
        window.addEventListener('keydown', onKeyDown);

        const cleanup = () => {
          window.removeEventListener('keydown', onKeyDown);
          stopSync();
          stopEvents();
          stopSurface();
          for (const d of disposers) {
            if (typeof d === 'function') {
              try { d(); } catch { /* ignore */ }
            }
          }
        };

        if (typeof ctx.effect === 'function') {
          ctx.effect(() => cleanup);
        }
      }

      return {
        name: 'dsh-dockbar',
        inject: ['slots', 'sessions', 'uiSession', 'uiWorkspace'],
        apply,
      };
    },
  });
})();
