/** Evaluates saved and runtime-registered dockbar widgets. */
import cp from 'node:child_process';
import { resolveExistingCwd } from './configStore.js';

const CMD_TIMEOUT_MS = 5000;
const HTTP_TIMEOUT_MS = 3500;
const MAX_VALUE_CHARS = 80;
const TICK_MS = 2000;

export function getByPath(obj, dotPath) {
  if (obj === null || obj === undefined || !dotPath) return undefined;
  const parts = String(dotPath).trim().split('.').filter(Boolean);
  let cur = obj;
  for (const key of parts) {
    if (cur === null || cur === undefined || typeof cur !== 'object') return undefined;
    cur = cur[key];
  }
  return cur;
}

export function renderWidgetTemplate(template, data) {
  const tpl = String(template || '').trim();
  if (!tpl) {
    if (data === null || data === undefined) return '--';
    if (typeof data === 'string' || typeof data === 'number' || typeof data === 'boolean') {
      return String(data);
    }
    if (typeof data === 'object') {
      for (const k of ['text', 'value', 'status', 'balance', 'count', 'label']) {
        if (data[k] !== undefined && data[k] !== null && typeof data[k] !== 'object') {
          return String(data[k]);
        }
      }
      return JSON.stringify(data).slice(0, MAX_VALUE_CHARS);
    }
    return '--';
  }
  return tpl.replace(/\{\{\s*([a-zA-Z0-9_.$[\]-]+)\s*\}\}/g, (_m, pathExpr) => {
    const val = getByPath(data, pathExpr);
    if (val === undefined || val === null) return '--';
    if (typeof val === 'number' && !Number.isInteger(val)) {
      return Number(val.toFixed(2)).toString();
    }
    return String(val);
  });
}

/**
 * Safe threshold evaluator without `eval`:
 * Supports `<path> <op> <literal>` where op is `>= | <= | > | < | == | !=`.
 */
