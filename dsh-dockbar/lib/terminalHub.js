/** Keeps PTY sessions alive through DSH subprocess services while the UI switches views. */
import os from 'node:os';
import { resolveExistingCwd } from './configStore.js';

const MAX_SCROLLBACK_CHARS = 128 * 1024;
const ACTIVITY_POLL_MS = 1200;
const BUSY_MIN_DURATION_MS = 1500;
const DEFAULT_QUIET_MS = 3500;
const MIN_TURN_VISIBLE_CHARS = 24;

const SPINNER_TITLE_RE = /[⠋⠙⠹⠸⠼⠴⠦⠧⠇⠏◐◓◑◒⣾⣽⣻⢿⡿⣟⣯⣷✳✽✢✶✻✺]/;
const BUSY_TITLE_WORD_RE = /\b(thinking|working|running|generating|streaming)\b/i;

const SPECIAL_KEYS = Object.freeze({
  enter: '\r',
  return: '\r',
  tab: '\t',
  escape: '\x1b',
  esc: '\x1b',
  'ctrl+c': '\x03',
  'ctrl+d': '\x04',
  'ctrl+z': '\x1a',
  'ctrl+l': '\x0c',
  up: '\x1b[A',
  down: '\x1b[B',
  right: '\x1b[C',
  left: '\x1b[D',
  space: ' ',
  backspace: '\x7f',
});

function defaultShellArgv(subprocess) {
  try {
    const envInfo = typeof subprocess?.terminalEnvironment === 'function'
      ? subprocess.terminalEnvironment()
      : null;
    if (envInfo?.platform === 'windows') {
      return [envInfo.defaultShell || process.env.COMSPEC || 'powershell.exe'];
    }
    const sh = envInfo?.defaultShell || process.env.SHELL || '/bin/zsh';
    return [sh, '-l'];
  } catch {
    return process.platform === 'win32'
      ? [process.env.COMSPEC || 'powershell.exe']
      : [process.env.SHELL || '/bin/zsh', '-l'];
  }
}

/**
 * Strip ANSI / OSC / CSI escape sequences and normalize `\r` line overwrites
 * so DSH Agent reads clean, compact, human-readable terminal text.
 */
export function stripAnsi(raw) {
  let s = String(raw || '');
  // Strip OSC sequences: ESC ] ... (BEL | ST)
  s = s.replace(/\x1b\][^\x07\x1b]*(?:\x07|\x1b\\)/g, '');
  // Strip DCS / APC / PM / SOS sequences: ESC [PX^_] ... ST
  s = s.replace(/\x1b[PX^_][\s\S]*?\x1b\\/g, '');
  // Strip CSI sequences: ESC [ ... final byte
  s = s.replace(/\x1b\[[0-?]*[ -/]*[@-~]/g, '');
  // Strip 2-byte ESC sequences & charset designations
  s = s.replace(/\x1b[@-Z\\-_]/g, '');
  s = s.replace(/\x1b[()][0-9A-Za-z]/g, '');
  // Strip BEL / NUL / other non-whitespace C0 control chars except \n, \r, \t, \b
  s = s.replace(/[\x00-\x07\x0b\x0c\x0e-\x1f\x7f]/g, '');
  // Normalize CRLF -> LF, then resolve bare \r overwrites (progress bars / spinners)
  s = s.replace(/\r\n/g, '\n');
  const lines = s.split('\n').map((line) => {
    if (!line.includes('\r')) return line;
    const parts = line.split('\r');
    let cur = '';
    for (const part of parts) {
      if (part.length > 0) cur = part;
    }
    return cur;
  });
  return lines.join('\n').replace(/\n{4,}/g, '\n\n\n');
}

/**
 * Stateful streaming parser for terminal notification / title escape sequences:
 * - OSC 9  (iTerm2 / Claude Code / Codex notification)
 * - OSC 99 (Kitty notification)
 * - OSC 777;notify;title;body (rxvt / modern CLI notification)
 * - OSC 0 / 2 (Window title -> spinner detection)
 * - Standalone BEL (\x07 outside OSC)
 */
export function parseTerminalSignals(chunk, state) {
  const signals = [];
  const text = String(chunk || '');
  let i = 0;

  while (i < text.length) {
    const ch = text[i];

    if (state.inOsc) {
      if (state.oscEsc) {
        state.oscEsc = false;
        if (ch === '\\') {
          emitOsc(state.oscBuf, signals);
          state.inOsc = false;
          state.oscBuf = '';
          i += 1;
          continue;
        }
        state.oscBuf += '\x1b';
      }
      if (ch === '\x07') {
        emitOsc(state.oscBuf, signals);
        state.inOsc = false;
        state.oscBuf = '';
        i += 1;
        continue;
      }
      if (ch === '\x1b') {
        state.oscEsc = true;
        i += 1;
        continue;
      }
      if (state.oscBuf.length < 4096) {
        state.oscBuf += ch;
      } else {
        // Guard against unterminated OSC
        state.inOsc = false;
        state.oscBuf = '';
      }
      i += 1;
      continue;
    }

    if (state.pendingEsc) {
      state.pendingEsc = false;
      if (ch === ']') {
        state.inOsc = true;
        state.oscBuf = '';
        state.oscEsc = false;
        i += 1;
        continue;
      }
    }

    if (ch === '\x1b') {
      state.pendingEsc = true;
      i += 1;
      continue;
    }

    if (ch === '\x07') {
      signals.push({ kind: 'bell', text: '' });
    }
    i += 1;
  }

  return signals;
}

