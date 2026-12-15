/** Runs profile-defined actions and tracks toggle state. */
import cp from 'node:child_process';
import { resolveExistingCwd } from './configStore.js';
import { getByPath } from './widgetHub.js';

const TOGGLE_POLL_MS = 12000;
const HTTP_TIMEOUT_MS = 4000;
const CMD_TIMEOUT_MS = 8000;

function defaultExec(command, cwd) {
  return new Promise((resolve) => {
    cp.exec(command, {
      cwd: resolveExistingCwd(cwd),
      timeout: CMD_TIMEOUT_MS,
      maxBuffer: 128 * 1024,
      windowsHide: true,
      env: { ...process.env, LANG: process.env.LANG || 'zh_CN.UTF-8' },
    }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, message: String(stderr || err.message || '命令执行失败').trim().slice(0, 200) });
        return;
      }
      const line = String(stdout || '').trim().split(/\r?\n/).filter(Boolean).slice(-1)[0] || '';
      resolve({ ok: true, output: String(stdout || '').trim(), message: line ? line.slice(0, 120) : '命令执行成功' });
    });
  });
}

export function createActionHub(options = {}) {
  const configStore = options.configStore;
  const fetchFn = options.fetchFn !== undefined ? options.fetchFn : (typeof fetch === 'function' ? fetch : null);
  const execFn = options.execFn || defaultExec;
  const getBaseOrigin = typeof options.getBaseOrigin === 'function' ? options.getBaseOrigin : () => '';
  const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
  const onRuntimeActionsChange = typeof options.onRuntimeActionsChange === 'function' ? options.onRuntimeActionsChange : () => {};
  const emitUiCommand = typeof options.emitUiCommand === 'function' ? options.emitUiCommand : () => {};
  const enableTimers = options.enableTimers !== false;

  /** @type {Map<string, { active: boolean, lastCheckedAt: number, error?: string }>} */
  const toggleStates = new Map();
  /** @type {Map<string, { id: string, name: string, icon: string, tooltip: string, active: boolean, badge: string, order: number, onClick?: Function, target?: object }>} */
  const runtimeActions = new Map();
  let timer = null;

  function resolveUrl(raw) {
    const s = String(raw || '').trim();
    if (!s) return '';
    if (s.startsWith('/')) {
      const origin = getBaseOrigin();
      return origin ? `${origin}${s}` : '';
    }
    return s;
  }

  function getStates() {
    const out = {};
    for (const [id, st] of toggleStates.entries()) {
      out[id] = { active: Boolean(st.active), error: st.error || '' };
    }
    return out;
  }

  function emitChange() {
    try { onChange(getStates()); } catch { /* ignore */ }
  }

  async function pollToggles() {
    const cfg = configStore?.load?.();
    const toggles = (cfg?.actions || []).filter((a) => a.target?.type === 'http-toggle');
    const validIds = new Set(toggles.map((a) => a.id));
    let changed = false;

    for (const id of [...toggleStates.keys()]) {
      if (!validIds.has(id)) {
        toggleStates.delete(id);
        changed = true;
      }
    }

    if (fetchFn && toggles.length > 0) {
      await Promise.all(toggles.map(async (act) => {
        const url = resolveUrl(act.target.getUrl || act.target.url);
        if (!url) return;
        try {
          const res = await fetchFn(url, {
            headers: { accept: 'application/json' },
            signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
              ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
              : undefined,
          });
          if (!res || !res.ok) return;
          const data = await res.json();
          const active = Boolean(getByPath(data, act.target.field || 'enabled'));
          const prev = toggleStates.get(act.id);
          if (!prev || prev.active !== active || prev.error) {
            toggleStates.set(act.id, { active, lastCheckedAt: Date.now(), error: '' });
            changed = true;
          }
        } catch {
          // Ignore transient offline plugin endpoints
        }
      }));
    }

    if (changed) emitChange();
  }

  function getRuntimeActions() {
    return [...runtimeActions.values()]
      .sort((a, b) => (a.order - b.order) || a.id.localeCompare(b.id))
      .map(({ onClick: _ignored, ...pub }) => pub);
  }

  function emitRuntimeActions() {
    try { onRuntimeActionsChange(getRuntimeActions()); } catch { /* ignore */ }
  }

  /**
   * Programmatic API for external DSH host plugins (`ctx.dockbar.registerAction`).
   * Returns an idempotent disposer function.
   */
  function registerRuntimeAction(id, spec = {}) {
    const key = String(id || '').trim();
    if (!key) return () => {};
    const kindRaw = String(spec.kind || '').trim().toLowerCase();
    const kind = ['toggle', 'panel', 'action'].includes(kindRaw)
      ? kindRaw
      : (spec.panel ? 'panel' : (typeof spec.active === 'boolean' ? 'toggle' : 'action'));
    runtimeActions.set(key, {
      id: key,
      name: String(spec.name || key).trim().slice(0, 28) || '插件按钮',
      icon: String(spec.icon || 'spark').trim().toLowerCase(),
      tooltip: String(spec.tooltip || spec.name || key).trim().slice(0, 160),
      kind,
      active: Boolean(spec.active),
      badge: spec.badge !== undefined && spec.badge !== null ? String(spec.badge).slice(0, 12) : '',
      order: Number.isFinite(Number(spec.order)) ? Number(spec.order) : 50,
      onClick: typeof spec.onClick === 'function' ? spec.onClick : null,
      target: spec.target && typeof spec.target === 'object' ? spec.target : null,
      panel: spec.panel && typeof spec.panel === 'object' ? spec.panel : null,
    });
    emitRuntimeActions();
    return () => {
      if (runtimeActions.delete(key)) emitRuntimeActions();
    };
  }

  async function trigger(actionId, { broadcastUi = true } = {}) {
    // 1. Check programmatic runtime plugin actions first
    const rt = runtimeActions.get(actionId);
    if (rt) {
      if (typeof rt.onClick === 'function') {
        try {
          const result = await rt.onClick({ actionId, emitUiCommand });
          if (result && typeof result === 'object' && typeof result.active === 'boolean') {
            rt.active = result.active;
            emitRuntimeActions();
          }
          if (result && typeof result === 'object' && result.uiCommand && broadcastUi) {
            emitUiCommand(result.uiCommand);
          }
          return {
            ok: result?.ok !== false,
            actionId,
            active: rt.active,
            uiCommand: result?.uiCommand,
            message: result?.message || `${rt.name} 已执行`,
          };
        } catch (err) {
          return { ok: false, actionId, message: `${rt.name} 执行失败：${err?.message || err}` };
        }
      }
      if (rt.panel) {
        const cmd = {
          type: 'toggle_panel_popover',
          actionId,
          title: String(rt.panel.title || rt.name),
          panelMode: String(rt.panel.panelMode || (rt.panel.url ? 'web' : 'json')),
          url: String(rt.panel.url || rt.panel.endpoint || ''),
          width: Number(rt.panel.width) || 440,
          height: Number(rt.panel.height) || 460,
        };
        if (broadcastUi) emitUiCommand(cmd);
        return { ok: true, actionId, uiCommand: cmd };
      }
      if (rt.target) {
        return executeActionSpec({ ...rt }, broadcastUi);
      }
      return { ok: true, actionId, message: `${rt.name} 已触发` };
    }

    const cfg = configStore?.load?.();
    const act = (cfg?.actions || []).find((a) => a.id === actionId);
    if (!act) return { ok: false, message: `未找到按钮: ${actionId}` };
    return executeActionSpec(act, broadcastUi);
  }

  async function executeActionSpec(act, broadcastUi) {
    const actionId = act.id;
    const t = act.target || {};

    if (t.type === 'dsh-nav') {
      const cmd = {
        type: 'dsh_nav',
        actionId,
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
      };
      if (broadcastUi) emitUiCommand(cmd);
      return { ok: true, actionId, uiCommand: cmd };
    }

    if (t.type === 'panel-popover') {
      const cmd = {
        type: 'toggle_panel_popover',
        actionId,
        title: t.title || act.name,
        panelMode: t.panelMode || 'web',
        url: t.url || '',
        command: t.command || '',
        cwd: t.cwd || '',
        width: t.width || (t.panelMode === 'web' ? 460 : 360),
        height: t.height || (t.panelMode === 'web' ? 500 : 340),
      };
      if (broadcastUi) emitUiCommand(cmd);
      return { ok: true, actionId, uiCommand: cmd };
    }

    if (t.type === 'prompt') {
      const cmd = { type: 'send_prompt', prompt: t.prompt, newSession: t.newSession !== false };
      if (broadcastUi) emitUiCommand(cmd);
      return { ok: true, actionId, uiCommand: cmd, message: `已触发指令「${act.name}」` };
    }

    if (t.type === 'open-app') {
      const cmd = { type: 'switch_app', appId: t.appId };
      if (broadcastUi) emitUiCommand(cmd);
      return { ok: true, actionId, uiCommand: cmd, message: `已切换到 ${act.name}` };
    }

    if (t.type === 'command') {
      const r = await execFn(t.command, t.cwd);
      return { ...r, actionId };
    }

    if (t.type === 'http-toggle') {
      const url = resolveUrl(t.toggleUrl || t.url);
      if (!url || !fetchFn) return { ok: false, actionId, message: '无法连接目标接口' };
      const field = t.field || 'enabled';
      const curActive = Boolean(toggleStates.get(act.id)?.active);
      const nextActive = !curActive;
      try {
        const res = await fetchFn(url, {
          method: 'POST',
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: JSON.stringify({ [field]: nextActive }),
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
            ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
            : undefined,
        });
        if (!res || !res.ok) throw new Error(`HTTP ${res?.status || 'ERR'}`);
        let resolvedActive = nextActive;
        try {
          const data = await res.json();
          const remoteVal = getByPath(data, field);
          if (typeof remoteVal === 'boolean') resolvedActive = remoteVal;
        } catch { /* keep optimistic toggle */ }
        toggleStates.set(act.id, { active: resolvedActive, lastCheckedAt: Date.now(), error: '' });
        emitChange();
        const stateLabel = resolvedActive ? (t.onLabel || '已开启') : (t.offLabel || '已关闭');
        return {
          ok: true,
          actionId,
          active: resolvedActive,
          message: `${act.name}：${stateLabel}`,
        };
      } catch (err) {
        return { ok: false, actionId, message: `${act.name} 切换失败：${err?.message || err}` };
      }
    }

    if (t.type === 'http-action') {
      const url = resolveUrl(t.url);
      if (!url || !fetchFn) return { ok: false, actionId, message: '无法连接目标接口' };
      const method = t.method || 'POST';
      try {
        const res = await fetchFn(url, {
          method,
          headers: { 'content-type': 'application/json', accept: 'application/json' },
          body: method === 'GET' ? undefined : JSON.stringify(t.body ?? {}),
          signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
            ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
            : undefined,
        });
        if (!res || !res.ok) throw new Error(`HTTP ${res?.status || 'ERR'}`);
        let msg = `${act.name} 已执行`;
        try {
          const data = await res.json();
          if (data?.message) msg = String(data.message);
        } catch { /* ignore */ }
        return { ok: true, actionId, message: msg };
      } catch (err) {
        return { ok: false, actionId, message: `${act.name} 执行失败：${err?.message || err}` };
      }
    }

    return { ok: false, actionId, message: `未知按钮类型: ${t.type}` };
  }

  function syncWithConfig() {
    const cfg = configStore?.load?.();
    const validIds = new Set(
      (cfg?.actions || [])
        .filter((a) => a.target?.type === 'http-toggle')
        .map((a) => a.id),
    );
    for (const id of [...toggleStates.keys()]) {
      if (!validIds.has(id)) toggleStates.delete(id);
    }
    if (enableTimers) void pollToggles();
    emitChange();
  }

  function start() {
    if (enableTimers && !timer) {
      void pollToggles();
      timer = setInterval(() => {
        void pollToggles();
      }, TOGGLE_POLL_MS);
      timer.unref?.();
    }
  }

  function dispose() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    toggleStates.clear();
    runtimeActions.clear();
  }

  async function fetchPanelData(actionId) {
    const rt = runtimeActions.get(actionId);
    const cfg = configStore?.load?.();
    const act = (cfg?.actions || []).find((a) => a.id === actionId);
    const spec = rt?.panel
      ? { panelMode: rt.panel.panelMode || 'json', url: rt.panel.url || rt.panel.endpoint || '', command: rt.panel.command || '', cwd: rt.panel.cwd || '' }
      : (act?.target?.type === 'panel-popover' ? act.target : null);
    if (!spec) return { ok: false, message: `未找到弹出面板配置: ${actionId}` };

    if (spec.panelMode === 'command') {
      const r = await execFn(spec.command, spec.cwd);
      return {
        ok: Boolean(r.ok),
        kind: 'text',
        text: String(r.output || r.message || ''),
        message: r.ok ? '' : (r.message || '命令执行失败'),
        fetchedAt: Date.now(),
      };
    }

    const url = resolveUrl(spec.url);
    if (!url || !fetchFn) return { ok: false, message: '无法连接目标接口' };
    try {
      const res = await fetchFn(url, {
        headers: { accept: 'application/json, text/plain;q=0.9, */*;q=0.8' },
        signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
          ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
          : undefined,
      });
      if (!res || !res.ok) throw new Error(`HTTP ${res?.status || 'ERR'}`);
      const ctype = String(res.headers?.get?.('content-type') || '').toLowerCase();
      const rawText = await res.text();
      if (ctype.includes('json') || /^\s*[\[{]/.test(rawText)) {
        try {
          return { ok: true, kind: 'json', data: JSON.parse(rawText), fetchedAt: Date.now() };
        } catch {
          // fall through to text
        }
      }
      return { ok: true, kind: 'text', text: rawText.slice(0, 12000), fetchedAt: Date.now() };
    } catch (err) {
      return { ok: false, message: `读取失败：${err?.message || err}`, fetchedAt: Date.now() };
    }
  }

  return {
    start,
    dispose,
    syncWithConfig,
    pollToggles,
    getStates,
    getRuntimeActions,
    registerRuntimeAction,
    trigger,
    fetchPanelData,
  };
}