export function evaluateCondition(expr, data) {
  const raw = String(expr || '').trim();
  if (!raw) return false;
  const match = raw.match(/^([a-zA-Z0-9_.$-]+)\s*(>=|<=|==|!=|>|<)\s*(.+)$/);
  if (!match) return false;
  const [, fieldPath, op, rhsRaw] = match;
  const lhs = getByPath(data, fieldPath);
  if (lhs === undefined || lhs === null) return false;

  const rhsClean = rhsRaw.trim().replace(/^['"]|['"]$/g, '');
  const lhsNum = Number(lhs);
  const rhsNum = Number(rhsClean);
  const bothNumeric = !Number.isNaN(lhsNum) && !Number.isNaN(rhsNum) && rhsClean !== '';

  if (op === '>=') return bothNumeric && lhsNum >= rhsNum;
  if (op === '<=') return bothNumeric && lhsNum <= rhsNum;
  if (op === '>') return bothNumeric && lhsNum > rhsNum;
  if (op === '<') return bothNumeric && lhsNum < rhsNum;
  if (op === '==') return bothNumeric ? lhsNum === rhsNum : String(lhs) === rhsClean;
  if (op === '!=') return bothNumeric ? lhsNum !== rhsNum : String(lhs) !== rhsClean;
  return false;
}

function execShellCommand(command, cwd, timeoutMs = CMD_TIMEOUT_MS) {
  return new Promise((resolve) => {
    cp.exec(command, {
      cwd: resolveExistingCwd(cwd),
      timeout: timeoutMs,
      maxBuffer: 128 * 1024,
      windowsHide: true,
      env: { ...process.env, LANG: process.env.LANG || 'zh_CN.UTF-8' },
    }, (err, stdout, stderr) => {
      if (err) {
        resolve({ ok: false, error: String(stderr || err.message || '命令执行失败').trim().slice(0, 200) });
        return;
      }
      resolve({ ok: true, stdout: String(stdout || '').trim() });
    });
  });
}

export function createWidgetHub(options = {}) {
  const configStore = options.configStore;
  const fetchFn = options.fetchFn !== undefined ? options.fetchFn : (typeof fetch === 'function' ? fetch : null);
  const execFn = options.execFn || execShellCommand;
  const getBaseOrigin = typeof options.getBaseOrigin === 'function' ? options.getBaseOrigin : () => '';
  const onChange = typeof options.onChange === 'function' ? options.onChange : () => {};
  const nowFn = options.now || options.nowFn || (() => Date.now());
  const enableTimers = options.enableTimers !== false;

  /** @type {Map<string, any>} id -> runtime reading */
  const stateById = new Map();
  /** @type {Map<string, any>} id -> ephemeral runtime plugin widget */
  const runtimeWidgets = new Map();
  /** @type {Set<string>} */
  const inFlight = new Set();
  let timer = null;

  function resolveUrl(rawUrl) {
    const s = String(rawUrl || '').trim();
    if (!s) return '';
    if (s.startsWith('/')) {
      const origin = getBaseOrigin();
      return origin ? `${origin}${s}` : '';
    }
    return s;
  }

  function snapshotFor(def) {
    if (def.source === 'manual') {
      return {
        id: def.id,
        name: def.name,
        source: 'manual',
        text: String(def.value || '--').slice(0, MAX_VALUE_CHARS),
        detail: String(def.detail || `${def.name}: ${def.value || '--'}`),
        tone: def.tone || 'neutral',
        updatedAt: stateById.get(def.id)?.updatedAt || nowFn(),
        error: '',
      };
    }
    const st = stateById.get(def.id);
    if (!st) {
      return {
        id: def.id,
        name: def.name,
        source: def.source,
        text: '…',
        detail: `${def.name}（加载中）`,
        tone: 'neutral',
        updatedAt: 0,
        error: '',
      };
    }
    return {
      id: def.id,
      name: def.name,
      source: def.source,
      text: st.text,
      detail: st.detail,
      tone: st.tone,
      updatedAt: st.updatedAt,
      error: st.error || '',
    };
  }

  function getSnapshots() {
    const cfg = configStore?.load?.();
    const configured = (cfg?.widgets || []).map(snapshotFor);
    const runtime = [...runtimeWidgets.values()];
    return [...configured, ...runtime];
  }

  function emitChange() {
    try { onChange(getSnapshots()); } catch { /* ignore */ }
  }

  async function evaluateWidget(def) {
    if (!def || def.source === 'manual') return false;
    if (inFlight.has(def.id)) return false;
    inFlight.add(def.id);
    const ts = nowFn();

    try {
      let next = null;

      if (def.source === 'http') {
        const targetUrl = resolveUrl(def.url);
        if (!targetUrl || !fetchFn) {
          next = {
            text: '--',
            detail: `${def.name}（等待服务就绪）`,
            tone: 'neutral',
            updatedAt: ts,
            error: '',
          };
        } else {
          const res = await fetchFn(targetUrl, {
            headers: { accept: 'application/json, text/plain;q=0.8' },
            signal: typeof AbortSignal !== 'undefined' && AbortSignal.timeout
              ? AbortSignal.timeout(HTTP_TIMEOUT_MS)
              : undefined,
          });
          if (!res || !res.ok) {
            throw new Error(`HTTP ${res?.status || 'ERR'}`);
          }
          let data;
          if (typeof res.text === 'function') {
            const rawText = await res.text();
            try {
              data = JSON.parse(rawText);
            } catch {
              const trimmed = String(rawText || '').trim();
              data = { text: trimmed, value: trimmed };
            }
          } else if (typeof res.json === 'function') {
            data = await res.json();
          } else {
            data = { text: '', value: '' };
          }
          const rendered = renderWidgetTemplate(def.template, data).trim().slice(0, MAX_VALUE_CHARS) || '--';
          const isWarn = evaluateCondition(def.warnWhen, data) || data?.level === 'warn';
          next = {
            text: rendered,
            detail: `${def.name} · ${rendered}`,
            tone: isWarn ? 'warn' : (data?.level === 'error' ? 'error' : 'ok'),
            updatedAt: ts,
            error: '',
          };
        }
      } else if (def.source === 'command') {
        const res = await execFn(def.command, def.cwd, CMD_TIMEOUT_MS);
        if (!res.ok) {
          throw new Error(res.error || '命令执行失败');
        }
        const firstLine = String(res.stdout || '').split(/\r?\n/).map((l) => l.trim()).find(Boolean) || '--';
        let data = { stdout: res.stdout, line: firstLine, text: firstLine, value: firstLine };
        if (res.stdout.startsWith('{') || res.stdout.startsWith('[')) {
          try {
            const parsed = JSON.parse(res.stdout);
            if (parsed && typeof parsed === 'object') data = { ...data, ...parsed };
          } catch { /* keep text */ }
        }
        const rendered = renderWidgetTemplate(def.template || '{{line}}', data).trim().slice(0, MAX_VALUE_CHARS) || '--';
        const isWarn = evaluateCondition(def.warnWhen, data);
        next = {
          text: rendered,
          detail: `${def.name} · ${res.stdout.slice(0, 260) || rendered}`,
          tone: isWarn ? 'warn' : 'neutral',
          updatedAt: ts,
          error: '',
        };
      }

      if (next) {
        const prev = stateById.get(def.id);
        stateById.set(def.id, next);
        return !prev || prev.text !== next.text || prev.tone !== next.tone || prev.error !== next.error;
      }
      return false;
    } catch (err) {
      const msg = String(err?.message || err || '获取失败').slice(0, 120);
      const prev = stateById.get(def.id);
      const next = {
        text: '异常',
        detail: `${def.name}：${msg}`,
        tone: 'error',
        updatedAt: ts,
        error: msg,
      };
      stateById.set(def.id, next);
      return !prev || prev.text !== next.text || prev.error !== next.error;
    } finally {
      inFlight.delete(def.id);
    }
  }

  async function pollDue(force = false) {
    const cfg = configStore?.load?.();
    const defs = cfg?.widgets || [];
    const activeIds = new Set(defs.map((w) => w.id));
    let changed = false;

    for (const id of [...stateById.keys()]) {
      if (!activeIds.has(id)) {
        stateById.delete(id);
        changed = true;
      }
    }

    const now = nowFn();
    const due = defs.filter((w) => {
      if (w.source === 'manual') return false;
      if (force) return true;
      const st = stateById.get(w.id);
      if (!st || !st.updatedAt) return true;
      return (now - st.updatedAt) >= (w.intervalMs || 10000);
    });

    if (due.length > 0) {
      const results = await Promise.all(due.map((w) => evaluateWidget(w)));
      if (results.some(Boolean)) changed = true;
    }

    if (changed) emitChange();
    return getSnapshots();
  }

  async function refreshOne(id) {
    const cfg = configStore?.load?.();
    const def = (cfg?.widgets || []).find((w) => w.id === id);
    if (!def) return { ok: false, message: `未找到指标: ${id}` };
    if (def.source === 'manual') return { ok: true, widget: snapshotFor(def) };
    await evaluateWidget(def);
    emitChange();
    return { ok: true, widget: snapshotFor(def) };
  }

  /** Register or update an ephemeral runtime widget (for external plugins using `ctx.dockbar`). */
  function setRuntimeWidget(id, { name = '指标', text = '--', detail = '', tone = 'neutral' } = {}) {
    const key = String(id || '').trim();
    if (!key) return () => {};
    runtimeWidgets.set(key, {
      id: key,
      name: String(name).slice(0, 32),
      source: 'plugin',
      text: String(text).slice(0, MAX_VALUE_CHARS),
      detail: String(detail || `${name}: ${text}`).slice(0, 260),
      tone,
      updatedAt: nowFn(),
      error: '',
    });
    emitChange();
    return () => {
      if (runtimeWidgets.delete(key)) emitChange();
    };
  }

  function syncWithConfig() {
    const cfg = configStore?.load?.();
    const valid = new Set((cfg?.widgets || []).map((w) => w.id));
    for (const id of [...stateById.keys()]) {
      if (!valid.has(id)) stateById.delete(id);
    }
    if (enableTimers) void pollDue(false);
    emitChange();
  }

  function start() {
    if (enableTimers && !timer) {
      void pollDue(true);
      timer = setInterval(() => {
        void pollDue(false);
      }, TICK_MS);
      timer.unref?.();
    }
  }

  function dispose() {
    if (timer) {
      clearInterval(timer);
      timer = null;
    }
    stateById.clear();
    runtimeWidgets.clear();
    inFlight.clear();
  }

  return {
    start,
    dispose,
    syncWithConfig,
    pollDue,
    refreshOne,
    getSnapshots,
    setRuntimeWidget,
  };
}
