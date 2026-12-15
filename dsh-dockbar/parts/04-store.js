      function isActionSwitchKind(act) {
        if (!act) return false;
        const t = act.target || {};
        return t.type === 'http-toggle' || (t.type === 'dsh-nav' && t.route === 'toggle-sidebar') || act.kind === 'toggle';
      }

      function isActionPanelKind(act) {
        if (!act) return false;
        const t = act.target || {};
        if (t.type === 'panel-popover' || act.kind === 'panel') return true;
        if (t.type === 'dsh-nav' && t.route !== 'new-session' && t.route !== 'toggle-sidebar') return true;
        return false;
      }

      function matchLabelLoose(actual, expected) {
        const a = String(actual || '').trim().toLowerCase();
        const b = String(expected || '').trim().toLowerCase();
        if (!a || !b) return false;
        return a === b || a.includes(b) || b.includes(a);
      }

      function isActionActive(act, ui, snapshot) {
        if (!act) return false;
        const t = act.target || {};
        if (t.type === 'http-toggle') {
          return Boolean(snapshot?.actionStates?.[act.id]?.active);
        }
        if (t.type === 'panel-popover') {
          return ui?.activePanelPopover?.actionId === act.id;
        }
        if (t.type === 'open-app') {
          return ui?.activeAppId === (t.appId || 'workbench');
        }
        if (t.type === 'dsh-nav') {
          const onWorkbench = (ui?.activeAppId || 'workbench') === 'workbench';
          const sf = ui?.surface || {};
          if (!onWorkbench) return false;
          const route = String(t.route || 'plugins');
          if (route === 'main-panel') {
            return Boolean(t.panelId && sf.activePanelId === t.panelId);
          }
          if (route === 'right-tab') {
            if (sf.rightExpanded && t.tabId && (sf.rightTabKind === t.tabId || sf.rightTabId === t.tabId)) return true;
            if (t.selector && sf.slotOpenMap?.[t.selector]) return true;
            if (t.fallbackPanelId && sf.activePanelId === t.fallbackPanelId) return true;
            return false;
          }
          if (route === 'settings') {
            if (!sf.settingsOpen) return false;
            if (!t.sectionId && !t.sectionLabel) return true;
            if (t.sectionId && sf.settingsSectionId === t.sectionId) return true;
            if (t.sectionLabel && matchLabelLoose(sf.settingsSectionLabel, t.sectionLabel)) return true;
            return !sf.settingsSectionId && !sf.settingsSectionLabel;
          }
          if (route === 'plugins') {
            return sf.activePanelId === 'plugins' && !sf.pluginBundle;
          }
          if (route === 'plugin-tab') {
            return sf.activePanelId === 'plugins' && matchLabelLoose(sf.pluginTab, t.tabLabel || t.tabId);
          }
          if (route === 'plugin-bundle') {
            return sf.activePanelId === 'plugins' && Boolean(t.bundleName && sf.pluginBundle === t.bundleName);
          }
          if (route === 'toggle-sidebar') {
            return sf.sidebarOpen !== false;
          }
          if (route === 'slot-toggle') {
            return Boolean(t.selector && sf.slotOpenMap?.[t.selector]);
          }
        }
        return false;
      }

      function isWindowActivelyVisible() {
        if (typeof document === 'undefined') return true;
        if (document.hidden) return false;
        if (typeof document.hasFocus === 'function' && document.hasFocus()) return true;
        return document.activeElement?.tagName === 'WEBVIEW';
      }

      function extractSessionIdFromUrl(rawUrl) {
        const s = String(rawUrl || '').trim();
        if (!s) return '';
        try {
          const u = new URL(s);
          return String(u.searchParams.get('session') || u.searchParams.get('sessionId') || u.searchParams.get('sid') || '').trim();
        } catch {
          return '';
        }
      }

      function createDockStore(ctx) {
        const clientId = `c-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
        let snapshot = {
          ts: 0,
          config: {
            version: 2,
            apps: [],
            widgets: [],
            actions: [],
            notifications: {
              enabled: true,
              backgroundOnly: true,
              showLocalSessions: true,
              showSystemMem: false,
            },
          },
          summary: {
            dshRunning: 0,
            dshAttention: 0,
            pendingCount: 0,
            localRunning: 0,
            localUnread: 0,
            terminalBusy: 0,
            terminalUnread: 0,
            totalAttention: 0,
            unreadNotifications: 0,
          },
          appStatus: {},
          widgets: [],
          actionStates: {},
          runtimeActions: [],
          catalog: { profileName: '', installedPlugins: [], suggestedActions: [], suggestedWidgets: [] },
          visitState: (() => {
            try {
              const raw = typeof localStorage !== 'undefined' ? localStorage.getItem('dockbar:visit-state') : null;
              return raw ? JSON.parse(raw) : {};
            } catch {
              return {};
            }
          })(),
          attention: [],
          dshSessions: [],
          localSessions: [],
          telemetry: null,
          notifications: [],
        };

        function loadSessionUiState() {
          try {
            if (typeof sessionStorage === 'undefined') return null;
            const raw = sessionStorage.getItem('dockbar:session-ui');
            if (!raw) return null;
            const parsed = JSON.parse(raw);
            if (!parsed || typeof parsed !== 'object') return null;
            const activeAppId = typeof parsed.activeAppId === 'string' && parsed.activeAppId ? parsed.activeAppId : 'workbench';
            const lastAppId = typeof parsed.lastAppId === 'string' ? parsed.lastAppId : '';
            // Only eagerly remount the currently active app after soft reload (⌘R);
            // inactive apps stay lazy and restore their persisted lastUrl + Electron session on click.
            const mountedAppIds = activeAppId !== 'workbench' ? [activeAppId] : [];
            return { activeAppId, lastAppId, mountedAppIds };
          } catch {
            return null;
          }
        }

        function saveSessionUiState(nextUi) {
          try {
            if (typeof sessionStorage === 'undefined' || !nextUi) return;
            sessionStorage.setItem('dockbar:session-ui', JSON.stringify({
              activeAppId: nextUi.activeAppId || 'workbench',
              lastAppId: nextUi.lastAppId || '',
            }));
          } catch { /* ignore */ }
        }

        const restoredSessionUi = loadSessionUiState();
        let configHydrated = false;

        let ui = {
          activeAppId: restoredSessionUi?.activeAppId || 'workbench',
          lastAppId: restoredSessionUi?.lastAppId || '',
          mountedAppIds: restoredSessionUi?.mountedAppIds || [],
          popoverOpen: false,
          activePanelPopover: null, // null | { actionId, title, panelMode, url, command, cwd, width, height, anchorX }
          modalApp: null, // null | { mode: 'add' | 'edit', category?: ..., app?, widget?, action? }
          contextMenu: null, // null | { x, kind: 'app' | 'widget' | 'action', app?, widget?, action? }
          shortcuts: defaultShortcutLabels(),
          liveCatalogActions: [],
          surface: {
            activePanelId: null,
            rightExpanded: false,
            rightTabKind: '',
            rightTabId: '',
            settingsOpen: false,
            settingsSectionId: '',
            settingsSectionLabel: '',
            pluginTab: '',
            pluginBundle: '',
            sidebarOpen: true,
            slotOpenMap: {},
          },
        };

        const listeners = new Set();
        const uiCommandListeners = new Set();
        const firedNotifIds = new Set();

        function notifyListeners() {
          for (const fn of listeners) {
            try { fn(); } catch { /* ignore */ }
          }
        }

        function emitUiCommand(cmd) {
          if (!cmd || typeof cmd !== 'object') return;
          for (const fn of uiCommandListeners) {
            try { fn(cmd); } catch { /* ignore */ }
          }
        }

        const visitTimers = new Map();
        const inFlightVisits = new Map(); // appId -> seq

        function setSnapshot(next) {
          if (!next || typeof next !== 'object') return;
          let mergedVisit = snapshot.visitState;
          if (next.visitState && typeof next.visitState === 'object') {
            // Host visitState is authoritative (so resets & deleted apps don't resurrect);
            // preserve both debounced and in-flight local updates until confirmed by host.
            mergedVisit = { ...next.visitState };
            for (const pendingAppId of new Set([...visitTimers.keys(), ...inFlightVisits.keys()])) {
              if (snapshot.visitState?.[pendingAppId]) {
                mergedVisit[pendingAppId] = snapshot.visitState[pendingAppId];
              }
            }
          }
          snapshot = {
            ...snapshot,
            ...next,
            config: next.config || snapshot.config,
            summary: next.summary || snapshot.summary,
            appStatus: next.appStatus || snapshot.appStatus,
            widgets: Array.isArray(next.widgets) ? next.widgets : snapshot.widgets,
            actionStates: next.actionStates || snapshot.actionStates,
            runtimeActions: Array.isArray(next.runtimeActions) ? next.runtimeActions : snapshot.runtimeActions,
            catalog: next.catalog && typeof next.catalog === 'object' ? next.catalog : snapshot.catalog,
            visitState: mergedVisit || {},
            attention: Array.isArray(next.attention) ? next.attention : snapshot.attention,
            notifications: Array.isArray(next.notifications) ? next.notifications : snapshot.notifications,
          };
          try {
            if (typeof localStorage !== 'undefined' && snapshot.visitState) {
              localStorage.setItem('dockbar:visit-state', JSON.stringify(snapshot.visitState));
            }
          } catch { /* ignore */ }
          if (Array.isArray(next.config?.apps)) {
            configHydrated = true;
          }
          // Only prune active/mounted apps after real config has hydrated from host
          if (configHydrated) {
            const appIds = new Set((snapshot.config?.apps || []).map((a) => a.id));
            let uiChanged = false;
            let nextActive = ui.activeAppId;
            let nextLast = ui.lastAppId;
            if (nextActive !== 'workbench' && !appIds.has(nextActive)) {
              nextActive = 'workbench';
              uiChanged = true;
            }
            if (nextLast && !appIds.has(nextLast)) {
              nextLast = '';
              uiChanged = true;
            }
            const nextMounted = ui.mountedAppIds.filter((id) => appIds.has(id));
            if (nextMounted.length !== ui.mountedAppIds.length) {
              uiChanged = true;
            }
            if (uiChanged) {
              ui = {
                ...ui,
                activeAppId: nextActive,
                lastAppId: nextLast,
                mountedAppIds: nextMounted,
              };
              saveSessionUiState(ui);
            }
          }
          notifyListeners();
        }

        function recordVisit(appId, url, title, { immediate = false, beacon = false } = {}) {
          if (!appId || !url || typeof url !== 'string' || !/^https?:\/\//i.test(url)) return;
          const prev = snapshot.visitState?.[appId];
          const urlChanged = !prev || prev.lastUrl !== url;
          const titleChanged = Boolean(title && prev?.lastTitle !== title);
          const hasPendingFlush = visitTimers.has(appId);
          if (!urlChanged && !titleChanged && !(immediate && hasPendingFlush)) return;
          const nextEntry = { lastUrl: url, lastTitle: title || prev?.lastTitle || '', updatedAt: Date.now() };
          snapshot = {
            ...snapshot,
            visitState: { ...(snapshot.visitState || {}), [appId]: nextEntry },
          };
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('dockbar:visit-state', JSON.stringify(snapshot.visitState));
            }
          } catch { /* ignore */ }

          const isActiveApp = ui.activeAppId === appId;
          const nextSid = extractSessionIdFromUrl(url);
          const prevSid = extractSessionIdFromUrl(prev?.lastUrl || '');
          const sidChanged = Boolean(nextSid && nextSid !== prevSid);
          const hasUnreadForSid = isActiveApp && Boolean(nextSid) && (
            (snapshot.attention || []).some((a) => (a.source === 'local' || a.source === 'pi') && a.appId === appId && a.sessionId === nextSid)
            || (snapshot.notifications || []).some((n) => !n.read && (n.source === 'local' || n.source === 'pi') && n.appId === appId && n.sessionId === nextSid)
          );

          const flush = () => {
            visitTimers.delete(appId);
            const payload = JSON.stringify({
              appId,
              url,
              title: nextEntry.lastTitle,
              clientId,
              active: ui.activeAppId === appId,
              visible: isWindowActivelyVisible(),
            });
            if (beacon && typeof navigator !== 'undefined' && typeof navigator.sendBeacon === 'function') {
              try {
                const blob = new Blob([payload], { type: 'application/json' });
                if (navigator.sendBeacon(`${API}/visit`, blob)) return;
              } catch { /* fall through to keepalive fetch */ }
            }
            const seq = (inFlightVisits.get(appId) || 0) + 1;
            inFlightVisits.set(appId, seq);
            void fetch(`${API}/visit`, {
              method: 'POST',
              credentials: 'include',
              keepalive: true,
              headers: { 'content-type': 'application/json' },
              body: payload,
            }).catch(() => {}).finally(() => {
              if (inFlightVisits.get(appId) === seq) {
                inFlightVisits.delete(appId);
              }
            });
          };
          if (visitTimers.has(appId)) {
            clearTimeout(visitTimers.get(appId));
            visitTimers.delete(appId);
          }
          if (immediate || (isActiveApp && (sidChanged || hasUnreadForSid))) flush();
          else visitTimers.set(appId, setTimeout(flush, 250));
        }

        function resetVisit(appId) {
          if (!appId) return;
          if (visitTimers.has(appId)) {
            clearTimeout(visitTimers.get(appId));
            visitTimers.delete(appId);
          }
          inFlightVisits.delete(appId);
          const nextMap = { ...(snapshot.visitState || {}) };
          delete nextMap[appId];
          snapshot = { ...snapshot, visitState: nextMap };
          try {
            if (typeof localStorage !== 'undefined') {
              localStorage.setItem('dockbar:visit-state', JSON.stringify(nextMap));
            }
          } catch { /* ignore */ }
          notifyListeners();
          void fetch(`${API}/visit`, {
            method: 'POST',
            credentials: 'include',
            headers: { 'content-type': 'application/json' },
            body: JSON.stringify({ appId, reset: true }),
          }).catch(() => {});
        }

        function setUi(patch) {
          const prevActive = ui.activeAppId;
          const prevLast = ui.lastAppId;
          ui = { ...ui, ...(typeof patch === 'function' ? patch(ui) : patch) };
          if (ui.activeAppId !== prevActive || ui.lastAppId !== prevLast) {
            saveSessionUiState(ui);
          }
          notifyListeners();
        }

        function selectApp(appId) {
          const target = appId || 'workbench';
          const prevActive = ui.activeAppId;
          const nextLastAppId = target !== 'workbench'
            ? target
            : (prevActive && prevActive !== 'workbench' ? prevActive : ui.lastAppId);
          const mounted = target !== 'workbench' && !ui.mountedAppIds.includes(target)
            ? [...ui.mountedAppIds, target]
            : ui.mountedAppIds;
          // Immediately reclaim native Chromium focus from any active <webview> guest back to the host
          // renderer so Electron's shortcutsInput preload guard never sees a stale activeElement.
          if (typeof document !== 'undefined') {
            try {
              const activeEl = document.activeElement;
              if (activeEl && activeEl.tagName === 'WEBVIEW' && typeof activeEl.blur === 'function') {
                activeEl.blur();
              }
            } catch { /* ignore */ }
            focusHostSurface(target === 'workbench');
          }
          setUi({
            activeAppId: target,
            lastAppId: nextLastAppId,
            mountedAppIds: mounted,
            popoverOpen: false,
            activePanelPopover: null,
            contextMenu: null,
          });
          if (target === 'workbench') {
            setTimeout(() => {
              if (ui.activeAppId === 'workbench') focusHostSurface(true);
            }, 40);
          } else {
            // Viewing an app directly via Dockbar / shortcut clears its unread badges across
            // the dockbar button, attention strip, bell counter, and Notification Center.
            const hasUnreadAttention = (snapshot.attention || []).some((a) => a.appId === target && a.kind !== 'pending');
            const hasUnreadNotif = (snapshot.notifications || []).some((n) => !n.read && n.kind !== 'pending' && n.appId === target);
            if (hasUnreadAttention || hasUnreadNotif) {
              void ack({ appId: target });
            }
          }
        }

        function toggleWorkbench() {
          if (ui.activeAppId !== 'workbench') {
            selectApp('workbench');
            return;
          }
          const orderedApps = getLeftItems(snapshot.config)
            .filter((e) => e.kind === 'app')
            .map((e) => e.item);
          const candidate = orderedApps.find((a) => a.id === ui.lastAppId) || orderedApps[0];
          if (candidate) {
            selectApp(candidate.id);
          }
        }

        function togglePopover() {
          setUi((cur) => ({
            ...cur,
            popoverOpen: !cur.popoverOpen,
            activePanelPopover: null,
            contextMenu: null,
          }));
        }

        function updateSurface(patch) {
          if (!patch || typeof patch !== 'object') return;
          const prev = ui.surface || {};
          let changed = false;
          for (const [k, v] of Object.entries(patch)) {
            if (k === 'slotOpenMap') {
              if (JSON.stringify(prev.slotOpenMap || {}) !== JSON.stringify(v || {})) changed = true;
            } else if (prev[k] !== v) {
              changed = true;
            }
          }
          if (!changed) return;
          ui = { ...ui, surface: { ...prev, ...patch } };
          notifyListeners();
        }

        function togglePanelPopover(spec) {
          if (!spec || !spec.actionId) {
            setUi({ activePanelPopover: null });
            return;
          }
          setUi((cur) => {
            if (cur.activePanelPopover?.actionId === spec.actionId) {
              return { ...cur, activePanelPopover: null, contextMenu: null };
            }
            return {
              ...cur,
              popoverOpen: false,
              contextMenu: null,
              activePanelPopover: {
                actionId: spec.actionId,
                title: spec.title || '插件面板',
                panelMode: spec.panelMode || 'web',
                url: spec.url || '',
                command: spec.command || '',
                cwd: spec.cwd || '',
                width: Number(spec.width) || (spec.panelMode === 'web' ? 460 : 360),
                height: Number(spec.height) || (spec.panelMode === 'web' ? 500 : 340),
                anchorX: Number.isFinite(Number(spec.anchorX)) ? Number(spec.anchorX) : null,
              },
            };
          });
        }

        function resolveActionAnchorX(actionId, explicitAnchorX) {
          if (Number.isFinite(Number(explicitAnchorX))) return Number(explicitAnchorX);
          if (typeof document === 'undefined' || !actionId) return null;
          try {
            const buttons = document.querySelectorAll('[data-dockbar-action-btn]');
            for (const btn of buttons) {
              if (btn.getAttribute('data-dockbar-action-btn') === actionId) {
                const rect = btn.getBoundingClientRect();
                if (rect && rect.width > 0) return rect.left + rect.width / 2;
              }
            }
          } catch { /* ignore */ }
          return null;
        }

        function triggerAction(actionId, opts = {}) {
          if (!actionId) return;
          const anchorX = resolveActionAnchorX(actionId, opts?.anchorX);
          const cfgAct = (snapshot.config?.actions || []).find((a) => a.id === actionId);
          // Execute pure-client panel/nav toggles immediately (0ms lag + exact anchorX positioning)
          if (cfgAct?.target?.type === 'panel-popover') {
            const t = cfgAct.target;
            togglePanelPopover({
              actionId: cfgAct.id,
              title: t.title || cfgAct.name,
              panelMode: t.panelMode || 'web',
              url: t.url || '',
              command: t.command || '',
              cwd: t.cwd || '',
              width: t.width,
              height: t.height,
              anchorX,
            });
            return;
          }
          if (cfgAct?.target?.type === 'dsh-nav') {
            const t = cfgAct.target;
            emitUiCommand({
              type: 'dsh_nav',
              actionId: cfgAct.id,
              route: t.route || 'plugins',
              tabId: t.tabId || '',
              tabLabel: t.tabLabel || '',
              bundleName: t.bundleName || '',
              panelId: t.panelId || '',
              sectionId: t.sectionId || '',
              sectionLabel: t.sectionLabel || '',
              selector: t.selector || '',
              fallbackPanelId: t.fallbackPanelId || '',
              toggle: t.toggle !== false,
            });
            return;
          }
          if (cfgAct?.target?.type === 'open-app') {
            selectApp(cfgAct.target.appId || 'workbench');
            return;
          }
          void apiJson('POST', '/action/trigger', { actionId }).then((res) => {
            if (res?.uiCommand) {
              if (res.uiCommand.type === 'toggle_panel_popover' && anchorX !== null) {
                emitUiCommand({ ...res.uiCommand, anchorX });
              } else {
                emitUiCommand(res.uiCommand);
              }
            } else if (res?.message) {
              emitUiCommand({ type: 'toast', text: res.message, tone: res.ok ? 'info' : 'error' });
            }
          }).catch((err) => {
            emitUiCommand({ type: 'toast', text: `执行失败：${err?.message || '网络异常'}`, tone: 'error' });
          });
        }

        function activateLeftItem(index0) {
          const entry = getLeftItems(snapshot.config)[index0];
          if (!entry) return false;
          if (entry.kind === 'action') {
            triggerAction(entry.item.id);
          } else {
            selectApp(entry.item.id);
          }
          return true;
        }

        function stepApp(delta) {
          const orderedApps = getLeftItems(snapshot.config)
            .filter((e) => e.kind === 'app')
            .map((e) => e.item.id);
          const ring = ['workbench', ...orderedApps];
          if (ring.length <= 1) return;
          const curIdx = Math.max(0, ring.indexOf(ui.activeAppId));
          const nextIdx = (curIdx + delta + ring.length) % ring.length;
          selectApp(ring[nextIdx]);
        }

        function reorderList(fieldKey, fromId, toId, placeAfter = false) {
          if (!fromId || !toId || fromId === toId) return;
          if (fieldKey === 'left') {
            const cur = getLeftItems(snapshot.config).map((e) => e.ref);
            const fromIdx = cur.indexOf(fromId);
            const toIdxRaw = cur.indexOf(toId);
            if (fromIdx < 0 || toIdxRaw < 0) return;
            const [moved] = cur.splice(fromIdx, 1);
            let insertIdx = cur.indexOf(toId);
            if (insertIdx < 0) insertIdx = cur.length;
            else if (placeAfter) insertIdx += 1;
            cur.splice(insertIdx, 0, moved);
            void saveConfig({ leftOrder: cur });
            return;
          }
          const cur = [...(snapshot.config?.[fieldKey] || [])];
          const fromIdx = cur.findIndex((x) => x.id === fromId);
          const toIdxRaw = cur.findIndex((x) => x.id === toId);
          if (fromIdx < 0 || toIdxRaw < 0) return;
          const [moved] = cur.splice(fromIdx, 1);
          let insertIdx = cur.findIndex((x) => x.id === toId);
          if (insertIdx < 0) insertIdx = cur.length;
          else if (placeAfter) insertIdx += 1;
          cur.splice(insertIdx, 0, moved);
          void saveConfig({ [fieldKey]: cur });
        }

        function moveListItem(fieldKey, id, delta) {
          if (fieldKey === 'left') {
            const cur = getLeftItems(snapshot.config).map((e) => e.ref);
            const idx = cur.indexOf(id);
            if (idx < 0) return;
            const target = Math.max(0, Math.min(cur.length - 1, idx + delta));
            if (target === idx) return;
            const [moved] = cur.splice(idx, 1);
            cur.splice(target, 0, moved);
            void saveConfig({ leftOrder: cur });
            return;
          }
          const cur = [...(snapshot.config?.[fieldKey] || [])];
          const idx = cur.findIndex((x) => x.id === id);
          if (idx < 0) return;
          const target = Math.max(0, Math.min(cur.length - 1, idx + delta));
          if (target === idx) return;
          const [moved] = cur.splice(idx, 1);
          cur.splice(target, 0, moved);
          void saveConfig({ [fieldKey]: cur });
        }

        function closeMountedApp(appId) {
          const wasActive = ui.activeAppId === appId;
          if (wasActive && typeof document !== 'undefined') {
            try {
              const activeEl = document.activeElement;
              if (activeEl && activeEl.tagName === 'WEBVIEW' && typeof activeEl.blur === 'function') {
                activeEl.blur();
              }
            } catch { /* ignore */ }
            focusHostSurface(true);
          }
          setUi((cur) => ({
            ...cur,
            activeAppId: cur.activeAppId === appId ? 'workbench' : cur.activeAppId,
            mountedAppIds: cur.mountedAppIds.filter((id) => id !== appId),
            contextMenu: null,
          }));
          if (wasActive) {
            setTimeout(() => {
              if (ui.activeAppId === 'workbench') focusHostSurface(true);
            }, 40);
          }
        }

        function openDshSession(sessionId) {
          selectApp('workbench');
          if (sessionId && ctx.uiWorkspace && typeof ctx.uiWorkspace.openSession === 'function') {
            try {
              ctx.uiWorkspace.openSession(sessionId);
            } catch (err) {
              console.warn('[dsh-dockbar] openSession failed:', err);
            }
          }
          if (sessionId) {
            void ack({ source: 'dsh', sessionId });
          }
        }

        function handleAttentionClick(item) {
          if (!item) return;
          if (item.source === 'dsh') {
            openDshSession(item.sessionId);
          } else if (item.source === 'local' || item.source === 'pi') {
            const targetApp = item.appId && item.appId !== 'workbench' ? item.appId : 'workbench';
            selectApp(targetApp);
            if (item.sessionId && targetApp !== 'workbench') {
              const appDef = (snapshot.config?.apps || []).find((a) => a.id === targetApp);
              if (appDef?.url) {
                try {
                  const base = new URL(appDef.url);
                  base.searchParams.set('session', String(item.sessionId));
                  const targetUrl = base.toString();
                  recordVisit(targetApp, targetUrl, item.title || appDef.name, { immediate: true });
                  emitUiCommand({ type: 'open_url', appId: targetApp, url: targetUrl });
                } catch { /* ignore */ }
              }
            }
            void ack({ source: 'local', sessionId: item.sessionId });
          } else if (item.source === 'terminal') {
            const targetApp = item.appId && item.appId !== 'workbench' ? item.appId : 'workbench';
            selectApp(targetApp);
            void ack({ source: 'terminal', sessionId: item.sessionId });
          }
        }

        async function ack(payload) {
          try {
            const data = await apiJson('POST', '/ack', payload);
            if (data && data.ok) setSnapshot(data);
          } catch (err) {
            console.warn('[dsh-dockbar] ack failed:', err);
          }
        }

        async function saveConfig(patch) {
          const data = await apiJson('POST', '/config', patch);
          if (data && data.ok && data.config) {
            setSnapshot({ ...snapshot, config: data.config });
          }
          return data?.config;
        }

        function maybeShowSystemNotification(notif, force = false) {
          if (typeof window === 'undefined' || typeof window.Notification === 'undefined') return;
          if (!notif || !notif.id) return;
          if (!force && firedNotifIds.has(notif.id)) return;
          firedNotifIds.add(notif.id);
          if (firedNotifIds.size > 200) {
            const first = firedNotifIds.values().next().value;
            if (first) firedNotifIds.delete(first);
          }

          const prefs = snapshot.config?.notifications || {};
          if (!force && prefs.enabled === false) return;
          const windowVisible = isWindowActivelyVisible();
          const targetApp = notif.appId || 'workbench';
          let canSeeTarget = windowVisible && ui.activeAppId === targetApp;
          // In DSH workbench, only suppress if the user is actively viewing that exact session.
          if (canSeeTarget && notif.source === 'dsh' && notif.sessionId) {
            try {
              const listSnap = ctx.sessions?.list?.getSnapshot?.();
              const byId = listSnap?.byId || {};
              const row = byId[notif.sessionId];
              const isViewingThisSession = Boolean(row && row.retainedBy && row.retainedBy.mainView > 0);
              if (!isViewingThisSession) canSeeTarget = false;
            } catch { /* ignore */ }
          }
          // In local web apps with session URLs, suppress if the user is viewing that exact session (or app root).
          if (canSeeTarget && (notif.source === 'local' || notif.source === 'pi') && notif.sessionId) {
            const viewedSid = extractSessionIdFromUrl(snapshot.visitState?.[targetApp]?.lastUrl || '');
            if (viewedSid && viewedSid !== String(notif.sessionId)) canSeeTarget = false;
          }
          if (!force && prefs.backgroundOnly !== false && canSeeTarget) return;

          const showNow = () => {
            try {
              const n = new window.Notification(notif.title || '工作台', {
                body: notif.body || '',
                tag: notif.id,
                silent: true,
              });
              n.onclick = () => {
                try { window.focus(); } catch { /* ignore */ }
                if (notif.source === 'dsh' && notif.sessionId) {
                  openDshSession(notif.sessionId);
                  void ack({ notificationId: notif.id, source: 'dsh', sessionId: notif.sessionId });
                } else if (notif.source === 'local' || notif.source === 'pi') {
                  handleAttentionClick({
                    source: 'local',
                    appId: notif.appId || 'workbench',
                    sessionId: notif.sessionId,
                    title: notif.body || notif.title,
                  });
                  void ack({ source: 'local', appId: notif.appId, sessionId: notif.sessionId, notificationId: notif.id });
                } else if (notif.source === 'terminal') {
                  selectApp(notif.appId || 'workbench');
                  void ack({ source: 'terminal', appId: notif.appId, sessionId: notif.sessionId, notificationId: notif.id });
                } else if (notif.id) {
                  void ack({ notificationId: notif.id });
                }
              };
            } catch (err) {
              console.warn('[dsh-dockbar] system notification failed:', err);
            }
          };

          if (window.Notification.permission === 'granted') {
            showNow();
          } else if (window.Notification.permission === 'default') {
            window.Notification.requestPermission().then((perm) => {
              if (perm === 'granted') showNow();
            }).catch(() => {});
          }
        }

        return {
          ctx,
          clientId,
          subscribe(fn) {
            listeners.add(fn);
            return () => listeners.delete(fn);
          },
          onUiCommand(fn) {
            uiCommandListeners.add(fn);
            return () => uiCommandListeners.delete(fn);
          },
          emitUiCommand,
          getState: () => ({ snapshot, ui }),
          setSnapshot,
          setUi,
          updateSurface,
          togglePanelPopover,
          selectApp,
          triggerAction,
          activateLeftItem,
          toggleWorkbench,
          togglePopover,
          stepApp,
          reorderList,
          moveListItem,
          closeMountedApp,
          openDshSession,
          handleAttentionClick,
          ack,
          saveConfig,
          recordVisit,
          resetVisit,
          maybeShowSystemNotification,
        };
      }
