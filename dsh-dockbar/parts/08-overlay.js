      /** Overlay mounted in `shell.overlay`: Keep-alive Multi-App Stage + Notification Popover + App Modal + Context Menu. */
      function formatPopoverValue(val) {
        if (val === null) return 'null';
        if (val === undefined) return '--';
        if (typeof val === 'boolean') return val ? '已开启 (true)' : '已关闭 (false)';
        if (typeof val === 'number' || typeof val === 'string') return String(val);
        try {
          return JSON.stringify(val, null, 2);
        } catch {
          return String(val);
        }
      }

      function DockActionPanelPopover({ panel, onClose }) {
        const [loading, setLoading] = useState(panel.panelMode !== 'web');
        const [error, setError] = useState('');
        const [payload, setPayload] = useState(null);
        const [reloadNonce, setReloadNonce] = useState(0);
        const webElRef = useRef(null);

        const loadData = useCallback(async () => {
          if (panel.panelMode === 'web') return;
          setLoading(true);
          setError('');
          try {
            const res = await fetch(`${API}/action/panel-data`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ actionId: panel.actionId }),
            });
            const data = await res.json().catch(() => ({ ok: false, message: '接口返回异常' }));
            if (!data.ok) {
              setError(data.message || '数据读取失败');
              setPayload(null);
            } else {
              setPayload(data);
            }
          } catch (err) {
            setError(err?.message || '网络请求失败');
            setPayload(null);
          } finally {
            setLoading(false);
          }
        }, [panel.actionId, panel.panelMode]);

        useEffect(() => {
          if (panel.panelMode !== 'web') {
            void loadData();
          }
        }, [panel.actionId, panel.panelMode, loadData]);

        const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const width = Math.max(280, Math.min(Number(panel.width) || 440, vw - 24));
        const height = Math.max(180, Math.min(Number(panel.height) || 460, vh - 88));
        const anchorX = Number.isFinite(Number(panel.anchorX)) ? Number(panel.anchorX) : Math.round(vw / 2);
        const left = Math.max(12, Math.min(Math.round(anchorX - width / 2), vw - width - 12));
        const isWeb = panel.panelMode === 'web';
        const isDesktop = Boolean(getDesktopBrowserBridge());
        const resolvedWebUrl = isWeb && panel.url
          ? (panel.url.startsWith('/') && typeof window !== 'undefined' ? `${window.location.origin}${panel.url}` : panel.url)
          : '';
        const useWebview = Boolean(isWeb && isDesktop && resolvedWebUrl && !resolvedWebUrl.startsWith(window.location.origin));

        const handleRefresh = () => {
          if (isWeb) {
            const el = webElRef.current;
            if (el && typeof el.reload === 'function') {
              try { el.reload(); return; } catch { /* fallback */ }
            }
            setReloadNonce((n) => n + 1);
          } else {
            void loadData();
          }
        };

        return h(
          'div',
          {
            className: 'dockbar-panel-popover',
            role: 'dialog',
            'aria-label': panel.title || '插件面板',
            style: { width: `${width}px`, height: `${height}px`, left: `${left}px` },
          },
          h(
            'div',
            { className: 'dockbar-panel-popover-head' },
            h('span', { className: 'dockbar-panel-popover-title', title: panel.url || panel.command || panel.title }, panel.title || '插件面板'),
            h(
              'div',
              { className: 'dockbar-panel-popover-actions' },
              h('button', {
                type: 'button',
                className: 'dockbar-stage-btn',
                title: '刷新面板',
                onClick: handleRefresh,
              }, h(IconSvg, { name: 'refresh', size: 12.5 })),
              isWeb && resolvedWebUrl && h('button', {
                type: 'button',
                className: 'dockbar-stage-btn',
                title: '在外部浏览器打开',
                onClick: () => window.open(resolvedWebUrl, '_blank', 'noopener,noreferrer'),
              }, h(IconSvg, { name: 'external', size: 12.5 })),
              h('button', {
                type: 'button',
                className: 'dockbar-stage-btn',
                title: '收起面板 (Esc)',
                onClick: onClose,
              }, '×'),
            ),
          ),
          h(
            'div',
            { className: `dockbar-panel-popover-body ${isWeb ? 'is-web' : ''}` },
            isWeb
              ? (resolvedWebUrl
                ? (useWebview
                  ? h('webview', {
                    key: `${panel.actionId}-${reloadNonce}`,
                    ref: webElRef,
                    src: resolvedWebUrl,
                    className: 'dockbar-panel-popover-frame',
                    allowpopups: 'true',
                  })
                  : h('iframe', {
                    key: `${panel.actionId}-${reloadNonce}`,
                    ref: webElRef,
                    src: resolvedWebUrl,
                    title: panel.title || '插件面板',
                    className: 'dockbar-panel-popover-frame',
                  }))
                : h('div', { className: 'dockbar-panel-empty' }, '未配置浮窗页面地址'))
              : (loading
                ? h('div', { className: 'dockbar-panel-empty' }, '加载中…')
                : (error
                  ? h('div', { className: 'dockbar-panel-empty', style: { color: '#ef4444' } }, error)
                  : (payload?.kind === 'json' && payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
                    ? h(
                      'div',
                      { className: 'dockbar-panel-kv' },
                      Object.entries(payload.data).map(([k, v]) => h(
                        'div',
                        { key: k, className: 'dockbar-panel-kv-row' },
                        h('span', { className: 'dockbar-panel-kv-key' }, k),
                        h('span', { className: 'dockbar-panel-kv-val' }, formatPopoverValue(v)),
                      )),
                    )
                    : h('pre', { className: 'dockbar-panel-pre' }, payload?.kind === 'json' ? JSON.stringify(payload.data, null, 2) : (payload?.text || '暂无输出'))))),
          ),
        );
      }

      function DockOverlay({ store }) {
        const { snapshot, ui } = useDockStore(store);
        const apps = snapshot.config?.apps || [];
        const activeApp = apps.find((a) => a.id === ui.activeAppId) || null;
        const mountedApps = apps.filter((a) => ui.mountedAppIds.includes(a.id));

        const paneRefMap = useRef(new Map());
        const [metaById, setMetaById] = useState({});
        const [termMetaById, setTermMetaById] = useState({});
        const [addressText, setAddressText] = useState('');
        const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);
        const [, setRelTick] = useState(0);

        useEffect(() => {
          if (!ui.popoverOpen) return undefined;
          const t = setInterval(() => setRelTick((n) => n + 1), 30000);
          return () => clearInterval(t);
        }, [ui.popoverOpen]);

        const onMetaChange = useCallback((appId, patch) => {
          setMetaById((cur) => {
            const prev = cur[appId] || {};
            let changed = false;
            for (const k of Object.keys(patch)) {
              if (prev[k] !== patch[k]) {
                changed = true;
                break;
              }
            }
            if (!changed) return cur;
            return { ...cur, [appId]: { ...prev, ...patch } };
          });
        }, []);

        const onTermMeta = useCallback((appId, meta) => {
          setTermMetaById((cur) => ({ ...cur, [appId]: meta }));
        }, []);

        const onAckTerminal = useCallback((appId) => {
          void store.ack({ source: 'terminal', sessionId: appId });
        }, [store]);

        const onVisitChange = useCallback((appId, url, title, opts) => {
          store.recordVisit(appId, url, title, opts);
        }, [store]);

        const activeMeta = activeApp && activeApp.kind !== 'terminal'
          ? (metaById[activeApp.id] || { url: activeApp.url, title: activeApp.name })
          : null;
        useEffect(() => {
          if (activeMeta?.url) setAddressText(activeMeta.url);
        }, [activeApp?.id, activeMeta?.url]);

        // Local web service / terminal action & subtle toast state
        const [restartingIds, setRestartingIds] = useState({});
        const [toast, setToast] = useState(null);
        const toastTimerRef = useRef(null);

        const showToast = useCallback((text, tone = 'info') => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          setToast({ text, tone });
          toastTimerRef.current = setTimeout(() => {
            setToast(null);
            toastTimerRef.current = null;
          }, 3200);
        }, []);

        useEffect(() => () => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        }, []);

        // Execute live UI commands from DSH chat (`dockbar` tool over SSE) or plugin buttons
        useEffect(() => store.onUiCommand((cmd) => {
          if (!cmd || !cmd.type) return;
          if (cmd.type === 'toast') {
            showToast(cmd.text || '操作完成', cmd.tone === 'error' ? 'error' : 'info');
            return;
          }
          if (cmd.type === 'switch_app') {
            store.selectApp(cmd.appId || 'workbench');
            return;
          }
          if (cmd.type === 'sleep_app' || cmd.type === 'close_app') {
            if (cmd.appId) store.closeMountedApp(cmd.appId);
            return;
          }
          if (cmd.type === 'reload_app') {
            const targetId = cmd.appId || store.getState().ui.activeAppId;
            if (targetId && targetId !== 'workbench') {
              const pane = paneRefMap.current.get(targetId);
              if (cmd.url && pane?.loadURL) pane.loadURL(cmd.url);
              else if (pane?.reload) pane.reload();
            }
            return;
          }
          if (cmd.type === 'open_url' && cmd.url) {
            const targetId = cmd.appId || store.getState().ui.activeAppId;
            if (targetId && targetId !== 'workbench') {
              store.selectApp(targetId);
              setTimeout(() => paneRefMap.current.get(targetId)?.loadURL?.(cmd.url), 120);
            } else {
              window.open(cmd.url, '_blank', 'noopener,noreferrer');
            }
            return;
          }
          if (cmd.type === 'toggle_panel_popover') {
            store.togglePanelPopover(cmd);
            return;
          }
          if (cmd.type === 'dsh_nav') {
            const wasOnWorkbench = (store.getState().ui.activeAppId || 'workbench') === 'workbench';
            const surfaceNow = store.getState().ui.surface || {};
            const allowToggle = cmd.toggle !== false;
            store.selectApp('workbench');
            const route = String(cmd.route || 'plugins');
            const ctx = store.ctx;
            const getSvc = (k) => (typeof ctx?.get === 'function' ? ctx.get(k) : ctx?.[k]);
            const layout = getSvc('layout');
            const currentPanelId = () => {
              try { return layout?.panelInfo?.getSnapshot?.()?.activePanelId ?? null; } catch { return null; }
            };
            const findVisibleEl = (selector) => {
              if (!selector || typeof document === 'undefined') return null;
              try {
                const list = Array.from(document.querySelectorAll(selector));
                return list.find((el) => el && (el.offsetParent !== null || el.getClientRects().length > 0)) || list[0] || null;
              } catch {
                return null;
              }
            };
            const resolveSettingsSectionLabel = (sectionId, fallbackLabel) => {
              if (fallbackLabel) return String(fallbackLabel).trim();
              if (!sectionId || !ctx?.slots || typeof ctx.slots.entries !== 'function') return String(sectionId || '');
              try {
                const entry = ctx.slots.entries('settings.section').find((e) => e?.options?.id === sectionId);
                const rawLbl = entry?.options?.label;
                if (typeof rawLbl === 'function') return String(rawLbl() || sectionId);
                if (typeof rawLbl === 'string' && rawLbl.trim()) return rawLbl.trim();
              } catch { /* ignore */ }
              return String(sectionId || '');
            };
            const closeSettingsModal = () => {
              const dialog = document.querySelector('[data-shortcut-modal="settings"]');
              if (!dialog) return false;
              const closeSpan = dialog.querySelector('[data-slot="settings.close"]');
              const closeBtn = closeSpan?.closest?.('button')
                || dialog.querySelector('button[aria-label*="close" i], button[aria-label*="关闭"]')
                || dialog.parentElement?.querySelector?.('[aria-hidden="true"]');
              if (closeBtn && typeof closeBtn.click === 'function') {
                closeBtn.click();
                return true;
              }
              return false;
            };
            const selectSettingsSectionInDom = (sectionId, sectionLabel) => {
              const dialog = document.querySelector('[data-shortcut-modal="settings"]');
              if (!dialog) return false;
              const targetLbl = resolveSettingsSectionLabel(sectionId, sectionLabel).toLowerCase();
              if (!targetLbl) return true;
              const navBtns = Array.from(dialog.querySelectorAll('nav button'));
              const match = navBtns.find((btn) => {
                const txt = (btn.textContent || '').trim().toLowerCase();
                return txt && (txt === targetLbl || txt.includes(targetLbl) || targetLbl.includes(txt));
              });
              if (match) {
                match.click();
                store.updateSurface({ settingsSectionId: sectionId || '', settingsSectionLabel: (match.textContent || '').trim() });
                return true;
              }
              return false;
            };

            try {
              if (route === 'main-panel' && cmd.panelId) {
                const pid = String(cmd.panelId);
                if (wasOnWorkbench && allowToggle && currentPanelId() === pid) {
                  layout?.selectPanel?.(null);
                  return;
                }
                if (layout && typeof layout.selectPanel === 'function') {
                  layout.selectPanel(pid);
                  return;
                }
                showToast(`未找到主视图面板：${pid}`, 'info');
              } else if (route === 'plugins') {
                if (wasOnWorkbench && allowToggle && currentPanelId() === 'plugins' && !surfaceNow.pluginBundle) {
                  layout?.selectPanel?.(null);
                  return;
                }
                const nav = getSvc('pluginNavigation');
                if (nav && typeof nav.openList === 'function') {
                  store.updateSurface({ pluginBundle: '', pluginTab: '已安装' });
                  nav.openList();
                  return;
                }
                showToast('已切回工作台，请点击左侧「插件」', 'info');
              } else if (route === 'plugin-bundle' && cmd.bundleName) {
                const bName = String(cmd.bundleName);
                if (wasOnWorkbench && allowToggle && currentPanelId() === 'plugins' && surfaceNow.pluginBundle === bName) {
                  layout?.selectPanel?.(null);
                  store.updateSurface({ pluginBundle: '' });
                  return;
                }
                const nav = getSvc('pluginNavigation');
                if (nav && typeof nav.openBundle === 'function') {
                  store.updateSurface({ pluginBundle: bName });
                  nav.openBundle(bName);
                  return;
                }
                if (nav && typeof nav.openList === 'function') {
                  nav.openList();
                  return;
                }
              } else if (route === 'plugin-tab') {
                const targetLabel = String(cmd.tabLabel || cmd.tabId || '').trim();
                if (wasOnWorkbench && allowToggle && currentPanelId() === 'plugins' && matchLabelLoose(surfaceNow.pluginTab, targetLabel)) {
                  layout?.selectPanel?.(null);
                  return;
                }
                const nav = getSvc('pluginNavigation');
                if (nav && typeof nav.openList === 'function') {
                  store.updateSurface({ pluginBundle: '' });
                  nav.openList();
                }
                if (targetLabel) {
                  const targetLower = targetLabel.toLowerCase();
                  let tries = 0;
                  const tryClickTab = () => {
                    tries += 1;
                    const candidates = Array.from(document.querySelectorAll('[role="tab"], button'));
                    const match = candidates.find((el) => {
                      const txt = (el.textContent || '').trim().toLowerCase();
                      return txt && (txt === targetLower || txt.includes(targetLower));
                    });
                    if (match) {
                      match.click();
                      store.updateSurface({ pluginTab: (match.textContent || '').trim() });
                      return;
                    }
                    if (tries < 12) setTimeout(tryClickTab, 70);
                  };
                  setTimeout(tryClickTab, 60);
                }
                return;
              } else if (route === 'settings') {
                const secId = String(cmd.sectionId || '').trim();
                const secLbl = String(cmd.sectionLabel || '').trim();
                const dialog = document.querySelector('[data-shortcut-modal="settings"]');
                if (dialog) {
                  const sameSection = !secId && !secLbl
                    ? true
                    : (Boolean(secId && surfaceNow.settingsSectionId === secId)
                      || Boolean(secLbl && matchLabelLoose(surfaceNow.settingsSectionLabel, secLbl)));
                  if (wasOnWorkbench && allowToggle && sameSection) {
                    closeSettingsModal();
                    return;
                  }
                  if (secId || secLbl) {
                    selectSettingsSectionInDom(secId, secLbl);
                  }
                  return;
                }
                const trigger = document.querySelector('[data-slot="sidebar.settings"] button, [data-slot="settings.trigger"] button, [data-slot="settings.trigger"]');
                if (trigger && typeof trigger.click === 'function') {
                  trigger.click();
                  if (secId || secLbl) {
                    let tries = 0;
                    const waitSection = () => {
                      tries += 1;
                      if (selectSettingsSectionInDom(secId, secLbl)) return;
                      if (tries < 14) setTimeout(waitSection, 60);
                    };
                    setTimeout(waitSection, 50);
                  }
                  return;
                }
                showToast(`已切回工作台，请按 ${isMacPlatform() ? '⌘,' : 'Ctrl+,'} 打开设置`, 'info');
              } else if (route === 'toggle-sidebar') {
                if (layout && typeof layout.toggleSidebar === 'function') {
                  layout.toggleSidebar();
                  return;
                }
              } else if (route === 'new-session') {
                if (ctx?.uiWorkspace && typeof ctx.uiWorkspace.startSession === 'function') {
                  ctx.uiWorkspace.startSession(undefined, { prompt: '' });
                  return;
                }
              } else if (route === 'right-tab' && cmd.tabId) {
                const tabId = String(cmd.tabId);
                const right = getSvc('sidebarRight');
                const mountedSid = right?.mounted?.getSnapshot?.() || '';
                const isRightActive = Boolean(
                  right?.isExpanded?.()
                  && (right?.active?.()?.kind === tabId || right?.active?.()?.id === tabId),
                );
                if (wasOnWorkbench && allowToggle && isRightActive && typeof right.toggleExpanded === 'function') {
                  right.toggleExpanded();
                  return;
                }
                // If fallback main panel is currently open, toggle it closed
                if (wasOnWorkbench && allowToggle && cmd.fallbackPanelId && currentPanelId() === cmd.fallbackPanelId) {
                  layout?.selectPanel?.(null);
                  return;
                }
                // Try opening native right sidebar tab when a session is mounted
                if (mountedSid && right && typeof right.openTab === 'function') {
                  try {
                    if (currentPanelId() && layout && typeof layout.selectPanel === 'function') {
                      layout.selectPanel(null);
                    }
                    right.openTab(tabId);
                    return;
                  } catch { /* fall through to fallback */ }
                }
                // Fallback 1: click plugin's own header/hero toggle button
                if (cmd.selector) {
                  const btn = findVisibleEl(cmd.selector);
                  if (btn && typeof btn.click === 'function') {
                    btn.click();
                    return;
                  }
                }
                // Fallback 2: open plugin's main panel when rightbar isn't mounted (e.g. on Hero screen)
                if (cmd.fallbackPanelId && layout && typeof layout.selectPanel === 'function') {
                  try {
                    layout.selectPanel(String(cmd.fallbackPanelId));
                    return;
                  } catch { /* ignore */ }
                }
                // Last attempt: direct openTab even if mounted snapshot was empty
                if (right && typeof right.openTab === 'function') {
                  try {
                    if (currentPanelId() && layout && typeof layout.selectPanel === 'function') {
                      layout.selectPanel(null);
                    }
                    right.openTab(tabId);
                    return;
                  } catch { /* ignore */ }
                }
                showToast('右侧栏暂不可用（请先进入对话会话）', 'info');
              } else if (route === 'slot-toggle' && cmd.selector) {
                const btn = findVisibleEl(cmd.selector);
                if (btn && typeof btn.click === 'function') {
                  btn.click();
                  return;
                }
                showToast('当前视图未挂载该插件按钮，请先进入工作台对话页', 'info');
              }
            } catch (err) {
              console.warn('[dsh-dockbar] dsh_nav failed:', err);
            }
            return;
          }
          if (cmd.type === 'send_prompt' && cmd.prompt) {
            store.selectApp('workbench');
            const ctx = store.ctx;
            try {
              if (ctx?.uiWorkspace && typeof ctx.uiWorkspace.startSession === 'function') {
                ctx.uiWorkspace.startSession(undefined, {
                  prompt: String(cmd.prompt),
                  whenDraftExists: 'append',
                });
                showToast('已向对话填入快捷指令', 'info');
              } else {
                showToast('当前环境不支持自动发起对话', 'error');
              }
            } catch (err) {
              console.warn('[dsh-dockbar] send_prompt failed:', err);
            }
          }
        }), [showToast, store]);

        const handleTerminalAction = useCallback(async (targetApp, action) => {
          if (!targetApp) return;
          store.setUi({ contextMenu: null });
          try {
            if (action === 'clear') {
              paneRefMap.current.get(targetApp.id)?.clearLocal?.();
            }
            const res = await fetch(`${API}/terminal/action`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ appId: targetApp.id, action }),
            });
            const data = await res.json().catch(() => ({ ok: false }));
            if (!data.ok) {
              showToast(data.message || '终端操作失败', 'error');
            } else if (action === 'restart') {
              showToast(`${targetApp.name} 已重启`, 'info');
              setTimeout(() => paneRefMap.current.get(targetApp.id)?.focus?.(), 150);
            } else if (action === 'interrupt') {
              showToast('已发送 Ctrl+C 中断信号', 'info');
            }
          } catch (err) {
            showToast(`终端操作失败：${err?.message || '网络异常'}`, 'error');
          }
        }, [showToast, store]);

        const handleRestartLocalApp = useCallback(async (targetApp) => {
          if (!targetApp || restartingIds[targetApp.id]) return;
          if (targetApp.kind === 'terminal') {
            await handleTerminalAction(targetApp, 'restart');
            return;
          }
          setRestartingIds((cur) => ({ ...cur, [targetApp.id]: true }));
          store.setUi({ contextMenu: null });
          try {
            const res = await fetch(`${API}/restart`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ appId: targetApp.id }),
            });
            const data = await res.json().catch(() => ({ ok: false, message: '服务重启返回异常' }));
            if (data.ok) {
              showToast(data.message || `${targetApp.name} 已重启就绪`, 'info');
              const preservedUrl = metaById[targetApp.id]?.url
                || store.getState().snapshot?.visitState?.[targetApp.id]?.lastUrl
                || data.url
                || targetApp.url;
              setTimeout(() => {
                const pane = paneRefMap.current.get(targetApp.id);
                if (pane && typeof pane.loadURL === 'function') pane.loadURL(preservedUrl);
                else if (pane && typeof pane.reload === 'function') pane.reload();
              }, 220);
            } else {
              showToast(data.message || '重启失败', 'error');
              if (data.code === 'missing-cmd') {
                store.setUi({ modalApp: { mode: 'edit', app: targetApp } });
              }
            }
          } catch (err) {
            showToast(`重启失败：${err?.message || '网络异常'}`, 'error');
          } finally {
            setRestartingIds((cur) => {
              const next = { ...cur };
              delete next[targetApp.id];
              return next;
            });
          }
        }, [handleTerminalAction, metaById, restartingIds, showToast, store]);

        // Dismiss popover / action panel / context menu on outside click, window blur (including <webview> focus), or Escape
        useEffect(() => {
          const onKey = (ev) => {
            if (ev.key === 'Escape') {
              if (ui.modalApp || ui.popoverOpen || ui.activePanelPopover || ui.contextMenu) {
                store.setUi({ modalApp: null, popoverOpen: false, activePanelPopover: null, contextMenu: null });
              }
            }
          };
          const onBlur = () => {
            if (!ui.popoverOpen && !ui.contextMenu && !ui.activePanelPopover) return;
            const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
            const focusInsidePanelPopover = Boolean(
              ui.activePanelPopover
              && activeEl
              && typeof activeEl.closest === 'function'
              && activeEl.closest('.dockbar-panel-popover'),
            );
            const patch = {};
            if (ui.popoverOpen) patch.popoverOpen = false;
            if (ui.contextMenu) patch.contextMenu = null;
            if (ui.activePanelPopover && !focusInsidePanelPopover) patch.activePanelPopover = null;
            if (Object.keys(patch).length > 0) store.setUi(patch);
          };
          const onDocPointerDown = (ev) => {
            const target = ev.target;
            if (ui.contextMenu && !(target && target.closest && target.closest('.dockbar-ctxmenu'))) {
              store.setUi({ contextMenu: null });
            }
            if (ui.popoverOpen) {
              const insidePopover = target && target.closest && target.closest('.dockbar-popover');
              const onBell = target && target.closest && target.closest('[data-dockbar-bell]');
              if (!insidePopover && !onBell) {
                store.setUi({ popoverOpen: false });
              }
            }
            if (ui.activePanelPopover) {
              const insidePanel = target && target.closest && target.closest('.dockbar-panel-popover');
              const onActBtn = target && target.closest && target.closest('[data-dockbar-action-btn]');
              if (!insidePanel && !onActBtn) {
                store.setUi({ activePanelPopover: null });
              }
            }
          };
          window.addEventListener('keydown', onKey);
          window.addEventListener('blur', onBlur);
          window.addEventListener('pointerdown', onDocPointerDown, true);
          return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('blur', onBlur);
            window.removeEventListener('pointerdown', onDocPointerDown, true);
          };
        }, [ui.modalApp, ui.popoverOpen, ui.activePanelPopover, ui.contextMenu, store]);

        async function handleDeleteApp(targetApp) {
          const nextApps = apps.filter((a) => a.id !== targetApp.id);
          await store.saveConfig({ apps: nextApps });
          store.closeMountedApp(targetApp.id);
          setMetaById((cur) => { if (!(targetApp.id in cur)) return cur; const n = { ...cur }; delete n[targetApp.id]; return n; });
          setTermMetaById((cur) => { if (!(targetApp.id in cur)) return cur; const n = { ...cur }; delete n[targetApp.id]; return n; });
          store.setUi({ modalApp: null, contextMenu: null });
        }

        async function handleDeleteWidget(targetWidget) {
          const nextWidgets = (snapshot.config?.widgets || []).filter((w) => w.id !== targetWidget.id);
          await store.saveConfig({ widgets: nextWidgets });
          store.setUi({ modalApp: null, contextMenu: null });
        }

        async function handleDeleteAction(targetAction) {
          const nextActions = (snapshot.config?.actions || []).filter((a) => a.id !== targetAction.id);
          await store.saveConfig({ actions: nextActions });
          store.setUi({ modalApp: null, contextMenu: null });
        }

        const prefs = snapshot.config?.notifications || {};
        const isDesktopWebview = Boolean(getDesktopBrowserBridge());
        const activeIsTerminal = activeApp?.kind === 'terminal';
        const activeAppStatus = activeApp ? (snapshot.appStatus?.[activeApp.id] || null) : null;
        const activeTermMeta = activeApp && activeIsTerminal ? (termMetaById[activeApp.id] || activeAppStatus || null) : null;
        const activeIsLocal = activeApp && !activeIsTerminal ? isLocalWebUrl(activeApp.url) : false;
        const activeIsOfflineLocal = activeIsLocal && activeAppStatus?.online === false;
        const activeIsRestarting = activeApp ? Boolean(restartingIds[activeApp.id]) : false;

        const stageRootRef = useRef(null);
        const isStageActive = Boolean(activeApp);

        useLayoutEffect(() => {
          syncInert(stageRootRef.current, !isStageActive);
        }, [isStageActive]);

        // Neutralize underlying #root -webkit-app-region:drag while web app stage is open
        // and pulse macOS Electron's data-window-drag-recall workaround (electron#32341).
        useEffect(() => {
          if (typeof document === 'undefined' || !document.documentElement) return undefined;
          if (isStageActive) {
            document.documentElement.dataset.dockbarStageActive = '1';
          } else {
            delete document.documentElement.dataset.dockbarStageActive;
          }
          pulseWindowDragRecall();
          return () => {
            if (document.documentElement) delete document.documentElement.dataset.dockbarStageActive;
            pulseWindowDragRecall();
          };
        }, [isStageActive]);

        const overlayContent = h(
          React.Fragment,
          null,
          // 1. Keep-Alive Multi-App Stage
          h(
            'div',
            {
              className: `dockbar-stage-root ${activeApp ? '' : 'is-hidden'}`,
              'data-dockbar': 'stage',
              ref: stageRootRef,
            },
            activeApp && (activeIsTerminal
              ? h(
                'div',
                { className: 'dockbar-stage-bar', 'data-window-drag': '1' },
                // Left: Terminal status badge
                h(
                  'div',
                  { className: 'dockbar-stage-left', 'data-window-drag-exclude': '1' },
                  h(
                    'span',
                    { className: 'dockbar-term-status' },
                    h('span', {
                      className: `dockbar-dot ${activeTermMeta?.busy ? 'is-green' : (activeTermMeta?.status === 'exited' || activeTermMeta?.status === 'error' ? '' : 'is-green')}`,
                      style: activeTermMeta?.busy
                        ? undefined
                        : (activeTermMeta?.status === 'exited' || activeTermMeta?.status === 'error'
                          ? { background: '#ef4444', animation: 'none' }
                          : { animation: 'none', opacity: 0.75 }),
                    }),
                    h('span', null, activeTermMeta?.busy
                      ? '运行中'
                      : (activeTermMeta?.status === 'exited'
                        ? '已退出'
                        : (activeTermMeta?.activity === 'awaiting-input' ? '待继续输入' : '终端就绪'))),
                  ),
                ),
                // Center: CWD + initCmd pill
                h(
                  'div',
                  { className: 'dockbar-stage-url-form', 'data-window-drag-exclude': '1' },
                  h(
                    'span',
                    { className: 'dockbar-term-pill', title: activeApp.cwd || '~' },
                    h(IconSvg, { name: 'terminal', size: 12 }),
                    h('span', null, activeApp.cwd || '~'),
                    activeApp.initCmd && h('span', { style: { opacity: 0.65 } }, `· ${activeApp.initCmd}`),
                  ),
                ),
                // Right: Terminal action capsule (^C / Clear / Restart / Settings)
                h(
                  'div',
                  { className: 'dockbar-stage-right', 'data-window-drag-exclude': '1' },
                  h(
                    'div',
                    { className: 'dockbar-stage-action-group' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn',
                        title: '发送中断信号 (Ctrl+C)',
                        onClick: () => void handleTerminalAction(activeApp, 'interrupt'),
                      },
                      h(IconSvg, { name: 'stop', size: 12 }),
                      h('span', null, '中断'),
                    ),
                    h('span', { className: 'dockbar-stage-action-sep' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn',
                        title: '重启终端会话',
                        onClick: () => void handleTerminalAction(activeApp, 'restart'),
                      },
                      h(IconSvg, { name: 'restart', size: 13 }),
                      h('span', null, '重启'),
                    ),
                    h('span', { className: 'dockbar-stage-action-sep' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '清屏',
                        onClick: () => void handleTerminalAction(activeApp, 'clear'),
                      },
                      h(IconSvg, { name: 'clear', size: 13 }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '终端设置',
                        onClick: () => store.setUi({ modalApp: { mode: 'edit', app: activeApp } }),
                      },
                      h(IconSvg, { name: 'settings', size: 13 }),
                    ),
                  ),
                ),
              )
              : h(
                'div',
                { className: 'dockbar-stage-bar', 'data-window-drag': '1' },
                // Left: crisp navigation controls
                h(
                  'div',
                  { className: 'dockbar-stage-left', 'data-window-drag-exclude': '1' },
                  isDesktopWebview && h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      disabled: !activeMeta?.canGoBack,
                      title: '后退',
                      onClick: () => paneRefMap.current.get(activeApp.id)?.goBack(),
                    },
                    h(IconSvg, { name: 'back', size: 15 }),
                  ),
                  isDesktopWebview && h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      disabled: !activeMeta?.canGoForward,
                      title: '前进',
                      onClick: () => paneRefMap.current.get(activeApp.id)?.goForward(),
                    },
                    h(IconSvg, { name: 'forward', size: 15 }),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      title: '刷新页面',
                      onClick: () => paneRefMap.current.get(activeApp.id)?.reload(),
                    },
                    h(IconSvg, { name: 'refresh', size: 13.5, className: activeMeta?.loading ? 'dockbar-spin' : '' }),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      title: `回到应用主页 (${activeApp.url})`,
                      onClick: () => {
                        store.resetVisit(activeApp.id);
                        paneRefMap.current.get(activeApp.id)?.loadURL(activeApp.url);
                      },
                    },
                    h(IconSvg, { name: 'home', size: 13.5 }),
                  ),
                ),

                // Center: calm centered Arc-style address pill
                h(
                  'form',
                  {
                    className: 'dockbar-stage-url-form',
                    'data-window-drag-exclude': '1',
                    onSubmit: (ev) => {
                      ev.preventDefault();
                      const raw = addressText.trim();
                      if (!raw) return;
                      const isLoopback = /^(localhost|127\.0\.0\.1|\[::1\]|\d+\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(raw);
                      const nextUrl = /^https?:\/\//i.test(raw) ? raw : `${isLoopback ? 'http' : 'https'}://${raw}`;
                      paneRefMap.current.get(activeApp.id)?.loadURL(nextUrl);
                      if (document.activeElement && typeof document.activeElement.blur === 'function') {
                        document.activeElement.blur();
                      }
                    },
                  },
                  h(
                    'div',
                    { className: 'dockbar-stage-url-wrap' },
                    h('span', {
                      className: `dockbar-stage-url-dot ${activeIsOfflineLocal ? 'is-offline' : (activeIsLocal ? 'is-local' : '')}`,
                      title: activeIsOfflineLocal ? '本地服务当前离线' : (activeIsLocal ? '本地 Web 服务在线' : '线上网页应用'),
                    }),
                    h('input', {
                      className: 'dockbar-stage-url-input',
                      value: addressText,
                      onChange: (ev) => setAddressText(ev.target.value),
                      onFocus: (ev) => ev.currentTarget.select(),
                      'aria-label': '应用地址',
                    }),
                  ),
                ),

                // Right: unified segmented action capsule (local -> Start/Restart; remote -> Sleep)
                h(
                  'div',
                  { className: 'dockbar-stage-right', 'data-window-drag-exclude': '1' },
                  h(
                    'div',
                    { className: 'dockbar-stage-action-group' },
                    activeIsLocal
                      ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'dockbar-stage-action-btn',
                          disabled: activeIsRestarting,
                          title: activeIsOfflineLocal ? '启动本地 Web 服务' : (activeApp.restartCmd ? `重启本地服务 (${activeApp.restartCmd})` : '重启本地 Web 服务'),
                          onClick: () => void handleRestartLocalApp(activeApp),
                        },
                        h(IconSvg, { name: 'restart', size: 13, className: activeIsRestarting ? 'dockbar-spin' : '' }),
                        h('span', null, activeIsRestarting ? '启动中…' : (activeIsOfflineLocal ? '启动服务' : '重启服务')),
                      )
                      : h(
                        'button',
                        {
                          type: 'button',
                          className: 'dockbar-stage-action-btn',
                          title: '释放该网页占用的内存',
                          onClick: () => {
                            store.closeMountedApp(activeApp.id);
                            showToast(`${activeApp.name} 页面已释放`, 'info');
                          },
                        },
                        h(IconSvg, { name: 'sleep', size: 13 }),
                        h('span', null, '释放'),
                      ),
                    h('span', { className: 'dockbar-stage-action-sep' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '在外部浏览器打开',
                        onClick: () => window.open(activeMeta?.url || activeApp.url, '_blank', 'noopener,noreferrer'),
                      },
                      h(IconSvg, { name: 'external', size: 13 }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '应用设置',
                        onClick: () => store.setUi({ modalApp: { mode: 'edit', app: activeApp } }),
                      },
                      h(IconSvg, { name: 'settings', size: 13 }),
                    ),
                  ),
                ),
                (activeMeta?.loading || activeIsRestarting) && h('div', { className: 'dockbar-stage-progress' }),
              )),
            h(
              'div',
              { className: 'dockbar-stage-body', 'data-window-drag-exclude': '1' },
              mountedApps.map((app) => (app.kind === 'terminal'
                ? h(TerminalStagePane, {
                  key: app.id,
                  appId: app.id,
                  appName: app.name,
                  active: activeApp?.id === app.id,
                  onAckTerminal,
                  onTermMeta,
                  paneRefMap,
                })
                : h(AppStagePane, {
                  key: app.id,
                  appId: app.id,
                  appName: app.name,
                  appUrl: app.url,
                  initialUrl: snapshot.visitState?.[app.id]?.lastUrl || app.url,
                  active: activeApp?.id === app.id,
                  onMetaChange,
                  onVisitChange,
                  paneRefMap,
                }))),
            ),
          ),

          // 2. Transparent outside-click mask (also catches clicks over <webview> / <iframe>)
          (ui.popoverOpen || ui.contextMenu || ui.activePanelPopover) && h('div', {
            className: 'dockbar-dismiss-mask',
            onPointerDown: (ev) => {
              ev.stopPropagation();
              store.setUi({ popoverOpen: false, contextMenu: null, activePanelPopover: null });
            },
          }),

          // 3. Focused Notification Center (only Pending + Unread shown together) & Collapsible Settings Popover
          ui.popoverOpen && (() => {
            const pendingItems = (snapshot.attention || []).filter((a) => a.kind === 'pending');
            const unreadNotifs = (snapshot.notifications || []).filter((n) => !n.read && n.kind !== 'pending');
            const totalActive = pendingItems.length + unreadNotifs.length;
            const muted = prefs.enabled === false;
            const srcMeta = (n) => {
              if (n.source === 'dsh') return { cls: 'src-dsh', label: '工作台' };
              if (n.source === 'terminal') {
                const a = apps.find((x) => x.id === n.appId);
                return { cls: 'src-terminal', label: a ? `终端 · ${a.name}` : '终端' };
              }
              if (n.source === 'local' || n.source === 'pi') {
                const a = apps.find((x) => x.id === n.appId);
                return { cls: 'src-local', label: a ? a.name : '本地应用' };
              }
              return { cls: 'src-other', label: '系统通知' };
            };
            const openNotification = (n) => {
              if (n.source === 'dsh' && n.sessionId) {
                store.openDshSession(n.sessionId);
                void store.ack({ notificationId: n.id, source: 'dsh', sessionId: n.sessionId });
              } else if (n.source === 'local' || n.source === 'pi') {
                store.handleAttentionClick({
                  source: 'local',
                  appId: n.appId || 'workbench',
                  sessionId: n.sessionId,
                  title: n.body || n.title,
                });
                void store.ack({ notificationId: n.id, source: 'local', appId: n.appId, sessionId: n.sessionId });
              } else if (n.source === 'terminal') {
                store.selectApp(n.appId || 'workbench');
                void store.ack({ source: 'terminal', appId: n.appId, sessionId: n.sessionId, notificationId: n.id });
              } else {
                void store.ack({ notificationId: n.id });
              }
              store.setUi({ popoverOpen: false });
            };

            return h(
              'div',
              { className: 'dockbar-popover', onPointerDown: (ev) => ev.stopPropagation(), onClick: (ev) => ev.stopPropagation() },
              h(
                'div',
                { className: 'dockbar-pop-head' },
                h(
                  'div',
                  { className: 'dockbar-pop-title-wrap' },
                  h('span', { className: 'dockbar-pop-title' }, '消息中心'),
                  totalActive > 0 && h(
                    'span',
                    { className: 'dockbar-pop-count' },
                    String(totalActive),
                  ),
                ),
                h(
                  'div',
                  { className: 'dockbar-pop-head-actions' },
                  h('button', {
                    type: 'button',
                    className: `dockbar-pop-icon-btn ${muted ? 'is-muted' : ''}`,
                    title: muted ? '已静音（点击恢复推送）' : '点击开启免打扰静音',
                    onClick: () => void store.saveConfig({ notifications: { enabled: muted } }),
                  }, h(IconSvg, { name: muted ? 'bellOff' : 'bell', size: 13 })),
                  unreadNotifs.length > 0 && h('button', {
                    type: 'button',
                    className: 'dockbar-stage-chip-btn',
                    title: '全部标记为已读',
                    onClick: () => void store.ack({ all: true }),
                  }, '全部已读'),
                  h('button', {
                    type: 'button',
                    className: `dockbar-pop-icon-btn ${notifSettingsOpen ? 'is-active' : ''}`,
                    title: '通知偏好设置',
                    onClick: () => setNotifSettingsOpen((v) => !v),
                  }, h(IconSvg, { name: 'settings', size: 13 })),
                ),
              ),
              h(
                'div',
                { className: 'dockbar-pop-list' },
                pendingItems.length > 0 && h('div', { className: 'dockbar-pop-section-label' }, h('span', null, `待处理 · ${pendingItems.length}`)),
                pendingItems.map((item) => h(
                  'button',
                  {
                    key: item.key,
                    type: 'button',
                    className: 'dockbar-pending-card',
                    onClick: () => {
                      store.handleAttentionClick(item);
                      store.setUi({ popoverOpen: false });
                    },
                  },
                  h(
                    'div',
                    { style: { minWidth: 0, flex: '1 1 auto' } },
                    h('div', { style: { fontSize: '12px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.title),
                    h(
                      'div',
                      { style: { fontSize: '11px', color: 'var(--dockbar-muted)', marginTop: '2px' } },
                      (item.subtitle && item.subtitle !== item.title)
                        ? `${item.subtitle} · ${item.badge || '等待确认'}`
                        : `工作台 · ${item.badge || '等待确认'}`,
                    ),
                  ),
                  h('span', { className: 'dockbar-pending-cta' }, '去处理 →'),
                )),
                unreadNotifs.length > 0 && pendingItems.length > 0 && h(
                  'div',
                  { className: 'dockbar-pop-section-label', style: { marginTop: '4px' } },
                  h('span', null, `未读 · ${unreadNotifs.length}`),
                ),
                unreadNotifs.map((n) => {
                  const meta = srcMeta(n);
                  return h(
                    'div',
                    { key: n.id, className: 'dockbar-notif-item is-unread' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-notif-row',
                        onClick: () => openNotification(n),
                      },
                      h(
                        'div',
                        { className: 'dockbar-notif-meta' },
                        h('span', { className: `dockbar-notif-src-dot ${meta.cls}` }),
                        h('span', { style: { fontWeight: 500 } }, meta.label),
                        h('span', null, '·'),
                        h('span', { title: formatTimeShort(n.ts) }, formatTimeRelative(n.ts)),
                        h('span', { className: 'dockbar-notif-unread-dot', style: { marginLeft: 'auto', marginRight: '18px' } }),
                      ),
                      h('div', {
                        style: {
                          fontSize: '12px',
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          paddingRight: '18px',
                        },
                      }, n.title),
                      n.body && h('div', {
                        style: {
                          fontSize: '11.5px',
                          color: 'var(--dockbar-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        },
                      }, n.body),
                    ),
                    h('button', {
                      type: 'button',
                      className: 'dockbar-notif-dismiss',
                      title: '标记已读并移除',
                      onClick: (ev) => {
                        ev.stopPropagation();
                        void store.ack({ notificationId: n.id, dismiss: true });
                      },
                    }, h(IconSvg, { name: 'x', size: 11 })),
                  );
                }),
                totalActive === 0 && h(
                  'div',
                  { className: 'dockbar-pop-empty' },
                  h(IconSvg, { name: 'check', size: 18 }),
                  h('span', null, '暂无待处理或未读消息'),
                ),
              ),
              notifSettingsOpen && h(
                'div',
                { className: 'dockbar-pop-settings' },
                [
                  ['enabled', '桌面系统通知推送'],
                  ['backgroundOnly', '仅后台 / 非当前视图时弹窗'],
                  ['showLocalSessions', '监听本地 Web 应用会话状态'],
                  ['showSystemMem', '底栏显示本机内存与存储'],
                ].map(([key, label]) => h(
                  'div',
                  { key, className: 'dockbar-toggle-row' },
                  h('span', null, label),
                  h('button', {
                    type: 'button',
                    role: 'switch',
                    'aria-checked': Boolean(prefs[key]),
                    className: `dockbar-switch ${prefs[key] ? 'is-on' : ''}`,
                    onClick: () => void store.saveConfig({ notifications: { [key]: !prefs[key] } }),
                  }),
                )),
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' } },
                  h('span', { style: { fontSize: '11px', color: 'var(--dockbar-muted)' } }, isDesktopWebview ? '桌面端保活舞台' : '浏览器模式'),
                  h('button', {
                    type: 'button',
                    className: 'dockbar-stage-chip-btn',
                    onClick: () => store.maybeShowSystemNotification({
                      id: `test-${Date.now()}`,
                      title: '工作台 · 测试通知',
                      body: '系统通知通路正常，后台任务完成时会自动提醒。',
                    }, true),
                  }, '发送测试通知'),
                ),
              ),
              h(
                'div',
                { className: 'dockbar-pop-foot' },
                h(
                  'span',
                  { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, ui.shortcuts?.workbench || '⌘1'), '工作台'),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, ui.shortcuts?.toggleLast || '⌘⇧1'), '往返'),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, `${ui.shortcuts?.prevApp || '⌘⌥['}/${ui.shortcuts?.nextApp?.slice(-1) || ']'}`), '切换'),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, ui.shortcuts?.notifications || '⌘⌥N'), '消息'),
                ),
                h('span', null, muted ? '已静音' : '可在设置中改键'),
              ),
            );
          })(),

          // 4. Unified Right-click Context Menu (app | widget | action), anchored above Dockbar so it never clips
          ui.contextMenu && (() => {
            const wList = snapshot.config?.widgets || [];
            const leftRefs = getLeftItems(snapshot.config).map((e) => e.ref);
            const wIdx = ui.contextMenu.widget ? wList.findIndex((x) => x.id === ui.contextMenu.widget.id) : -1;
            const actionRef = ui.contextMenu.action ? (ui.contextMenu.leftRef || `action:${ui.contextMenu.action.id}`) : '';
            const appRef = ui.contextMenu.app ? (ui.contextMenu.leftRef || `app:${ui.contextMenu.app.id}`) : '';
            const aIdx = actionRef ? leftRefs.indexOf(actionRef) : -1;
            const appIdx = appRef ? leftRefs.indexOf(appRef) : -1;
            return h(
              'div',
              {
                className: 'dockbar-ctxmenu',
                style: { left: `${ui.contextMenu.x}px`, bottom: `${DOCK_HEIGHT + 8}px` },
                onPointerDown: (ev) => ev.stopPropagation(),
                onClick: (ev) => ev.stopPropagation(),
              },
              ui.contextMenu.kind === 'widget' && ui.contextMenu.widget && h(
                React.Fragment,
                null,
                ui.contextMenu.widget.source !== 'manual' && h('button', {
                  type: 'button',
                  onClick: () => {
                    const w = ui.contextMenu.widget;
                    store.setUi({ contextMenu: null });
                    void apiJson('POST', '/widget/refresh', { id: w.id }).then(() => showToast(`${w.name} 已刷新`, 'info'));
                  },
                }, '立即刷新'),
                h('button', {
                  type: 'button',
                  onClick: () => {
                    const w = ui.contextMenu.widget;
                    store.setUi({ modalApp: { mode: 'edit', widget: w }, contextMenu: null });
                  },
                }, '编辑指标'),
                wList.length > 1 && h('button', {
                  type: 'button',
                  disabled: wIdx <= 0,
                  onClick: () => {
                    store.moveListItem('widgets', ui.contextMenu.widget.id, -1);
                    store.setUi({ contextMenu: null });
                  },
                }, '← 向左移动'),
                wList.length > 1 && h('button', {
                  type: 'button',
                  disabled: wIdx < 0 || wIdx >= wList.length - 1,
                  onClick: () => {
                    store.moveListItem('widgets', ui.contextMenu.widget.id, 1);
                    store.setUi({ contextMenu: null });
                  },
                }, '向右移动 →'),
                h('div', { className: 'dockbar-ctxmenu-sep' }),
                h('button', {
                  type: 'button',
                  className: 'is-danger',
                  onClick: () => void handleDeleteWidget(ui.contextMenu.widget),
                }, '移除指标'),
              ),
              ui.contextMenu.kind === 'action' && ui.contextMenu.action && h(
                React.Fragment,
                null,
                h('button', {
                  type: 'button',
                  onClick: () => {
                    const a = ui.contextMenu.action;
                    store.setUi({ modalApp: { mode: 'edit', action: a }, contextMenu: null });
                  },
                }, '编辑按钮'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: aIdx <= 0,
                  onClick: () => {
                    store.moveListItem('left', actionRef, -1);
                    store.setUi({ contextMenu: null });
                  },
                }, '← 向左移动'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: aIdx < 0 || aIdx >= leftRefs.length - 1,
                  onClick: () => {
                    store.moveListItem('left', actionRef, 1);
                    store.setUi({ contextMenu: null });
                  },
                }, '向右移动 →'),
                h('div', { className: 'dockbar-ctxmenu-sep' }),
                h('button', {
                  type: 'button',
                  className: 'is-danger',
                  onClick: () => void handleDeleteAction(ui.contextMenu.action),
                }, '移除按钮'),
              ),
              (!ui.contextMenu.kind || ui.contextMenu.kind === 'app') && ui.contextMenu.app && h(
                React.Fragment,
                null,
                h('button', {
                  type: 'button',
                  onClick: () => {
                    const target = ui.contextMenu.app;
                    store.setUi({ modalApp: { mode: 'edit', app: target }, contextMenu: null });
                  },
                }, ui.contextMenu.app.kind === 'terminal' ? '编辑终端' : '编辑应用'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: appIdx <= 0,
                  onClick: () => {
                    store.moveListItem('left', appRef, -1);
                    store.setUi({ contextMenu: null });
                  },
                }, '← 向左移动'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: appIdx < 0 || appIdx >= leftRefs.length - 1,
                  onClick: () => {
                    store.moveListItem('left', appRef, 1);
                    store.setUi({ contextMenu: null });
                  },
                }, '向右移动 →'),
                ui.contextMenu.app.kind !== 'terminal' && h('button', {
                  type: 'button',
                  onClick: () => {
                    const target = ui.contextMenu.app;
                    store.selectApp(target.id);
                    setTimeout(() => paneRefMap.current.get(target.id)?.reload?.(), 80);
                  },
                }, '刷新页面'),
                ui.contextMenu.app.kind === 'terminal'
                  ? h('button', {
                    type: 'button',
                    onClick: () => void handleTerminalAction(ui.contextMenu.app, 'restart'),
                  }, '重启终端')
                  : (isLocalWebUrl(ui.contextMenu.app.url)
                    ? h('button', {
                      type: 'button',
                      disabled: Boolean(restartingIds[ui.contextMenu.app.id]),
                      onClick: () => void handleRestartLocalApp(ui.contextMenu.app),
                    }, restartingIds[ui.contextMenu.app.id] ? '正在重启服务…' : '重启本地服务')
                    : (ui.mountedAppIds.includes(ui.contextMenu.app.id) && h('button', {
                      type: 'button',
                      onClick: () => {
                        const target = ui.contextMenu.app;
                        store.closeMountedApp(target.id);
                        showToast(`${target.name} 页面已释放`, 'info');
                      },
                    }, '释放页面'))),
                ui.contextMenu.app.kind !== 'terminal' && h('button', {
                  type: 'button',
                  onClick: () => {
                    const target = ui.contextMenu.app;
                    window.open(target.url, '_blank', 'noopener,noreferrer');
                    store.setUi({ contextMenu: null });
                  },
                }, '在外部浏览器打开 ↗'),
                h('div', { className: 'dockbar-ctxmenu-sep' }),
                h('button', {
                  type: 'button',
                  className: 'is-danger',
                  onClick: () => void handleDeleteApp(ui.contextMenu.app),
                }, '从底栏移除'),
              ),
            );
          })(),

          // 4b. Floating Action Panel Popover (anchored above bottom bar button)
          ui.activePanelPopover && h(DockActionPanelPopover, {
            key: ui.activePanelPopover.actionId,
            panel: ui.activePanelPopover,
            onClose: () => store.setUi({ activePanelPopover: null }),
          }),

          // 5. Unified 5-Category Add / Edit Modal (isolated from Stage renders)
          ui.modalApp && h(DockModal, {
            store,
            modalApp: ui.modalApp,
            snapshot,
            apps,
            showToast,
            onDeleteApp: handleDeleteApp,
            onDeleteWidget: handleDeleteWidget,
            onDeleteAction: handleDeleteAction,
            onAppUrlChanged: (appId, newUrl) => paneRefMap.current.get(appId)?.loadURL?.(newUrl),
          }),

          // 6. Subtle floating toast
          toast && h(
            'div',
            { className: `dockbar-toast ${toast.tone === 'error' ? 'is-error' : ''}`, role: 'status' },
            h('span', null, toast.text),
          ),
        );

        if (createPortal && typeof document !== 'undefined' && document.body) {
          return createPortal(overlayContent, document.body);
        }
        return overlayContent;
      }
