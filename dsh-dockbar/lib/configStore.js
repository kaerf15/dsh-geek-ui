/** Persists dockbar configuration and migrates the saved schema. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';

export const DEFAULT_NOTIFICATIONS = Object.freeze({
  enabled: true,
  backgroundOnly: true,
  showLocalSessions: true,
  showSystemMem: false,
});

const VALID_WIDGET_SOURCES = new Set(['http', 'command', 'manual']);
const VALID_WIDGET_TONES = new Set(['neutral', 'ok', 'info', 'warn', 'error']);
const VALID_ACTION_TYPES = new Set(['dsh-nav', 'http-action', 'http-toggle', 'panel-popover', 'prompt', 'open-app', 'command']);
const VALID_ACTION_ICONS = new Set(['spark', 'store', 'shield', 'printer', 'command', 'bolt', 'sliders', 'globe', 'terminal', 'play', 'plus', 'refresh', 'bell']);

export function resolveDshHome() {
  return process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
}

export function resolveConfigPath(dshHome = resolveDshHome()) {
  return path.join(dshHome, 'dockbar', 'config.json');
}

export function normalizeUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  const withScheme = /^https?:\/\//i.test(trimmed)
    ? trimmed
    : (/^(localhost|127\.0\.0\.1|\[::1\]|\d+\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(trimmed)
      ? `http://${trimmed}`
      : `https://${trimmed}`);
  try {
    const u = new URL(withScheme);
    if (u.protocol !== 'http:' && u.protocol !== 'https:') return '';
    if (u.username || u.password) return '';
    return u.toString();
  } catch {
    return '';
  }
}

/** Accepts either absolute http(s) URL OR same-origin DSH host relative path (e.g. `/my-plugin/status`). */
export function normalizeEndpointUrl(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed) return '';
  if (trimmed.startsWith('/')) {
    if (trimmed.startsWith('//')) return '';
    return trimmed.slice(0, 512);
  }
  return normalizeUrl(trimmed);
}

export function normalizeCwd(raw) {
  const trimmed = String(raw || '').trim();
  if (!trimmed || trimmed === '~') return os.homedir();
  if (trimmed.startsWith('~/') || trimmed.startsWith('~\\')) return path.join(os.homedir(), trimmed.slice(2));
  return trimmed.slice(0, 512);
}

/** Resolve a working directory, falling back to `os.homedir()` if missing or not a directory. */
export function resolveExistingCwd(raw) {
  const fallback = os.homedir();
  const expanded = normalizeCwd(raw);
  try {
    if (fs.existsSync(expanded) && fs.statSync(expanded).isDirectory()) return expanded;
  } catch {
    // ignore fs probe errors
  }
  return fallback;
}

function cleanId(raw, prefix, index = 0) {
  const base = String(raw || '').trim().replace(/[^a-zA-Z0-9._-]/g, '');
  if (base && base !== 'workbench' && base !== 'workspace') return base.slice(0, 64);
  return `${prefix}-${Date.now().toString(36)}-${index}`;
}

function inferAppName(rawName, normalizedUrl, kind, cwd) {
  const clean = String(rawName || '').trim();
  if (kind === 'terminal') {
    if (clean) return clean.slice(0, 48);
    const base = cwd ? path.basename(cwd) : '';
    return (base && base !== '/' ? `终端 · ${base}` : '终端').slice(0, 48);
  }
  const isRawHost = !clean
    || /^127\.0\.0\.1:\d+$/.test(clean)
    || /^localhost:\d+$/.test(clean)
    || /^www\./i.test(clean);
  if (!isRawHost) return clean.slice(0, 48);
  try {
    const u = new URL(normalizedUrl);
    if (u.hostname === '127.0.0.1' || u.hostname === 'localhost') {
      return (u.port ? `本地 :${u.port}` : '本地应用').slice(0, 48);
    }
    return (u.hostname.replace(/^www\./, '') || clean || 'Web 应用').slice(0, 48);
  } catch {
    return (clean || 'Web 应用').slice(0, 48);
  }
}