function emitOsc(buf, signals) {
  const sep = buf.indexOf(';');
  if (sep < 0) return;
  const code = buf.slice(0, sep);
  const payload = buf.slice(sep + 1);

  if (code === '0' || code === '2') {
    signals.push({ kind: 'title', title: payload.trim() });
    return;
  }
  if (code === '9') {
    // Ignore OSC 9;4;... progress bar updates from ConEmu/Windows Terminal
    if (payload.startsWith('4;')) return;
    signals.push({ kind: 'osc9', text: payload.trim() });
    return;
  }
  if (code === '99') {
    const semi = payload.indexOf(';');
    const msg = semi >= 0 ? payload.slice(semi + 1).trim() : payload.trim();
    if (msg) signals.push({ kind: 'osc99', text: msg });
    return;
  }
  if (code === '777') {
    const parts = payload.split(';');
    if (parts[0] === 'notify') {
      const title = (parts[1] || '').trim();
      const body = parts.slice(2).join(';').trim();
      signals.push({ kind: 'osc777', title, text: body || title });
    }
  }
}

export function createTerminalHub(options = {}) {
  const subprocess = options.subprocess || null;
  const configStore = options.configStore;
  const onEvent = typeof options.onEvent === 'function' ? options.onEvent : () => {};
  const onConfigChanged = typeof options.onConfigChanged === 'function' ? options.onConfigChanged : () => {};
  const log = options.log || console;
  const nowFn = options.now || options.nowFn || (() => Date.now());
  const enableTimers = options.enableTimers !== false;
  const quietMs = Number(options.quietMs) > 0 ? Number(options.quietMs) : DEFAULT_QUIET_MS;

  /** @type {Map<string, any>} appId -> TerminalRecord */
  const sessions = new Map();
  /** @type {Set<Function>} listeners notified on any output/state change for waitFor() */
  const waiters = new Set();
  let pollTimer = null;

  function notifyWaiters() {
    for (const fn of [...waiters]) {
      try { fn(); } catch { /* ignore */ }
    }
  }

  function getAppConfig(appId) {
    const cfg = configStore?.load?.();
    return (cfg?.apps || []).find((a) => a.id === appId && a.kind === 'terminal') || null;
  }

  function summaryFor(rec) {
    return {
      appId: rec.appId,
      name: rec.name,
      cwd: rec.cwd,
      initCmd: rec.initCmd || '',
      status: rec.status, // 'idle' | 'starting' | 'running' | 'exited' | 'error'
      activity: rec.activity, // 'idle' | 'working' | 'awaiting-input' | 'completed' | 'exited'
      busy: rec.busy || rec.turnActive,
      completed: rec.completed,
      pid: rec.pid || null,
      exitCode: rec.exitCode,
      error: rec.error || '',
      windowTitle: rec.windowTitle || '',
      lastSignal: rec.lastSignal || '',
      startedAt: rec.startedAt || 0,
      finishedAt: rec.finishedAt || 0,
      lastOutputAt: rec.lastOutputAt || 0,
      seq: rec.seq || 0,
    };
  }

  function getSnapshots() {
    return [...sessions.values()].map(summaryFor);
  }

  function listTerminals() {
    const cfg = configStore?.load?.();
    const termApps = (cfg?.apps || []).filter((a) => a.kind === 'terminal');
    return termApps.map((app) => {
      const rec = sessions.get(app.id);
      if (rec) return summaryFor(rec);
      return {
        appId: app.id,
        name: app.name || '终端',
        cwd: resolveExistingCwd(app.cwd),
        initCmd: app.initCmd || '',
        status: 'idle',
        activity: 'idle',
        busy: false,
        completed: false,
        pid: null,
        exitCode: null,
        error: '',
        windowTitle: '',
        lastSignal: '',
        startedAt: 0,
        finishedAt: 0,
        lastOutputAt: 0,
        seq: 0,
      };
    });
  }

  function emitStateChanged(notification = null) {
    try {
      onEvent({ terminals: getSnapshots(), notification });
    } catch {
      // isolate callback errors
    }
    notifyWaiters();
  }

  function broadcastStream(rec, eventName, payload) {
    const line = `event: ${eventName}\ndata: ${JSON.stringify(payload)}\n\n`;
    for (const client of [...rec.clients]) {
      if (client.res.writableEnded || client.res.destroyed) {
        client.close();
        continue;
      }
      try {
        client.res.write(line);
      } catch {
        client.close();
      }
    }
  }

  function appendScrollback(rec, text) {
    if (!text) return;
    rec.scrollback += text;
    if (rec.scrollback.length > MAX_SCROLLBACK_CHARS) {
      rec.scrollback = rec.scrollback.slice(rec.scrollback.length - MAX_SCROLLBACK_CHARS);
    }
  }

  function ensureRecord(app) {
    let rec = sessions.get(app.id);
    if (!rec) {
      rec = {
        appId: app.id,
        name: app.name || '终端',
        cwd: resolveExistingCwd(app.cwd),
        initCmd: String(app.initCmd || '').trim(),
        status: 'idle',
        activity: 'idle',
        busy: false,
        busySince: 0,
        turnActive: false,
        turnStartedAt: 0,
        visibleOutputSinceTurn: 0,
        titleBusy: false,
        titleBusySince: 0,
        windowTitle: '',
        lastSignal: '',
        lastSignalAt: 0,
        completed: false,
        pid: null,
        exitCode: null,
        error: '',
        startedAt: 0,
        finishedAt: 0,
        lastOutputAt: 0,
        lastInputAt: 0,
        seq: 0,
        cols: 120,
        rows: 32,
        scrollback: '',
        parserState: { inOsc: false, oscBuf: '', oscEsc: false, pendingEsc: false },
        handle: null,
        starting: null,
        clients: new Set(),
      };
      sessions.set(app.id, rec);
    } else {
      rec.name = app.name || rec.name;
      rec.cwd = resolveExistingCwd(app.cwd);
      rec.initCmd = String(app.initCmd || '').trim();
    }
    return rec;
  }

  function markTurnDone(rec, { activity = 'completed', signalText = '', kindTitle = '命令已完成' }) {
    const ts = nowFn();
    // Deduplicate bursts of signals within 1.2s
    if (rec.lastSignalAt && (ts - rec.lastSignalAt) < 1200 && rec.completed) {
      return null;
    }
    const elapsed = Math.max(0, ts - (rec.turnStartedAt || rec.busySince || rec.titleBusySince || ts));
    rec.turnActive = false;
    rec.turnStartedAt = 0;
    rec.visibleOutputSinceTurn = 0;
    rec.titleBusy = false;
    rec.titleBusySince = 0;
    rec.activity = activity;
    rec.completed = true;
    rec.finishedAt = ts;
    rec.lastSignalAt = ts;
    rec.lastSignal = signalText || kindTitle;
    rec.seq += 1;

    broadcastStream(rec, 'meta', summaryFor(rec));
    return {
      id: `term-done:${rec.appId}:${ts}`,
      source: 'terminal',
      appId: rec.appId,
      sessionId: rec.appId,
      kind: 'terminal-completed',
      title: `${rec.name} · ${kindTitle}`,
      body: signalText || (elapsed >= 1000 ? `耗时 ${Math.max(1, Math.round(elapsed / 1000))} 秒` : '已就绪，等待继续操作'),
      ts,
      read: false,
    };
  }

  function handleOutputChunk(rec, text) {
    const ts = nowFn();
    rec.lastOutputAt = ts;
    rec.seq += 1;
    appendScrollback(rec, text);
    broadcastStream(rec, 'data', { text });

    const signals = parseTerminalSignals(text, rec.parserState);
    const visible = stripAnsi(text).replace(/\s+/g, '');
    if (rec.turnActive && visible.length > 0) {
      rec.visibleOutputSinceTurn += visible.length;
    }

    let notif = null;
    let metaChanged = false;

    for (const sig of signals) {
      if (sig.kind === 'title') {
        const nextTitle = sig.title;
        if (nextTitle !== rec.windowTitle) {
          rec.windowTitle = nextTitle;
          metaChanged = true;
        }
        const looksBusy = SPINNER_TITLE_RE.test(nextTitle) || BUSY_TITLE_WORD_RE.test(nextTitle);
        if (looksBusy && !rec.titleBusy) {
          rec.titleBusy = true;
          rec.titleBusySince = ts;
          rec.turnActive = true;
          rec.turnStartedAt = rec.turnStartedAt || ts;
          rec.activity = 'working';
          rec.completed = false;
          metaChanged = true;
        } else if (!looksBusy && rec.titleBusy) {
          const dur = ts - (rec.titleBusySince || ts);
          rec.titleBusy = false;
          rec.titleBusySince = 0;
          if (dur >= BUSY_MIN_DURATION_MS) {
            notif = markTurnDone(rec, {
              activity: 'awaiting-input',
              signalText: nextTitle || '本轮回复已完成',
              kindTitle: '回复已完成',
            }) || notif;
            metaChanged = true;
          }
        }
      } else if (sig.kind === 'osc9' || sig.kind === 'osc99' || sig.kind === 'osc777') {
        const msg = sig.text || sig.title || '需要关注';
        const isWaiting = /approv|confirm|permission|input|question|等待|审批|确认/i.test(msg);
        notif = markTurnDone(rec, {
          activity: 'awaiting-input',
          signalText: msg,
          kindTitle: isWaiting ? '等待确认' : '收到终端通知',
        }) || notif;
        metaChanged = true;
      } else if (sig.kind === 'bell') {
        const activeSince = rec.turnStartedAt || rec.busySince || rec.titleBusySince || 0;
        if (activeSince && (ts - activeSince) >= 1200) {
          notif = markTurnDone(rec, {
            activity: 'awaiting-input',
            signalText: rec.windowTitle || '终端响铃提示',
            kindTitle: '需要关注',
          }) || notif;
          metaChanged = true;
        }
      }
    }

    if (metaChanged || notif) {
      broadcastStream(rec, 'meta', summaryFor(rec));
      emitStateChanged(notif);
    } else {
      notifyWaiters();
    }
  }

  async function spawnIntoRecord(rec, dims = {}) {
    if (!subprocess || typeof subprocess.spawnTerminal !== 'function') {
      rec.status = 'error';
      rec.error = '当前 DSH 环境未提供 subprocess.spawnTerminal 服务';
      broadcastStream(rec, 'meta', summaryFor(rec));
      emitStateChanged();
      return { ok: false, message: rec.error };
    }

    if (Number.isFinite(dims.cols) && dims.cols >= 20) rec.cols = Math.min(400, Math.floor(dims.cols));
    if (Number.isFinite(dims.rows) && dims.rows >= 6) rec.rows = Math.min(160, Math.floor(dims.rows));

    const argv = defaultShellArgv(subprocess);
    rec.status = 'starting';
    rec.activity = 'idle';
    rec.error = '';
    rec.exitCode = null;
    rec.busy = false;
    rec.busySince = 0;
    rec.turnActive = false;
    rec.turnStartedAt = 0;
    rec.visibleOutputSinceTurn = 0;
    rec.titleBusy = false;
    rec.titleBusySince = 0;
    rec.completed = false;
    rec.parserState = { inOsc: false, oscBuf: '', oscEsc: false, pendingEsc: false };
    broadcastStream(rec, 'meta', summaryFor(rec));

    try {
      const handle = await subprocess.spawnTerminal({
        argv,
        cwd: rec.cwd,
        env: {
          TERM: 'xterm-256color',
          COLORTERM: 'truecolor',
          LANG: process.env.LANG || 'zh_CN.UTF-8',
        },
        cols: rec.cols,
        rows: rec.rows,
        terminalType: 'xterm-256color',
        shellActivity: true,
        graceMs: 1500,
      });

      rec.handle = handle;
      rec.pid = handle.pid || null;
      rec.status = 'running';
      rec.startedAt = nowFn();
      broadcastStream(rec, 'meta', summaryFor(rec));
      emitStateChanged();

      if (handle.output && typeof handle.output.on === 'function') {
        handle.output.on('data', (chunk) => {
          const text = typeof chunk === 'string' ? chunk : chunk.toString('utf8');
          handleOutputChunk(rec, text);
        });
      }

      if (rec.initCmd) {
        setTimeout(() => {
          if (rec.handle === handle && typeof handle.write === 'function') {
            rec.turnActive = true;
            rec.turnStartedAt = nowFn();
            rec.visibleOutputSinceTurn = 0;
            rec.activity = 'working';
            void handle.write(`${rec.initCmd}\r`).catch(() => {});
            broadcastStream(rec, 'meta', summaryFor(rec));
            emitStateChanged();
          }
        }, 280);
      }

      Promise.resolve(handle.done).then((outcome) => {
        if (rec.handle !== handle) return;
        rec.handle = null;
        rec.pid = null;
        const wasActive = rec.busy || rec.turnActive;
        rec.busy = false;
        rec.busySince = 0;
        rec.turnActive = false;
        rec.turnStartedAt = 0;
        rec.titleBusy = false;
        rec.status = 'exited';
        rec.activity = 'exited';
        rec.exitCode = outcome?.exitCode ?? outcome?.code ?? 0;
        rec.finishedAt = nowFn();
        rec.completed = true;
        rec.lastSignal = `进程已退出 (code ${rec.exitCode ?? 0})`;
        rec.seq += 1;
        const note = `\r\n\x1b[90m[进程已退出，exit code: ${rec.exitCode ?? 0}]\x1b[0m\r\n`;
        appendScrollback(rec, note);
        broadcastStream(rec, 'data', { text: note });
        broadcastStream(rec, 'meta', summaryFor(rec));
        emitStateChanged(wasActive || rec.initCmd
          ? {
            id: `term-exit:${rec.appId}:${rec.finishedAt}`,
            source: 'terminal',
            appId: rec.appId,
            sessionId: rec.appId,
            kind: 'terminal-completed',
            title: `${rec.name} · 进程已结束`,
            body: `退出码 ${rec.exitCode ?? 0}`,
            ts: rec.finishedAt,
            read: false,
          }
          : null);
      }).catch((err) => {
        if (rec.handle !== handle) return;
        rec.handle = null;
        rec.pid = null;
        rec.busy = false;
        rec.turnActive = false;
        rec.status = 'error';
        rec.activity = 'exited';
        rec.error = String(err?.message || err || '终端异常退出');
        rec.seq += 1;
        broadcastStream(rec, 'meta', summaryFor(rec));
        emitStateChanged();
      });

      return { ok: true, terminal: summaryFor(rec) };
    } catch (err) {
      rec.status = 'error';
      rec.activity = 'exited';
      rec.error = String(err?.message || err || '无法启动终端');
      log.warn?.('[dsh-dockbar] spawnTerminal failed:', err);
      broadcastStream(rec, 'meta', summaryFor(rec));
      emitStateChanged();
      return { ok: false, message: rec.error };
    }
  }

  async function ensureStarted(appId, dims = {}) {
    const app = getAppConfig(appId);
    if (!app) return { ok: false, message: '未找到对应的终端应用' };
    const rec = ensureRecord(app);
    if (rec.handle) return { ok: true, terminal: summaryFor(rec) };
    if (rec.starting) return rec.starting;
    rec.starting = spawnIntoRecord(rec, dims).finally(() => {
      rec.starting = null;
    });
    return rec.starting;
  }

  async function restart(appId, dims = {}) {
    const app = getAppConfig(appId);
    if (!app) return { ok: false, message: '未找到对应的终端应用' };
    const rec = ensureRecord(app);
    if (rec.handle) {
      const old = rec.handle;
      rec.handle = null;
      try {
        await old.terminate();
      } catch {
        // ignore
      }
    }
    rec.scrollback = '';
    broadcastStream(rec, 'clear', {});
    return spawnIntoRecord(rec, dims);
  }

  /** Dynamically create a visible Dock terminal (for DSH Agent or UI). */
  async function createTerminal({ id, name, cwd = '~', initCmd = '', autoStart = true } = {}) {
    if (!configStore) return { ok: false, message: '缺少 configStore' };
    const cur = configStore.load();
    const newId = String(id || `term-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`);
    const apps = [...(cur.apps || [])];
    if (apps.some((a) => a.id === newId)) {
      return { ok: false, message: `终端 ID 已存在: ${newId}` };
    }
    apps.push({
      id: newId,
      name: String(name || '').trim(),
      kind: 'terminal',
      cwd: String(cwd || '~').trim() || '~',
      initCmd: String(initCmd || '').trim(),
    });
    const saved = configStore.update({ apps });
    onConfigChanged(saved);
    const createdApp = (saved.apps || []).find((a) => a.id === newId);
    if (!createdApp) return { ok: false, message: '创建终端配置失败' };

    if (autoStart) {
      const started = await ensureStarted(newId);
      return { ok: started.ok, app: createdApp, terminal: started.terminal || summaryFor(ensureRecord(createdApp)), message: started.message };
    }
    return { ok: true, app: createdApp, terminal: summaryFor(ensureRecord(createdApp)) };
  }

  /** Terminate PTY and remove a terminal from Dock config. */
  async function removeTerminal(appId) {
    if (!configStore) return { ok: false, message: '缺少 configStore' };
    const rec = sessions.get(appId);
    if (rec?.handle) {
      const h = rec.handle;
      rec.handle = null;
      try { await h.terminate(); } catch { /* ignore */ }
    }
    if (rec) {
      for (const client of [...rec.clients]) {
        client.close();
      }
      sessions.delete(appId);
    }
    const cur = configStore.load();
    const nextApps = (cur.apps || []).filter((a) => a.id !== appId);
    const saved = configStore.update({ apps: nextApps });
    onConfigChanged(saved);
    emitStateChanged();
    return { ok: true, removedId: appId };
  }

  /** Low-level raw write (used by browser xterm UI). */
  async function writeInput(appId, data) {
    const rec = sessions.get(appId);
    if (!rec || !rec.handle) {
      const started = await ensureStarted(appId);
      if (!started.ok) return started;
    }
    const target = sessions.get(appId);
    if (!target?.handle) return { ok: false, message: '终端尚未运行' };
    const text = String(data ?? '');
    if (!text) return { ok: true };
    try {
      target.lastInputAt = nowFn();
      if (text.includes('\r') || text.includes('\n')) {
        target.turnActive = true;
        target.turnStartedAt = target.lastInputAt;
        target.visibleOutputSinceTurn = 0;
        target.completed = false;
        target.activity = 'working';
      }
      await target.handle.write(text);
      return { ok: true };
    } catch (err) {
      return { ok: false, message: String(err?.message || err) };
    }
  }

  /**
   * High-level structured input for DSH Agent controlling interactive CLIs (pi / claude / codex / shell).
   * Splits text + Enter by a brief 60ms gap when `pressEnter: true` so TUI readline/Ink apps reliably submit.
   */
  async function sendInput(appId, { text = '', pressEnter = false, key = '' } = {}) {
    const started = await ensureStarted(appId);
    if (!started.ok) return started;
    const rec = sessions.get(appId);
    if (!rec?.handle) return { ok: false, message: '终端尚未运行' };

    const seqBefore = rec.seq;
    const normKey = String(key || '').trim().toLowerCase();

    if (normKey === 'ctrl+c') {
      const r = await interrupt(appId);
      return { ...r, appId, seqBefore, terminal: summaryFor(rec) };
    }

    const payload = String(text ?? '');
    const keySeq = normKey ? (SPECIAL_KEYS[normKey] || '') : '';
    if (!payload && !keySeq && !pressEnter) {
      return { ok: false, appId, message: 'text / key / pressEnter 至少提供一项' };
    }

    try {
      const ts = nowFn();
      rec.lastInputAt = ts;
      const submitsTurn = pressEnter || normKey === 'enter' || normKey === 'return' || payload.includes('\r') || payload.includes('\n');
      if (submitsTurn) {
        rec.turnActive = true;
        rec.turnStartedAt = ts;
        rec.visibleOutputSinceTurn = 0;
        rec.completed = false;
        rec.activity = 'working';
        broadcastStream(rec, 'meta', summaryFor(rec));
        emitStateChanged();
      }

      if (payload) {
        await rec.handle.write(payload);
      }
      if (pressEnter) {
        // Brief gap prevents Ink/TUI bracketed input swallowing trailing CR
        await new Promise((r) => setTimeout(r, 60));
        if (rec.handle) await rec.handle.write('\r');
      } else if (keySeq) {
        await rec.handle.write(keySeq);
      }
      return { ok: true, appId, seqBefore, terminal: summaryFor(rec) };
    } catch (err) {
      return { ok: false, appId, message: String(err?.message || err) };
    }
  }

  /** Read clean ANSI-stripped (or raw) tail output from a terminal. */
  function readOutput(appId, { tailLines = 80, maxChars = 12000, raw = false } = {}) {
    const app = getAppConfig(appId);
    const rec = sessions.get(appId);
    if (!app && !rec) return { ok: false, appId, message: `未找到终端: ${appId}` };
    const text = rec ? (raw ? rec.scrollback : stripAnsi(rec.scrollback)) : '';
    const lineLimit = Math.max(1, Math.min(1000, Number(tailLines) || 80));
    const charLimit = Math.max(200, Math.min(64000, Number(maxChars) || 12000));
    const allLines = text.split('\n');
    let sliced = allLines.slice(-lineLimit).join('\n');
    if (sliced.length > charLimit) {
      sliced = sliced.slice(sliced.length - charLimit);
    }
    return {
      ok: true,
      appId,
      terminal: rec ? summaryFor(rec) : listTerminals().find((t) => t.appId === appId),
      output: sliced,
      totalLines: allLines.length,
    };
  }

  /**
   * Wait for one or multiple terminals to complete a turn / ask for input / exit / settle quietly.
   * Supports `mode: 'any' | 'all'`, `timeoutMs`, `settleMs`, and optional `signal` (AbortSignal).
   */
  async function waitFor({
    appIds = [],
    mode = 'any',
    timeoutMs = 60000,
    settleMs = 2500,
    tailLines = 40,
    signal = null,
  } = {}) {
    const ids = [...new Set((Array.isArray(appIds) ? appIds : [appIds]).map((x) => String(x || '').trim()).filter(Boolean))];
    if (ids.length === 0) {
      return { ok: false, message: '请至少指定一个 appId' };
    }
    const clampedTimeout = Math.max(1000, Math.min(300000, Number(timeoutMs) || 60000));
    const clampedSettle = Math.max(800, Math.min(30000, Number(settleMs) || 2500));
    const waitMode = mode === 'all' ? 'all' : 'any';
    const startTs = nowFn();

    const isTerminalReady = (id) => {
      const rec = sessions.get(id);
      if (!rec) return { ready: true, reason: 'not-started' };
      if (rec.status === 'exited' || rec.status === 'error') {
        return { ready: true, reason: rec.status };
      }
      if (rec.completed || rec.activity === 'awaiting-input' || rec.activity === 'completed') {
        return { ready: true, reason: rec.activity };
      }
      // If a turn is active, wait until output settles for clampedSettle AND not titleBusy
      if (rec.turnActive && !rec.titleBusy && rec.visibleOutputSinceTurn >= MIN_TURN_VISIBLE_CHARS) {
        const quietFor = nowFn() - (rec.lastOutputAt || 0);
        if (rec.lastOutputAt && quietFor >= clampedSettle) {
          return { ready: true, reason: 'settled' };
        }
      }
      // If shell returned idle (neither busy nor turnActive) and we waited at least 1s or output arrived
      if (!rec.busy && !rec.turnActive && !rec.titleBusy) {
        return { ready: true, reason: 'idle' };
      }
      return { ready: false, reason: 'working' };
    };

    const buildResult = (timedOut) => {
      const results = {};
      const readyIds = [];
      for (const id of ids) {
        const st = isTerminalReady(id);
        if (st.ready) readyIds.push(id);
        const read = readOutput(id, { tailLines, maxChars: 6000 });
        results[id] = {
          ready: st.ready,
          reason: st.reason,
          terminal: read.terminal || null,
          output: read.output || '',
        };
      }
      return {
        ok: true,
        timedOut,
        mode: waitMode,
        elapsedMs: Math.max(0, nowFn() - startTs),
        readyIds,
        results,
      };
    };

    const checkDone = () => {
      const checks = ids.map((id) => isTerminalReady(id).ready);
      return waitMode === 'all' ? checks.every(Boolean) : checks.some(Boolean);
    };

    if (checkDone()) {
      return buildResult(false);
    }

    return new Promise((resolve) => {
      let settled = false;
      const finish = (timedOut) => {
        if (settled) return;
        settled = true;
        waiters.delete(onTick);
        clearInterval(interval);
        clearTimeout(timer);
        if (signal) signal.removeEventListener?.('abort', onAbort);
        resolve(buildResult(timedOut));
      };
      const onTick = () => {
        if (checkDone()) finish(false);
      };
      const onAbort = () => finish(true);

      waiters.add(onTick);
      const interval = setInterval(() => {
        void pollActivity().finally(onTick);
      }, 600);
      interval.unref?.();
      const timer = setTimeout(() => finish(true), clampedTimeout);
      timer.unref?.();
      if (signal) {
        if (signal.aborted) return finish(true);
        signal.addEventListener?.('abort', onAbort, { once: true });
      }
    });
  }

  async function resize(appId, cols, rows) {
    const rec = sessions.get(appId);
    if (!rec) return { ok: false, message: '终端不存在' };
    const nextCols = Math.max(20, Math.min(400, Math.floor(Number(cols) || rec.cols)));
    const nextRows = Math.max(6, Math.min(160, Math.floor(Number(rows) || rec.rows)));
    rec.cols = nextCols;
    rec.rows = nextRows;
    if (rec.handle && typeof rec.handle.resize === 'function') {
      try {
        await rec.handle.resize(nextCols, nextRows);
      } catch {
        // ignore transient resize error
      }
    }
    return { ok: true, cols: nextCols, rows: nextRows };
  }

  async function interrupt(appId) {
    const rec = sessions.get(appId);
    if (!rec?.handle) return { ok: false, message: '终端尚未运行' };
    try {
      if (typeof rec.handle.signalForeground === 'function') {
        await rec.handle.signalForeground('SIGINT');
      } else {
        await rec.handle.write('\x03');
      }
      return { ok: true };
    } catch {
      try {
        await rec.handle.write('\x03');
        return { ok: true };
      } catch (err) {
        return { ok: false, message: String(err?.message || err) };
      }
    }
  }

  function clearScrollback(appId) {
    const rec = sessions.get(appId);
    if (!rec) return { ok: false, message: '终端不存在' };
    rec.scrollback = '';
    broadcastStream(rec, 'clear', {});
    return { ok: true };
  }

  function ackTerminal(appId) {
    if (!appId) {
      let changed = false;
      for (const rec of sessions.values()) {
        if (rec.completed) {
          rec.completed = false;
          if (rec.activity === 'completed' || rec.activity === 'awaiting-input') rec.activity = 'idle';
          changed = true;
        }
      }
      if (changed) emitStateChanged();
      return;
    }
    const rec = sessions.get(appId);
    if (rec && rec.completed) {
      rec.completed = false;
      if (rec.activity === 'completed' || rec.activity === 'awaiting-input') rec.activity = 'idle';
      broadcastStream(rec, 'meta', summaryFor(rec));
      emitStateChanged();
    }
  }

  function attachStream(appId, req, res) {
    const app = getAppConfig(appId);
    if (!app) {
      res.statusCode = 404;
      res.setHeader('content-type', 'application/json; charset=utf-8');
      res.end(JSON.stringify({ ok: false, message: '未找到对应的终端应用' }));
      return;
    }
    const rec = ensureRecord(app);
    res.statusCode = 200;
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders?.();

    const heartbeat = setInterval(() => {
      if (res.writableEnded || res.destroyed) {
        client.close();
        return;
      }
      try {
        res.write(': ping\n\n');
      } catch {
        client.close();
      }
    }, 25000);
    heartbeat.unref?.();

    const close = () => {
      clearInterval(heartbeat);
      rec.clients.delete(client);
      if (!res.writableEnded && !res.destroyed) {
        try { res.end(); } catch { /* ignore */ }
      }
    };
    const client = { res, close };
    rec.clients.add(client);
    res.write(`event: init\ndata: ${JSON.stringify({
      meta: summaryFor(rec),
      scrollback: rec.scrollback,
    })}\n\n`);

    if (!rec.handle && !rec.starting && rec.status !== 'exited') {
      void ensureStarted(appId);
    }

    req.on('close', close);
  }

  async function pollActivity() {
    let anyChanged = false;
    let notifToEmit = null;
    const now = nowFn();

    for (const rec of sessions.values()) {
      if (!rec.handle) continue;

      // 1. Check foreground shell activity via DSH subprocess
      if (typeof rec.handle.inspectActivity === 'function') {
        try {
          const act = await rec.handle.inspectActivity();
          const isBusy = act?.state === 'busy';
          if (isBusy && !rec.busy) {
            rec.busy = true;
            rec.busySince = now;
            if (!rec.completed) rec.activity = 'working';
            anyChanged = true;
            broadcastStream(rec, 'meta', summaryFor(rec));
          } else if (!isBusy && rec.busy && act?.state === 'idle') {
            const elapsed = now - (rec.busySince || now);
            rec.busy = false;
            rec.busySince = 0;
            rec.turnActive = false;
            rec.turnStartedAt = 0;
            rec.finishedAt = now;
            anyChanged = true;
            if (elapsed >= BUSY_MIN_DURATION_MS) {
              notifToEmit = markTurnDone(rec, {
                activity: 'completed',
                signalText: `耗时 ${Math.max(1, Math.round(elapsed / 1000))} 秒，已回到提示符`,
                kindTitle: '命令已完成',
              }) || notifToEmit;
            } else {
              rec.activity = 'idle';
              broadcastStream(rec, 'meta', summaryFor(rec));
            }
          }
        } catch {
          // inspectActivity unsupported or transient
        }
      }

      // 2. Interactive TUI Agent CLI quiescence fallback:
      //    When a foreground CLI stays attached (busy === true) after a user/Agent prompt,
      //    has streamed meaningful output, and has now stayed quiet for >= quietMs without spinner activity.
      if (
        rec.turnActive
        && !rec.titleBusy
        && rec.visibleOutputSinceTurn >= MIN_TURN_VISIBLE_CHARS
        && rec.lastOutputAt > 0
        && (now - rec.lastOutputAt) >= quietMs
        && (now - (rec.turnStartedAt || now)) >= BUSY_MIN_DURATION_MS
      ) {
        anyChanged = true;
        notifToEmit = markTurnDone(rec, {
          activity: 'awaiting-input',
          signalText: rec.windowTitle || '输出已稳定，可查看回复或继续指令',
          kindTitle: '回复已完成',
        }) || notifToEmit;
      }
    }

    if (anyChanged || notifToEmit) {
      emitStateChanged(notifToEmit);
    } else {
      notifyWaiters();
    }
  }

  function syncWithConfig() {
    const cfg = configStore?.load?.();
    const validIds = new Set((cfg?.apps || []).filter((a) => a.kind === 'terminal').map((a) => a.id));
    for (const [id, rec] of [...sessions.entries()]) {
      if (!validIds.has(id)) {
        if (rec.handle) {
          try { void rec.handle.terminate(); } catch { /* ignore */ }
        }
        for (const client of [...rec.clients]) {
          client.close();
        }
        sessions.delete(id);
      }
    }
  }

  function start() {
    if (enableTimers && !pollTimer) {
      pollTimer = setInterval(() => {
        void pollActivity();
      }, ACTIVITY_POLL_MS);
      pollTimer.unref?.();
    }
  }

  function dispose() {
    if (pollTimer) {
      clearInterval(pollTimer);
      pollTimer = null;
    }
    waiters.clear();
    for (const rec of sessions.values()) {
      if (rec.handle) {
        try { void rec.handle.terminate(); } catch { /* ignore */ }
        rec.handle = null;
      }
      for (const client of [...rec.clients]) {
        client.close();
      }
      rec.clients.clear();
    }
    sessions.clear();
  }

  return {
    start,
    dispose,
    syncWithConfig,
    getSnapshots,
    listTerminals,
    ensureStarted,
    restart,
    createTerminal,
    removeTerminal,
    writeInput,
    sendInput,
    readOutput,
    waitFor,
    resize,
    interrupt,
    clearScrollback,
    ackTerminal,
    attachStream,
    pollActivity,
  };
}
