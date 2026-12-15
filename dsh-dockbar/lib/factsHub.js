/** Combines workbench, local app, and terminal activity for the dockbar. */
import path from 'node:path';
import { isLocalWebUrl } from './localService.js';
import { collectSystemMetrics } from './systemMetrics.js';

const MAX_NOTIFICATIONS = 40;
const LOCAL_POLL_MS = 2500;
const NON_SESSION_BACKOFF_MS = 60_000;
const TELEMETRY_POLL_MS = 4000;
const MAX_IDLE_LOCAL_SESSIONS = 16;

const PENDING_LABELS = Object.freeze({
  approval: '等待审批',
  'plan-review': '方案待确认',
  question: '等待你的回答',
});

function pickDshTitle(entry, id) {
  const t = String(entry.displayTitle || entry.title || '').trim();
  if (t) return t;
  if (entry.cwd) {
    const base = path.basename(entry.cwd);
    if (base) return base;
  }
  return `会话 ${String(id || '').slice(0, 6)}`;
}

function extractSessionIdFromUrl(rawUrl) {
  const s = String(rawUrl || '').trim();
  if (!s) return '';
  try {
    const u = new URL(s);
    const q = u.searchParams.get('session')
      || u.searchParams.get('sessionId')
      || u.searchParams.get('sid')
      || '';
    return String(q).trim();
  } catch {
    return '';
  }
}