export function sanitizeApp(input, index = 0) {
  if (!input || typeof input !== 'object') return null;
  const rawKind = String(input.kind || 'web').trim().toLowerCase();
  const kind = rawKind === 'piweb' ? 'piweb' : (rawKind === 'terminal' ? 'terminal' : 'web');
  const id = cleanId(input.id, 'app', index);

  if (kind === 'terminal') {
    const cwd = normalizeCwd(input.cwd);
    const initCmd = typeof input.initCmd === 'string' ? input.initCmd.trim().slice(0, 500) : '';
    const out = {
      id,
      name: inferAppName(input.name, '', 'terminal', cwd),
      url: '',
      kind: 'terminal',
      icon: '',
      cwd,
    };
    if (initCmd) out.initCmd = initCmd;
    return out;
  }

  const url = normalizeUrl(input.url);
  if (!url) return null;
  const iconRaw = String(input.icon || '').trim();
  const icon = iconRaw && /^https?:\/\//i.test(iconRaw) ? iconRaw.slice(0, 512) : '';
  const restartCmdRaw = typeof input.restartCmd === 'string' ? input.restartCmd.trim().slice(0, 500) : '';
  const out = {
    id,
    name: inferAppName(input.name, url, kind),
    url,
    kind,
    icon,
  };
  if (restartCmdRaw) out.restartCmd = restartCmdRaw;
  return out;
}

export function sanitizeWidget(input, index = 0) {
  if (!input || typeof input !== 'object') return null;
  const rawSource = String(input.source || 'manual').trim().toLowerCase();
  const source = VALID_WIDGET_SOURCES.has(rawSource) ? rawSource : 'manual';
  const id = cleanId(input.id, 'widget', index);
  const name = String(input.name || '').trim().slice(0, 32) || '指标';
  const intervalRaw = Number(input.intervalMs);
  const intervalMs = Number.isFinite(intervalRaw)
    ? Math.max(3000, Math.min(3600_000, Math.floor(intervalRaw)))
    : (source === 'command' ? 15000 : 10000);
  const template = typeof input.template === 'string' ? input.template.trim().slice(0, 160) : '';
  const warnWhen = typeof input.warnWhen === 'string' ? input.warnWhen.trim().slice(0, 120) : '';
  const toneRaw = String(input.tone || 'neutral').trim().toLowerCase();
  const tone = VALID_WIDGET_TONES.has(toneRaw) ? toneRaw : 'neutral';

  if (source === 'http') {
    const url = normalizeEndpointUrl(input.url);
    if (!url) return null;
    const out = { id, name, source: 'http', url, intervalMs };
    if (template) out.template = template;
    if (warnWhen) out.warnWhen = warnWhen;
    return out;
  }

  if (source === 'command') {
    const command = String(input.command || '').trim().slice(0, 500);
    if (!command) return null;
    const out = {
      id,
      name,
      source: 'command',
      command,
      cwd: normalizeCwd(input.cwd),
      intervalMs,
    };
    if (template) out.template = template;
    if (warnWhen) out.warnWhen = warnWhen;
    return out;
  }

  // manual / agent-pushed widget
  const value = String(input.value ?? '').trim().slice(0, 120);
  const detail = String(input.detail ?? '').trim().slice(0, 300);
  return {
    id,
    name,
    source: 'manual',
    value: value || '--',
    detail,
    tone,
  };
}

export function sanitizeAction(input, index = 0) {
  if (!input || typeof input !== 'object') return null;
  const target = input.target && typeof input.target === 'object' ? input.target : input;
  const rawType = String(target.type || input.actionType || '').trim().toLowerCase();
  if (!VALID_ACTION_TYPES.has(rawType)) return null;

  const id = cleanId(input.id, 'act', index);
  const name = String(input.name || '').trim().slice(0, 28) || '快捷按钮';
  const iconRaw = String(input.icon || 'spark').trim().toLowerCase();
  const icon = VALID_ACTION_ICONS.has(iconRaw) ? iconRaw : 'spark';
  const tooltip = typeof input.tooltip === 'string' ? input.tooltip.trim().slice(0, 160) : '';

  let cleanTarget = null;
  if (rawType === 'dsh-nav') {
    const route = String(target.route || 'plugins').trim().slice(0, 64);
    const tabId = String(target.tabId || '').trim().slice(0, 64);
    const tabLabel = String(target.tabLabel || '').trim().slice(0, 64);
    const bundleName = String(target.bundleName || '').trim().slice(0, 128);
    const panelId = String(target.panelId || '').trim().slice(0, 64);
    const sectionId = String(target.sectionId || '').trim().slice(0, 64);
    const sectionLabel = String(target.sectionLabel || '').trim().slice(0, 64);
    const selector = String(target.selector || '').trim().slice(0, 160);
    const fallbackPanelId = String(target.fallbackPanelId || '').trim().slice(0, 64);
    cleanTarget = {
      type: 'dsh-nav',
      route,
      ...(tabId ? { tabId } : {}),
      ...(tabLabel ? { tabLabel } : {}),
      ...(bundleName ? { bundleName } : {}),
      ...(panelId ? { panelId } : {}),
      ...(sectionId ? { sectionId } : {}),
      ...(sectionLabel ? { sectionLabel } : {}),
      ...(selector ? { selector } : {}),
      ...(fallbackPanelId ? { fallbackPanelId } : {}),
      ...(target.toggle === false ? { toggle: false } : {}),
    };
  } else if (rawType === 'panel-popover') {
    const rawMode = String(target.panelMode || '').trim().toLowerCase();
    const url = normalizeEndpointUrl(target.url || target.endpoint);
    const command = String(target.command || '').trim().slice(0, 500);
    let panelMode = rawMode;
    if (!['web', 'json', 'command'].includes(panelMode)) {
      if (command && !url) panelMode = 'command';
      else if (url && url.startsWith('/') && !/\.html?($|[?#])/i.test(url)) panelMode = 'json';
      else panelMode = 'web';
    }
    if (panelMode === 'command' && !command) return null;
    if ((panelMode === 'web' || panelMode === 'json') && !url) return null;
    const widthRaw = Number(target.width);
    const heightRaw = Number(target.height);
    const width = Number.isFinite(widthRaw) ? Math.max(280, Math.min(920, Math.round(widthRaw))) : (panelMode === 'web' ? 460 : 360);
    const height = Number.isFinite(heightRaw) ? Math.max(180, Math.min(760, Math.round(heightRaw))) : (panelMode === 'web' ? 500 : 340);
    const title = String(target.title || '').trim().slice(0, 48);
    cleanTarget = {
      type: 'panel-popover',
      panelMode,
      ...(url ? { url } : {}),
      ...(panelMode === 'command' ? { command, cwd: normalizeCwd(target.cwd) } : {}),
      width,
      height,
      ...(title ? { title } : {}),
    };
  } else if (rawType === 'http-action' || rawType === 'http-toggle') {
    const url = normalizeEndpointUrl(target.url || target.postUrl || target.getUrl);
    if (!url) return null;
    const getUrl = normalizeEndpointUrl(target.getUrl || url);
    const toggleUrl = rawType === 'http-toggle' ? normalizeEndpointUrl(target.toggleUrl) : '';
    const method = String(target.method || 'POST').trim().toUpperCase();
    const safeMethod = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'].includes(method) ? method : 'POST';
    const field = String(target.field || 'enabled').trim().slice(0, 64);
    const onLabel = String(target.onLabel || '').trim().slice(0, 24);
    const offLabel = String(target.offLabel || '').trim().slice(0, 24);
    cleanTarget = {
      type: rawType,
      url,
      ...(rawType === 'http-toggle'
        ? {
          getUrl: getUrl || url,
          ...(toggleUrl && toggleUrl !== url ? { toggleUrl } : {}),
          field,
          ...(onLabel ? { onLabel } : {}),
          ...(offLabel ? { offLabel } : {}),
        }
        : { method: safeMethod }),
      ...(target.body !== undefined ? { body: target.body } : {}),
    };
  } else if (rawType === 'prompt') {
    const prompt = String(target.prompt || '').trim().slice(0, 1000);
    if (!prompt) return null;
    cleanTarget = {
      type: 'prompt',
      prompt,
      newSession: target.newSession !== false,
    };
  } else if (rawType === 'open-app') {
    const appId = String(target.appId || '').trim().slice(0, 64);
    if (!appId) return null;
    cleanTarget = { type: 'open-app', appId };
  } else if (rawType === 'command') {
    const command = String(target.command || '').trim().slice(0, 500);
    if (!command) return null;
    cleanTarget = {
      type: 'command',
      command,
      cwd: normalizeCwd(target.cwd),
    };
  }

  if (!cleanTarget) return null;
  const out = { id, name, icon, target: cleanTarget };
  if (tooltip) out.tooltip = tooltip;
  return out;
}

export function sanitizeConfig(raw) {
  const obj = raw && typeof raw === 'object' ? raw : {};

  const seenAppIds = new Set(['workbench', 'workspace']);
  const apps = [];
  if (Array.isArray(obj.apps)) {
    for (let i = 0; i < obj.apps.length && apps.length < 24; i += 1) {
      const app = sanitizeApp(obj.apps[i], i);
      if (!app || seenAppIds.has(app.id)) continue;
      seenAppIds.add(app.id);
      apps.push(app);
    }
  }

  const seenWidgetIds = new Set();
  const widgets = [];
  if (Array.isArray(obj.widgets)) {
    for (let i = 0; i < obj.widgets.length && widgets.length < 12; i += 1) {
      const w = sanitizeWidget(obj.widgets[i], i);
      if (!w || seenWidgetIds.has(w.id)) continue;
      seenWidgetIds.add(w.id);
      widgets.push(w);
    }
  }

  const seenActionIds = new Set();
  const actions = [];
  if (Array.isArray(obj.actions)) {
    for (let i = 0; i < obj.actions.length && actions.length < 12; i += 1) {
      const a = sanitizeAction(obj.actions[i], i);
      if (!a || seenActionIds.has(a.id)) continue;
      seenActionIds.add(a.id);
      actions.push(a);
    }
  }

  const n = obj.notifications && typeof obj.notifications === 'object' ? obj.notifications : {};
  const showLocal = typeof n.showLocalSessions === 'boolean'
    ? n.showLocalSessions
    : (typeof n.showPiFacts === 'boolean' ? n.showPiFacts : DEFAULT_NOTIFICATIONS.showLocalSessions);

  const notifications = {
    enabled: typeof n.enabled === 'boolean' ? n.enabled : DEFAULT_NOTIFICATIONS.enabled,
    backgroundOnly: typeof n.backgroundOnly === 'boolean' ? n.backgroundOnly : DEFAULT_NOTIFICATIONS.backgroundOnly,
    showLocalSessions: showLocal,
    showSystemMem: typeof n.showSystemMem === 'boolean' ? n.showSystemMem : DEFAULT_NOTIFICATIONS.showSystemMem,
  };

  const validAppRefs = new Set(apps.map((a) => `app:${a.id}`));
  const validActionRefs = new Set(actions.map((a) => `action:${a.id}`));
  const leftOrder = [];
  const seenRefs = new Set();
  if (Array.isArray(obj.leftOrder)) {
    for (const rawRef of obj.leftOrder) {
      const ref = String(rawRef || '').trim();
      if (!ref || seenRefs.has(ref)) continue;
      if (validAppRefs.has(ref) || validActionRefs.has(ref)) {
        seenRefs.add(ref);
        leftOrder.push(ref);
      }
    }
  }
  for (const a of apps) {
    const ref = `app:${a.id}`;
    if (!seenRefs.has(ref)) {
      seenRefs.add(ref);
      leftOrder.push(ref);
    }
  }
  for (const a of actions) {
    const ref = `action:${a.id}`;
    if (!seenRefs.has(ref)) {
      seenRefs.add(ref);
      leftOrder.push(ref);
    }
  }

  return {
    version: 2,
    apps,
    widgets,
    actions,
    leftOrder,
    notifications,
  };
}

export function createConfigStore(options = {}) {
  const configPath = options.configPath || options.configFile || resolveConfigPath(options.dshHome);
  let cached = null;

  function persist(cfg) {
    fs.mkdirSync(path.dirname(configPath), { recursive: true });
    const tmp = `${configPath}.${process.pid}.${Date.now()}.tmp`;
    fs.writeFileSync(tmp, `${JSON.stringify(cfg, null, 2)}\n`, 'utf8');
    try {
      fs.renameSync(tmp, configPath);
    } catch {
      fs.copyFileSync(tmp, configPath);
      try { fs.unlinkSync(tmp); } catch { /* ignore */ }
    }
  }

  function load() {
    if (cached) return cached;
    try {
      if (fs.existsSync(configPath)) {
        const parsed = JSON.parse(fs.readFileSync(configPath, 'utf8'));
        cached = sanitizeConfig(parsed);
        return cached;
      }
    } catch {
      // Fall through to fresh initialization
    }

    cached = sanitizeConfig({
      version: 2,
      apps: [],
      widgets: [],
      actions: [],
      notifications: { ...DEFAULT_NOTIFICATIONS },
    });
    try {
      persist(cached);
    } catch {
      // Non-fatal in read-only test environments
    }
    return cached;
  }

  function update(patch = {}) {
    const current = load();
    const nextNotif = patch.notifications && typeof patch.notifications === 'object'
      ? { ...current.notifications, ...patch.notifications }
      : current.notifications;

    // Only re-slot in-place when caller passes a pure permutation (legacy group reorder);
    // additions/deletions keep surviving interleaved positions intact via sanitizeConfig().
    const isSameIdSet = (prevList, nextRefs) => {
      if (prevList.length !== nextRefs.length) return false;
      const set = new Set(prevList);
      return nextRefs.every((r) => set.has(r));
    };
    let nextLeftOrder = patch.leftOrder !== undefined ? patch.leftOrder : [...(current.leftOrder || [])];
    if (patch.leftOrder === undefined) {
      if (Array.isArray(patch.apps)) {
        const prevAppRefs = (current.apps || []).map((a) => `app:${a.id}`);
        const nextAppRefs = patch.apps.map((a) => `app:${String(a?.id || '').trim()}`).filter((r) => r.length > 4);
        if (isSameIdSet(prevAppRefs, nextAppRefs)) {
          let cursor = 0;
          nextLeftOrder = nextLeftOrder.map((ref) => (ref.startsWith('app:') && cursor < nextAppRefs.length ? nextAppRefs[cursor++] : ref));
        }
      }
      if (Array.isArray(patch.actions)) {
        const prevActionRefs = (current.actions || []).map((a) => `action:${a.id}`);
        const nextActionRefs = patch.actions.map((a) => `action:${String(a?.id || '').trim()}`).filter((r) => r.length > 7);
        if (isSameIdSet(prevActionRefs, nextActionRefs)) {
          let cursor = 0;
          nextLeftOrder = nextLeftOrder.map((ref) => (ref.startsWith('action:') && cursor < nextActionRefs.length ? nextActionRefs[cursor++] : ref));
        }
      }
    }

    const next = sanitizeConfig({
      ...current,
      ...(patch.apps !== undefined ? { apps: patch.apps } : {}),
      ...(patch.widgets !== undefined ? { widgets: patch.widgets } : {}),
      ...(patch.actions !== undefined ? { actions: patch.actions } : {}),
      leftOrder: nextLeftOrder,
      notifications: nextNotif,
    });
    cached = next;
    persist(next);
    return next;
  }

  function reload() {
    cached = null;
    return load();
  }

  return {
    configPath,
    load,
    update,
    reload,
  };
}