export function createFactsHub(options = {}) {
  const configStore = options.configStore;
  const telemetryUrl = options.telemetryUrl || '';
  const fetchFn = options.fetchFn !== undefined ? options.fetchFn : (typeof fetch === 'function' ? fetch : null);
  const now = options.now || options.nowFn || (() => Date.now());
  const enableTimers = options.enableTimers !== false;

  /** @type {Map<string, any>} */
  const dshSessions = new Map();
  /** @type {Map<string, any>} key = `${appId}:${sessionId}` */
  const localWebSessions = new Map();
  /** @type {Map<string, { online: boolean, lastCheckedAt: number, runningCount: number }>} */
  const localWebStatus = new Map();
  /** @type {Map<string, any>} appId -> terminal snapshot */
  const terminalStates = new Map();
  /** @type {Map<string, number>} appId -> next probe ts for non-session local apps */
  const nonSessionBackoffUntil = new Map();
  /** @type {Map<string, { visible: boolean, activeAppId: string, activeUrl: string, activeSessionId: string, updatedAt: number }>} */
  const clientViewports = new Map();

  let telemetry = null;
  let widgetSnapshots = [];
  let actionStates = {};
  let runtimeActions = [];
  let pluginCatalog = { profileName: '', installedPlugins: [], suggestedActions: [], suggestedWidgets: [] };
  let visitState = {};
  /** @type {Array<any>} */
  let notifications = [];
  /** @type {Set<Function>} */
  const listeners = new Set();

  let localPollTimer = null;
  let telemetryTimer = null;
  let localPollInFlight = false;

  function emit(kind, payload) {
    for (const fn of listeners) {
      try {
        fn(kind, payload);
      } catch {
        // Isolate subscriber errors
      }
    }
  }

  function pushNotification(notif) {
    const item = {
      id: notif.id || `n-${now()}-${Math.random().toString(36).slice(2, 7)}`,
      source: notif.source || 'dsh',
      appId: notif.appId || 'workbench',
      sessionId: notif.sessionId || '',
      kind: notif.kind || 'info',
      title: String(notif.title || '工作台'),
      body: String(notif.body || ''),
      ts: notif.ts || now(),
      read: false,
    };
    const existingIdx = notifications.findIndex((n) => n.id === item.id);
    if (existingIdx >= 0) return;
    // Supersede any older unread notification for the exact same (source, appId, sessionId, kind)
    // so repeated background completions keep one crisp, latest entry and Bell count stays 1:1.
    const dedupable = item.sessionId && (item.kind === 'completed' || item.kind === 'local-completed' || item.kind === 'terminal-completed' || item.kind === 'pending');
    const filtered = dedupable
      ? notifications.filter((n) => !(
        !n.read
        && n.source === item.source
        && n.appId === item.appId
        && n.sessionId === item.sessionId
        && n.kind === item.kind
      ))
      : notifications;
    notifications = [item, ...filtered].slice(0, MAX_NOTIFICATIONS);
    emit('notification', item);
    emit('state', getSnapshot());
  }

  function ensureDshEntry(sessionId) {
    let entry = dshSessions.get(sessionId);
    if (!entry) {
      entry = {
        sessionId,
        status: 'idle',
        title: '',
        displayTitle: '',
        cwd: '',
        pendingInteraction: '',
        completed: false,
        runningSince: null,
        finishedAt: null,
        selectedBy: new Set(),
      };
      dshSessions.set(sessionId, entry);
    }
    return entry;
  }

  function unwrapAgentPayload(arg1, arg2) {
    if (arg1 && typeof arg1 === 'object' && arg1.agent && typeof arg1.agent === 'object') {
      return { agent: arg1.agent, status: arg1.status !== undefined ? arg1.status : arg2 };
    }
    return { agent: arg1, status: arg2 };
  }

  function extractAgentSessionId(agent) {
    if (!agent || typeof agent !== 'object') return '';
    return String(agent.id || agent.session?.id || agent.sessionId || '').trim();
  }

  function extractAgentCwd(agent) {
    if (!agent || typeof agent !== 'object') return '';
    return String(agent.cwd || agent.options?.cwd || agent.session?.header?.cwd || '').trim();
  }

  function isSubagent(agent) {
    if (!agent || typeof agent !== 'object') return false;
    const header = agent.session?.header;
    return (
      agent.parentId !== undefined
      || agent.origin === 'subagent'
      || header?.origin === 'subagent'
      || Boolean(header?.parentSession)
    );
  }

  function onAgentCreated(payload) {
    const { agent } = unwrapAgentPayload(payload);
    const id = extractAgentSessionId(agent);
    if (!id || isSubagent(agent)) return;
    const entry = ensureDshEntry(id);
    const cwd = extractAgentCwd(agent);
    if (cwd) entry.cwd = cwd;
    if (typeof agent.title === 'string' && agent.title) entry.title = agent.title;
    if (agent.status === 'running') {
      entry.status = 'running';
      entry.runningSince = entry.runningSince || now();
      entry.finishedAt = null;
      entry.completed = false;
    }
    emit('state', getSnapshot());
  }

  function onAgentStatus(payload, legacyStatus) {
    const { agent, status } = unwrapAgentPayload(payload, legacyStatus);
    const id = extractAgentSessionId(agent);
    if (!id || isSubagent(agent)) return;
    const entry = ensureDshEntry(id);
    const cwd = extractAgentCwd(agent);
    if (cwd && !entry.cwd) entry.cwd = cwd;
    const prevStatus = entry.status;
    const resolvedStatus = typeof status === 'string'
      ? status
      : (typeof status?.status === 'string' ? status.status : agent?.status);
    const nextStatus = resolvedStatus === 'running' ? 'running' : 'idle';
    const ts = now();

    if (nextStatus === 'running') {
      entry.status = 'running';
      entry.runningSince = entry.runningSince || ts;
      entry.finishedAt = null;
      entry.completed = false;
    } else {
      entry.status = 'idle';
      entry.runningSince = null;
      if (prevStatus === 'running') {
        entry.finishedAt = ts;
        const selected = entry.selectedBy.size > 0;
        if (!selected && !entry.pendingInteraction) {
          entry.completed = true;
          pushNotification({
            id: `dsh-done:${id}:${ts}`,
            source: 'dsh',
            appId: 'workbench',
            sessionId: id,
            kind: 'completed',
            title: '工作台 · 任务已完成',
            body: pickDshTitle(entry, id),
            ts,
          });
        }
      }
    }
    emit('state', getSnapshot());
  }

  function onAgentDisposed(payload) {
    const { agent } = unwrapAgentPayload(payload);
    const id = extractAgentSessionId(agent);
    if (!id || isSubagent(agent)) return;
    const entry = dshSessions.get(id);
    if (!entry) return;
    entry.status = 'idle';
    entry.runningSince = null;
    entry.pendingInteraction = '';
    entry.selectedBy.clear();
    emit('state', getSnapshot());
  }

  function applyClientSync({ sessionId, clientId, fields } = {}) {
    if (!sessionId || !fields || typeof fields !== 'object') return;
    const id = String(sessionId);
    const cid = String(clientId || 'default');
    const entry = ensureDshEntry(id);
    let changed = false;

    if (typeof fields.title === 'string' && fields.title !== entry.title) {
      entry.title = fields.title;
      changed = true;
    }
    if (typeof fields.displayTitle === 'string' && fields.displayTitle !== entry.displayTitle) {
      entry.displayTitle = fields.displayTitle;
      changed = true;
    }
    if (typeof fields.cwd === 'string' && fields.cwd !== entry.cwd) {
      entry.cwd = fields.cwd;
      changed = true;
    }

    if (fields.pendingInteraction !== undefined) {
      const nextPending = (fields.pendingInteraction === 'approval' || fields.pendingInteraction === 'plan-review' || fields.pendingInteraction === 'question')
        ? fields.pendingInteraction
        : '';
      if (nextPending !== entry.pendingInteraction) {
        const prevPending = entry.pendingInteraction;
        entry.pendingInteraction = nextPending;
        changed = true;
        if (nextPending && !prevPending) {
          const ts = now();
          pushNotification({
            id: `dsh-pending:${id}:${nextPending}:${ts}`,
            source: 'dsh',
            appId: 'workbench',
            sessionId: id,
            kind: 'pending',
            title: `工作台 · ${PENDING_LABELS[nextPending] || '需要确认'}`,
            body: pickDshTitle(entry, id),
            ts,
          });
        } else if (!nextPending && prevPending) {
          // User resolved the pending interaction (from any entry point): clear any pending notifications
          for (const n of notifications) {
            if (n.source === 'dsh' && n.sessionId === id && n.kind === 'pending' && !n.read) {
              n.read = true;
            }
          }
        }
      }
    }

    // Client-side running mirror (belt-and-suspenders alongside host `agent/status`)
    if (typeof fields.running === 'boolean') {
      const nextStatus = fields.running ? 'running' : 'idle';
      if (nextStatus !== entry.status) {
        const prevStatus = entry.status;
        const ts = now();
        entry.status = nextStatus;
        changed = true;
        if (nextStatus === 'running') {
          entry.runningSince = entry.runningSince || ts;
          entry.finishedAt = null;
          entry.completed = false;
        } else {
          entry.runningSince = null;
          if (prevStatus === 'running') {
            entry.finishedAt = ts;
            const willBeSelected = fields.selected === true || (fields.selected !== false && entry.selectedBy.size > 0);
            if (!willBeSelected && !entry.pendingInteraction) {
              entry.completed = true;
              pushNotification({
                id: `dsh-done:${id}:${ts}`,
                source: 'dsh',
                appId: 'workbench',
                sessionId: id,
                kind: 'completed',
                title: '工作台 · 任务已完成',
                body: pickDshTitle(entry, id),
                ts,
              });
            }
          }
        }
      }
    }

    if (fields.selected === true) {
      if (!entry.selectedBy.has(cid)) {
        entry.selectedBy.add(cid);
        changed = true;
      }
      if (entry.completed) {
        entry.completed = false;
        changed = true;
      }
      for (const n of notifications) {
        if (n.source === 'dsh' && n.sessionId === id && !n.read) {
          n.read = true;
          changed = true;
        }
      }
    } else if (fields.selected === false) {
      if (entry.selectedBy.delete(cid)) {
        changed = true;
      }
    }

    if (changed) emit('state', getSnapshot());
  }

  function isLocalSessionViewed(appId, sessionId) {
    if (!appId) return false;
    const sid = String(sessionId || '');
    for (const vp of clientViewports.values()) {
      if (!vp || !vp.visible) continue;
      if (vp.activeAppId !== appId) continue;
      if (!vp.activeSessionId || !sid || vp.activeSessionId === sid) return true;
    }
    return false;
  }

  function updateClientViewport({ clientId, visible, activeAppId, activeUrl, activeSessionId } = {}) {
    const cid = String(clientId || 'default');
    const urlStr = typeof activeUrl === 'string' ? activeUrl.trim() : '';
    const appIdStr = String(activeAppId || 'workbench').trim() || 'workbench';
    const resolvedSid = String(activeSessionId || extractSessionIdFromUrl(urlStr) || '').trim();
    const isVis = visible !== false;
    if (!isVis) {
      clientViewports.delete(cid);
    } else {
      clientViewports.set(cid, {
        visible: true,
        activeAppId: appIdStr,
        activeUrl: urlStr,
        activeSessionId: resolvedSid,
        updatedAt: now(),
      });
      if (clientViewports.size > 16) {
        let oldestKey = '';
        let oldestTs = Infinity;
        for (const [k, v] of clientViewports.entries()) {
          if (k !== cid && (v?.updatedAt || 0) < oldestTs) {
            oldestTs = v?.updatedAt || 0;
            oldestKey = k;
          }
        }
        if (oldestKey) clientViewports.delete(oldestKey);
      }
    }

    let changed = false;
    if (isVis && appIdStr !== 'workbench') {
      for (const entry of localWebSessions.values()) {
        if (entry.appId !== appIdStr || !entry.completed) continue;
        if (!resolvedSid || entry.sessionId === resolvedSid) {
          entry.completed = false;
          changed = true;
        }
      }
      for (const n of notifications) {
        if (n.read || n.kind === 'pending') continue;
        if ((n.source === 'local' || n.source === 'pi') && n.appId === appIdStr) {
          if (!resolvedSid || !n.sessionId || n.sessionId === resolvedSid) {
            n.read = true;
            changed = true;
          }
        }
      }
    }
    if (changed) emit('state', getSnapshot());
  }

  /** Adopt a single `GET /api/sessions` payload from one configured local Web app. */
  function adoptLocalSessionsResponse(app, body) {
    if (!app || !body || !Array.isArray(body.sessions) || !Array.isArray(body.runningSessionIds)) return false;
    const ts = now();
    const runningSet = new Set(body.runningSessionIds.map(String));
    const candidates = new Map();
    for (const item of body.sessions) {
      if (!item || item.id === undefined || item.id === null) continue;
      candidates.set(String(item.id), item);
    }
    for (const id of runningSet) {
      if (!candidates.has(id)) candidates.set(id, null);
    }

    let changed = false;
    const prevAppState = localWebStatus.get(app.id);
    if (!prevAppState || prevAppState.online !== true || prevAppState.runningCount !== runningSet.size || prevAppState.supportsSessions !== true) {
      localWebStatus.set(app.id, { online: true, lastCheckedAt: ts, runningCount: runningSet.size, supportsSessions: true });
      changed = true;
    } else {
      prevAppState.lastCheckedAt = ts;
    }

    for (const [sid, item] of candidates) {
      const key = `${app.id}:${sid}`;
      const isRunning = runningSet.has(sid);
      const prev = localWebSessions.get(key);
      // Avoid flooding historical sessions: only track currently running or already-tracked sessions
      if (!prev && !isRunning) continue;

      const title = String(item?.name || prev?.title || (item?.cwd ? path.basename(item.cwd) : '') || sid.slice(0, 8)).trim();
      const cwd = String(item?.cwd || prev?.cwd || '').trim();

      if (isRunning) {
        if (!prev || prev.status !== 'running' || prev.title !== title) {
          localWebSessions.set(key, {
            key,
            appId: app.id,
            appName: app.name || '本地应用',
            sessionId: sid,
            status: 'running',
            title,
            cwd,
            runningSince: prev?.runningSince || ts,
            finishedAt: null,
            completed: false,
          });
          changed = true;
        }
      } else if (prev && prev.status === 'running') {
        // running -> idle transition! Suppress unread badge/notification if the user is already viewing this session.
        const viewedNow = isLocalSessionViewed(app.id, sid);
        const nextEntry = {
          ...prev,
          status: 'idle',
          title,
          cwd,
          runningSince: null,
          finishedAt: ts,
          completed: !viewedNow,
        };
        localWebSessions.set(key, nextEntry);
        changed = true;
        if (!viewedNow) {
          pushNotification({
            id: `local-done:${app.id}:${sid}:${ts}`,
            source: 'local',
            appId: app.id,
            sessionId: sid,
            kind: 'local-completed',
            title: `${app.name || '本地应用'} · 任务已完成`,
            body: title,
            ts,
          });
        }
      } else if (prev && prev.title !== title) {
        prev.title = title;
        changed = true;
      }
    }

    // Remove deleted sessions and cap idle entries
    for (const [key, entry] of [...localWebSessions.entries()]) {
      if (entry.appId === app.id && !candidates.has(entry.sessionId)) {
        localWebSessions.delete(key);
        changed = true;
      }
    }
    const idleKeys = [...localWebSessions.values()]
      .filter((e) => e.appId === app.id && e.status !== 'running' && !e.completed)
      .sort((a, b) => (b.finishedAt || 0) - (a.finishedAt || 0));
    if (idleKeys.length > MAX_IDLE_LOCAL_SESSIONS) {
      for (const stale of idleKeys.slice(MAX_IDLE_LOCAL_SESSIONS)) {
        localWebSessions.delete(stale.key);
        changed = true;
      }
    }

    return changed;
  }

  /**
   * Poll configured local Web apps (loopback `web` / `piweb` apps):
   * - Automatically detects `/api/sessions` compatible apps (`{ sessions, runningSessionIds }`)
   *   and tracks online/offline + running -> idle completions without any special user config.
   * - Non-session local apps (e.g. Vite/Next dev servers) back off `/api/sessions` for 60s
   *   after a 404/non-matching payload while keeping online reachability light.
   */
  async function pollLocalWebApps() {
    const cfg = configStore?.load?.();
    const enabled = cfg?.notifications?.showLocalSessions !== false;
    const localApps = enabled
      ? (cfg?.apps || []).filter((a) => a.url && (a.kind === 'piweb' || (a.kind === 'web' && isLocalWebUrl(a.url))))
      : [];
    const activeAppIds = new Set(localApps.map((a) => a.id));

    let changed = false;
    for (const key of [...localWebStatus.keys()]) {
      if (!activeAppIds.has(key)) {
        localWebStatus.delete(key);
        nonSessionBackoffUntil.delete(key);
        changed = true;
      }
    }
    for (const [key, entry] of [...localWebSessions.entries()]) {
      if (!activeAppIds.has(entry.appId)) {
        localWebSessions.delete(key);
        changed = true;
      }
    }

    if (!enabled || !fetchFn || localApps.length === 0) {
      if (changed) emit('state', getSnapshot());
      return;
    }
    if (localPollInFlight) return;
    localPollInFlight = true;

    try {
      const ts = now();
      await Promise.all(localApps.map(async (app) => {
        const backoffUntil = nonSessionBackoffUntil.get(app.id) || 0;
        const skipSessionsProbe = app.kind !== 'piweb' && backoffUntil > ts;
        try {
          if (!skipSessionsProbe) {
            const endpoint = new URL('/api/sessions', app.url).toString();
            const res = await fetchFn(endpoint, {
              headers: { accept: 'application/json' },
              signal: AbortSignal.timeout ? AbortSignal.timeout(1500) : undefined,
            });
            if (res && res.ok) {
              const body = await res.json().catch(() => null);
              if (body && Array.isArray(body.sessions) && Array.isArray(body.runningSessionIds)) {
                nonSessionBackoffUntil.delete(app.id);
                if (adoptLocalSessionsResponse(app, body)) changed = true;
                return;
              }
            }
            if (res && res.status) {
              // Server is alive, just doesn't expose `/api/sessions`
              if (app.kind !== 'piweb') nonSessionBackoffUntil.set(app.id, ts + NON_SESSION_BACKOFF_MS);
              const prev = localWebStatus.get(app.id);
              if (!prev || prev.online !== true || prev.runningCount !== 0) {
                localWebStatus.set(app.id, { online: true, lastCheckedAt: ts, runningCount: 0, supportsSessions: false });
                changed = true;
              }
              return;
            }
          } else {
            // Lightweight reachability ping for ordinary local web apps
            const res = await fetchFn(app.url, {
              method: 'HEAD',
              signal: AbortSignal.timeout ? AbortSignal.timeout(1200) : undefined,
            }).catch(() => null);
            const online = Boolean(res);
            const prev = localWebStatus.get(app.id);
            if (!prev || prev.online !== online) {
              localWebStatus.set(app.id, { online, lastCheckedAt: ts, runningCount: 0, supportsSessions: false });
              changed = true;
            }
            return;
          }
          throw new Error('unreachable');
        } catch {
          const prev = localWebStatus.get(app.id);
          if (!prev || prev.online !== false || prev.runningCount !== 0) {
            localWebStatus.set(app.id, { online: false, lastCheckedAt: ts, runningCount: 0, supportsSessions: prev?.supportsSessions ?? (app.kind === 'piweb') });
            changed = true;
          }
        }
      }));
    } finally {
      localPollInFlight = false;
    }

    if (changed) emit('state', getSnapshot());
  }

  function updateWidgets(list = []) {
    widgetSnapshots = Array.isArray(list) ? list : [];
    emit('state', getSnapshot());
  }

  function updateActionStates(states = {}) {
    actionStates = states && typeof states === 'object' ? states : {};
    emit('state', getSnapshot());
  }

  function updateRuntimeActions(list = []) {
    runtimeActions = Array.isArray(list) ? list : [];
    emit('state', getSnapshot());
  }

  function updateCatalog(cat) {
    if (cat && typeof cat === 'object') {
      pluginCatalog = cat;
      emit('state', getSnapshot());
    }
  }

  function updateVisitState(byAppId, { silent = false } = {}) {
    visitState = byAppId && typeof byAppId === 'object' ? { ...byAppId } : {};
    if (!silent) emit('state', getSnapshot());
  }

  /** Receive live terminal snapshots + completion notifications from terminalHub. */
  function updateTerminals({ terminals = [], notification = null } = {}) {
    terminalStates.clear();
    for (const t of terminals) {
      if (t && t.appId) terminalStates.set(t.appId, t);
    }
    if (notification) {
      pushNotification(notification);
    } else {
      emit('state', getSnapshot());
    }
  }

  async function pollTelemetry() {
    const cfg = configStore?.load?.();
    if (cfg?.notifications?.showSystemMem !== true) {
      if (telemetry !== null) {
        telemetry = null;
        emit('state', getSnapshot());
      }
      return;
    }
    if (!telemetryUrl) {
      try {
        const next = await collectSystemMetrics({ now });
        if (next && (!telemetry || telemetry.text !== next.text || telemetry.level !== next.level || telemetry.detail !== next.detail)) {
          telemetry = next;
          emit('state', getSnapshot());
        }
      } catch { /* ignore */ }
      return;
    }
    if (!fetchFn) return;
    try {
      const res = await fetchFn(telemetryUrl, {
        headers: { accept: 'application/json' },
        signal: AbortSignal.timeout ? AbortSignal.timeout(1200) : undefined,
      });
      if (!res || !res.ok) throw new Error('bad status');
      const data = await res.json();
      const memPct = data?.memPct ?? data?.mem?.pct;
      const diskAvailGB = data?.diskAvailGB ?? data?.disk?.availGB;
      if (memPct === undefined && diskAvailGB === undefined) return;
      const next = {
        level: data?.level === 'warn' ? 'warn' : 'ok',
        text: `内存 ${memPct ?? '--'}% · 盘 ${diskAvailGB ?? '--'}G`,
        detail: data?.memUsedGB !== undefined
          ? `内存 ${data.memUsedGB}/${data.memTotalGB} GB · 磁盘剩余 ${diskAvailGB} GB`
          : '',
        updatedAt: now(),
      };
      if (!telemetry || telemetry.text !== next.text || telemetry.level !== next.level) {
        telemetry = next;
        emit('state', getSnapshot());
      }
    } catch {
      if (telemetry !== null) {
        telemetry = null;
        emit('state', getSnapshot());
      }
    }
  }

  function ack({ source, appId, sessionId, notificationId, all, dismiss } = {}) {
    let changed = false;
    const ackedTerminalIds = new Set();

    const clearLinkedSource = (src, targetAppId, targetSessionId) => {
      const normSrc = src === 'pi' ? 'local' : src;
      const sid = targetSessionId ? String(targetSessionId) : '';
      const aid = targetAppId ? String(targetAppId) : '';

      if (normSrc === 'dsh' && sid) {
        const e = dshSessions.get(sid);
        if (e && e.completed) { e.completed = false; changed = true; }
        for (const n of notifications) {
          if (n.source === 'dsh' && n.sessionId === sid && !n.read) {
            n.read = true; changed = true;
          }
        }
      }
      if (normSrc === 'local' && (sid || aid)) {
        for (const e of localWebSessions.values()) {
          if (((sid && e.sessionId === sid) || (!sid && aid && e.appId === aid)) && e.completed) {
            e.completed = false;
            changed = true;
          }
        }
        for (const n of notifications) {
          if ((n.source === 'local' || n.source === 'pi') && !n.read) {
            if ((sid && n.sessionId === sid) || (!sid && aid && n.appId === aid)) {
              n.read = true; changed = true;
            }
          }
        }
      }
      if (normSrc === 'terminal' && (sid || aid)) {
        const termId = sid || aid;
        const t = terminalStates.get(termId);
        if (t && t.completed) { t.completed = false; changed = true; }
        ackedTerminalIds.add(termId);
        for (const n of notifications) {
          if (n.source === 'terminal' && (n.sessionId === termId || n.appId === termId) && !n.read) {
            n.read = true; changed = true;
          }
        }
      }
    };

    if (all) {
      for (const e of dshSessions.values()) {
        if (e.completed) { e.completed = false; changed = true; }
      }
      for (const e of localWebSessions.values()) {
        if (e.completed) { e.completed = false; changed = true; }
      }
      for (const [tid, t] of terminalStates.entries()) {
        if (t.completed) { t.completed = false; changed = true; }
        ackedTerminalIds.add(tid);
      }
      for (const n of notifications) {
        if (!n.read) { n.read = true; changed = true; }
      }
    } else {
      let resolvedSource = source;
      let resolvedAppId = appId;
      let resolvedSessionId = sessionId;

      if (notificationId) {
        const idx = notifications.findIndex((n) => n.id === notificationId);
        if (idx >= 0) {
          const targetNotif = notifications[idx];
          if (!resolvedSource) resolvedSource = targetNotif.source;
          if (!resolvedAppId) resolvedAppId = targetNotif.appId;
          if (!resolvedSessionId) resolvedSessionId = targetNotif.sessionId;
          if (dismiss) {
            notifications.splice(idx, 1);
            changed = true;
          } else if (!targetNotif.read) {
            targetNotif.read = true;
            changed = true;
          }
        }
      }

      if (resolvedSource) {
        clearLinkedSource(resolvedSource, resolvedAppId, resolvedSessionId);
      } else if (resolvedAppId && resolvedAppId !== 'workbench') {
        // Direct click on a Dockbar app tab: clear all unread/completed state for that app everywhere
        const aid = String(resolvedAppId);
        if (terminalStates.has(aid)) {
          clearLinkedSource('terminal', aid, aid);
        }
        clearLinkedSource('local', aid, '');
        for (const n of notifications) {
          if (n.appId === aid && !n.read) {
            n.read = true;
            changed = true;
          }
        }
      }
    }

    if (changed) emit('state', getSnapshot());
    return { changed, ackedTerminalIds: [...ackedTerminalIds] };
  }

  function clearNotifications() {
    notifications = [];
    emit('state', getSnapshot());
  }

  function getSnapshot() {
    const cfg = configStore?.load?.() || { version: 1, apps: [], notifications: {} };
    const dshList = [];
    const attention = [];
    let dshRunning = 0;
    let dshAttention = 0;

    for (const e of dshSessions.values()) {
      const title = pickDshTitle(e, e.sessionId);
      dshList.push({
        sessionId: e.sessionId,
        status: e.status,
        title,
        cwd: e.cwd,
        pendingInteraction: e.pendingInteraction,
        completed: e.completed,
        runningSince: e.runningSince,
        finishedAt: e.finishedAt,
      });
      if (e.status === 'running') dshRunning += 1;
      if (e.pendingInteraction) {
        dshAttention += 1;
        attention.push({
          key: `dsh-pending:${e.sessionId}`,
          priority: 1,
          source: 'dsh',
          appId: 'workbench',
          sessionId: e.sessionId,
          kind: 'pending',
          badge: PENDING_LABELS[e.pendingInteraction] || '待处理',
          title,
          subtitle: '工作台',
          ts: e.finishedAt || e.runningSince || now(),
        });
      } else if (e.completed) {
        dshAttention += 1;
        attention.push({
          key: `dsh-done:${e.sessionId}`,
          priority: 2,
          source: 'dsh',
          appId: 'workbench',
          sessionId: e.sessionId,
          kind: 'completed',
          badge: '已完成',
          title,
          subtitle: '工作台',
          ts: e.finishedAt || now(),
        });
      }
    }

    const localList = [];
    let localRunning = 0;
    let localUnread = 0;
    for (const p of localWebSessions.values()) {
      localList.push({
        appId: p.appId,
        sessionId: p.sessionId,
        status: p.status,
        title: p.title,
        cwd: p.cwd,
        completed: p.completed,
        runningSince: p.runningSince,
        finishedAt: p.finishedAt,
      });
      if (p.status === 'running') localRunning += 1;
      if (p.completed) {
        localUnread += 1;
        attention.push({
          key: `local-done:${p.appId}:${p.sessionId}`,
          priority: 3,
          source: 'local',
          appId: p.appId,
          sessionId: p.sessionId,
          kind: 'local-completed',
          badge: `${p.appName || '本地应用'} 完成`,
          title: p.title,
          subtitle: p.appName || '本地应用',
          ts: p.finishedAt || now(),
        });
      }
    }

    const terminalList = [];
    let terminalBusy = 0;
    let terminalUnread = 0;
    for (const t of terminalStates.values()) {
      terminalList.push(t);
      if (t.busy) terminalBusy += 1;
      if (t.completed) {
        terminalUnread += 1;
        const badge = t.status === 'exited'
          ? '终端退出'
          : (t.activity === 'awaiting-input' ? '终端回复' : '终端完成');
        attention.push({
          key: `term-done:${t.appId}`,
          priority: 3,
          source: 'terminal',
          appId: t.appId,
          sessionId: t.appId,
          kind: 'terminal-completed',
          badge,
          title: t.name || '终端',
          subtitle: t.lastSignal || (t.cwd ? path.basename(t.cwd) : '终端'),
          ts: t.finishedAt || now(),
        });
      }
    }

    attention.sort((a, b) => (a.priority - b.priority) || ((b.ts || 0) - (a.ts || 0)));
    const pendingCount = attention.filter((a) => a.kind === 'pending').length;
    // Pending interactions are represented live in `attention` / `pendingCount`,
    // so exclude `kind === 'pending'` from unreadNotifications to prevent duplicate display/counting.
    const unreadNotifications = notifications.filter((n) => !n.read && n.kind !== 'pending').length;

    const appStatus = {};
    for (const [id, st] of localWebStatus.entries()) {
      appStatus[id] = { kind: 'local-web', online: st.online, runningCount: st.runningCount };
    }
    for (const [id, t] of terminalStates.entries()) {
      appStatus[id] = {
        kind: 'terminal',
        status: t.status,
        activity: t.activity || 'idle',
        busy: Boolean(t.busy),
        completed: Boolean(t.completed),
        windowTitle: t.windowTitle || '',
        lastSignal: t.lastSignal || '',
        pid: t.pid || null,
      };
    }

    return {
      ts: now(),
      config: cfg,
      summary: {
        dshRunning,
        dshAttention,
        pendingCount,
        localRunning,
        localUnread,
        terminalBusy,
        terminalUnread,
        totalAttention: attention.length,
        unreadNotifications,
      },
      appStatus,
      widgets: widgetSnapshots,
      actionStates,
      runtimeActions,
      catalog: pluginCatalog,
      visitState,
      attention,
      dshSessions: dshList,
      localSessions: localList,
      terminals: terminalList,
      telemetry,
      notifications,
    };
  }

  function start() {
    if (enableTimers) {
      void pollLocalWebApps();
      void pollTelemetry();
      localPollTimer = setInterval(() => { void pollLocalWebApps(); }, LOCAL_POLL_MS);
      localPollTimer.unref?.();
      telemetryTimer = setInterval(() => { void pollTelemetry(); }, TELEMETRY_POLL_MS);
      telemetryTimer.unref?.();
    }
  }

  function dispose() {
    if (localPollTimer) { clearInterval(localPollTimer); localPollTimer = null; }
    if (telemetryTimer) { clearInterval(telemetryTimer); telemetryTimer = null; }
    listeners.clear();
  }

  return {
    start,
    dispose,
    subscribe(fn) {
      listeners.add(fn);
      return () => listeners.delete(fn);
    },
    onAgentCreated,
    onAgentStatus,
    onAgentDisposed,
    applyClientSync,
    updateClientViewport,
    adoptLocalSessionsResponse,
    pollLocalWebApps,
    updateTerminals,
    updateWidgets,
    updateActionStates,
    updateRuntimeActions,
    updateCatalog,
    updateVisitState,
    pushNotification,
    pollTelemetry,
    ack,
    clearNotifications,
    getSnapshot,
    emitConfigChanged() {
      const cfg = configStore?.load?.();
      if (cfg?.notifications?.showSystemMem !== true) {
        telemetry = null;
      } else {
        void pollTelemetry();
      }
      void pollLocalWebApps();
      emit('state', getSnapshot());
    },
  };
}
