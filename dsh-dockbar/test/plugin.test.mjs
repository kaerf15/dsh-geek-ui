import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { EventEmitter } from 'node:events';
import test from 'node:test';
import vm from 'node:vm';

import { createConfigStore, normalizeUrl } from '../lib/configStore.js';
import { createFactsHub } from '../lib/factsHub.js';
import {
  isLocalWebUrl,
  extractPortFromUrl,
  classifyPiWebCommand,
  isControlCommand,
  isSshTunnelCommand,
  createLocalServiceManager,
} from '../lib/localService.js';
import {
  parseDarwinVmStat,
  parseLinuxMemInfo,
  parsePosixDfOutput,
  formatStorageShort,
  formatSystemTelemetry,
  resolveDiskTargetPath,
  collectSystemMetrics,
} from '../lib/systemMetrics.js';
import { createTerminalHub, stripAnsi, parseTerminalSignals } from '../lib/terminalHub.js';
import { createWidgetHub, renderWidgetTemplate, evaluateCondition } from '../lib/widgetHub.js';
import { createActionHub } from '../lib/actionHub.js';
import { discoverProfileCatalog } from '../lib/pluginCatalog.js';
import { createVisitStore } from '../lib/visitStore.js';
import { registerAgentTools } from '../lib/agentTool.js';
import { apply as applyHost } from '../lib/index.js';
import { compose as composeClient } from '../parts/compose.mjs';

function createTempDir(prefix = 'dockbar-test-') {
  return mkdtempSync(join(tmpdir(), prefix));
}

function invokeRoute(routes, method, path, body) {
  const handler = routes.get(path);
  assert.ok(handler, `expected exact route ${path}`);
  return new Promise((resolve, reject) => {
    const req = new EventEmitter();
    req.method = method;
    req.url = path;
    const headers = {};
    let bodyStr = '';
    const res = {
      statusCode: 200,
      headersSent: false,
      writableEnded: false,
      setHeader(k, v) { headers[k.toLowerCase()] = v; },
      flushHeaders() { res.headersSent = true; },
      write(chunk) { bodyStr += String(chunk); },
      end(chunk) {
        if (chunk) bodyStr += String(chunk);
        res.writableEnded = true;
        resolve({ status: res.statusCode, headers, text: bodyStr, json: () => JSON.parse(bodyStr) });
      },
    };
    Promise.resolve(handler(req, res)).catch(reject);
    if (body !== undefined) {
      req.emit('data', Buffer.from(JSON.stringify(body), 'utf8'));
    }
    req.emit('end');
  });
}

test('package.json declares valid DSH 0.2.x compatibility and zero @deepseek-ai runtime deps', () => {
  const pkg = JSON.parse(readFileSync(new URL('../package.json', import.meta.url), 'utf8'));
  assert.equal(pkg.name, 'dsh-dockbar');
  assert.equal(pkg.engines.dsh, '>=0.2.0');
  assert.equal(pkg.dsh.bundle.patch, './cordis.patch.yml');
  assert.equal(pkg.dsh.client.platform, 'web');
  assert.equal(pkg.dependencies, undefined);
});

test('configStore starts completely clean with zero personal preferences, normalizes URLs, and supports terminal apps', () => {
  const dir = createTempDir();
  try {
    const configPath = join(dir, 'dockbar', 'config.json');
    const cleanStore = createConfigStore({ configPath });
    const fresh = cleanStore.load();
    assert.deepEqual(fresh.apps, []);
    assert.deepEqual(fresh.widgets, []);
    assert.deepEqual(fresh.actions, []);
    assert.equal(fresh.notifications.showSystemMem, false);
    assert.equal('sound' in fresh.notifications, false);
    assert.equal('showPiFacts' in fresh.notifications, false);
    assert.equal(normalizeUrl('127.0.0.1:8080'), 'http://127.0.0.1:8080/');
    assert.equal(normalizeUrl('javascript:alert(1)'), '');

    const updated = cleanStore.update({
      apps: [
        { id: 'app-local', name: '127.0.0.1:5173', url: 'http://127.0.0.1:5173', kind: 'web' },
        { id: 'app-web', name: 'www.example.com', url: 'https://www.example.com/' },
        { id: 'bad', name: 'evil', url: 'javascript:alert(1)' },
        { id: 'term-1', kind: 'terminal', cwd: '/workspace/my-project', initCmd: 'claude' },
      ],
      notifications: { backgroundOnly: false },
    });
    assert.equal(updated.notifications.backgroundOnly, false);
    assert.equal(updated.notifications.enabled, true);
    assert.equal(updated.apps.length, 3);
    assert.equal(updated.apps[0].name, '本地 :5173');
    assert.equal(updated.apps[1].name, 'example.com');
    assert.equal(updated.apps[2].kind, 'terminal');
    assert.equal(updated.apps[2].name, '终端 · my-project');
    assert.equal(updated.apps[2].cwd, '/workspace/my-project');
    assert.equal(updated.apps[2].initCmd, 'claude');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('factsHub tracks DSH running/pending/completed-unread, direct HTTP pi-web polling, and terminal completions', async () => {
  const dir = createTempDir();
  try {
    const configStore = createConfigStore({
      configPath: join(dir, 'config.json'),
    });
    configStore.update({
      apps: [
        { id: 'app-pi', name: 'pi-web', url: 'http://127.0.0.1:30141/', kind: 'piweb' },
        { id: 'term-1', name: '终端', kind: 'terminal', cwd: '~' },
      ],
    });

    let now = 1_700_000_000_000;
    let piPollStep = 0;
    const fakeFetch = async () => {
      if (piPollStep === 0) {
        return {
          ok: true,
          json: async () => ({
            sessions: [{ id: 'pi-sess-9', name: '重构路由模块', cwd: '/repo/dsh', modified: new Date(now).toISOString() }],
            runningSessionIds: ['pi-sess-9'],
          }),
        };
      }
      if (piPollStep === 1) {
        return {
          ok: true,
          json: async () => ({
            sessions: [{ id: 'pi-sess-9', name: '重构路由模块', cwd: '/repo/dsh', modified: new Date(now).toISOString() }],
            runningSessionIds: [],
          }),
        };
      }
      throw new Error('ECONNREFUSED');
    };

    const events = [];
    const hub = createFactsHub({
      configStore,
      now: () => now,
      enableTimers: false,
      fetchFn: fakeFetch,
    });
    hub.subscribe((kind, payload) => events.push({ kind, payload }));
    hub.start();

    // Top-level agent starts and completes while unselected -> completed unread + notification
    const topAgent = { session: { id: 'sess-1', header: { origin: 'user' } }, status: 'running' };
    const subAgent = { session: { id: 'sub-1', header: { origin: 'subagent', parentSession: 'sess-1' } }, status: 'running' };
    hub.onAgentCreated(topAgent);
    hub.onAgentCreated(subAgent);
    hub.applyClientSync({ sessionId: 'sess-1', clientId: 'c1', fields: { title: '重构前端组件库', cwd: '/repo/app' } });
    assert.equal(hub.getSnapshot().summary.dshRunning, 1);

    now += 5000;
    hub.onAgentStatus(topAgent, 'idle');
    let snap = hub.getSnapshot();
    assert.equal(snap.summary.dshRunning, 0);
    assert.equal(snap.attention.length, 1);
    assert.equal(snap.attention[0].kind, 'completed');
    assert.equal(snap.attention[0].title, '重构前端组件库');
    assert.equal(events.some((e) => e.kind === 'notification' && e.payload.kind === 'completed'), true);

    // Selecting the session clears unread completed state
    hub.applyClientSync({ sessionId: 'sess-1', clientId: 'c1', fields: { selected: true } });
    assert.equal(hub.getSnapshot().attention.length, 0);

    // Pending interaction triggers pending attention & notification
    hub.applyClientSync({ sessionId: 'sess-1', clientId: 'c1', fields: { pendingInteraction: 'approval' } });
    snap = hub.getSnapshot();
    assert.equal(snap.attention.length, 1);
    assert.equal(snap.summary.pendingCount, 1);
    assert.equal(snap.attention[0].kind, 'pending');
    assert.equal(snap.attention[0].badge, '等待审批');

    // Direct HTTP local Web poll: step 0 running -> step 1 idle triggers local-completed notification
    now += 3000;
    await hub.pollLocalWebApps();
    snap = hub.getSnapshot();
    assert.equal(snap.summary.localRunning, 1);
    assert.equal(snap.appStatus['app-pi'].online, true);

    now += 4000;
    piPollStep = 1;
    await hub.pollLocalWebApps();
    snap = hub.getSnapshot();
    assert.equal(snap.summary.localRunning, 0);
    const localItem = snap.attention.find((a) => a.source === 'local');
    assert.ok(localItem);
    assert.equal(localItem.appId, 'app-pi');
    assert.equal(localItem.title, '重构路由模块');
    assert.equal(events.some((e) => e.kind === 'notification' && e.payload.kind === 'local-completed'), true);

    // Ack local session clears it
    hub.ack({ source: 'local', sessionId: 'pi-sess-9' });
    assert.equal(hub.getSnapshot().attention.some((a) => a.source === 'local'), false);

    // Offline local web detection
    piPollStep = 2;
    await hub.pollLocalWebApps();
    assert.equal(hub.getSnapshot().appStatus['app-pi'].online, false);

    // Terminal completion surfaces in attention + appStatus
    hub.updateTerminals({
      terminals: [
        {
          appId: 'term-1',
          name: '终端',
          cwd: '~',
          status: 'running',
          busy: false,
          completed: true,
          finishedAt: now,
        },
      ],
    });
    snap = hub.getSnapshot();
    assert.equal(snap.summary.terminalUnread, 1);
    assert.equal(snap.attention.some((a) => a.source === 'terminal' && a.appId === 'term-1'), true);

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('terminalHub spawns PTY via ctx.subprocess, streams output, and detects busy -> idle command completion', async () => {
  const dir = createTempDir();
  try {
    const configStore = createConfigStore({
      configPath: join(dir, 'config.json'),
    });
    configStore.update({
      apps: [{ id: 'term-1', name: '构建终端', kind: 'terminal', cwd: '/tmp', initCmd: 'echo hi' }],
    });

    let now = 1_700_000_000_000;
    let activityState = 'idle';
    const written = [];
    const signals = [];
    let resolveDone = null;
    const outputEmitter = new EventEmitter();

    const fakeSubprocess = {
      spawnTerminal() {
        return {
          pid: 4242,
          output: outputEmitter,
          async write(data) { written.push(data); },
          async resize() {},
          async inspectActivity() { return { state: activityState }; },
          async signalForeground(sig) { signals.push(sig); },
          async terminate() { resolveDone?.({ exitCode: 0 }); },
          done: new Promise((resolve) => { resolveDone = resolve; }),
        };
      },
    };

    const notifications = [];
    const termHub = createTerminalHub({
      subprocess: fakeSubprocess,
      configStore,
      now: () => now,
      enableTimers: false,
      onEvent: ({ notification }) => {
        if (notification) notifications.push(notification);
      },
    });

    const started = await termHub.ensureStarted('term-1');
    assert.equal(started.ok, true);
    assert.equal(started.terminal.pid, 4242);

    await termHub.writeInput('term-1', 'npm run build\r');
    assert.equal(written.includes('npm run build\r'), true);

    // Busy -> idle after >= 1.8s triggers command completion notification
    activityState = 'busy';
    await termHub.pollActivity();
    assert.equal(termHub.getSnapshots()[0].busy, true);

    now += 3500;
    activityState = 'idle';
    await termHub.pollActivity();
    assert.equal(termHub.getSnapshots()[0].busy, false);
    assert.equal(termHub.getSnapshots()[0].completed, true);
    assert.equal(notifications.some((n) => n.kind === 'terminal-completed' && n.appId === 'term-1'), true);

    termHub.ackTerminal('term-1');
    assert.equal(termHub.getSnapshots()[0].completed, false);

    await termHub.interrupt('term-1');
    assert.deepEqual(signals, ['SIGINT']);

    termHub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('host plugin registers /__dockbar__/api/* routes and serves state/config/sync/ack cleanly', async () => {
  const dir = createTempDir();
  try {
    const routes = new Map();
    const ctx = {
      on() { return () => {}; },
      effect() {},
      get(serviceName) {
        if (serviceName === 'webServer') {
          return {
            register({ kind, path, handler }) {
              assert.equal(kind, 'exact');
              routes.set(path, handler);
              return () => routes.delete(path);
            },
          };
        }
        return null;
      },
    };
    const { hub } = applyHost(ctx, {
      configStoreOptions: { configPath: join(dir, 'config.json'), },
      factsHubOptions: { piFactsDir: join(dir, 'pi'), enableTimers: false, fetchFn: null },
    });

    assert.ok(routes.has('/__dockbar__/api/state'));
    assert.ok(routes.has('/__dockbar__/api/config'));
    assert.ok(routes.has('/__dockbar__/api/sync'));
    assert.ok(routes.has('/__dockbar__/api/ack'));
    assert.ok(routes.has('/__dockbar__/api/events'));
    assert.ok(routes.has('/__dockbar__/api/terminal/stream'));
    assert.ok(routes.has('/__dockbar__/api/terminal/input'));
    assert.ok(routes.has('/__dockbar__/api/terminal/resize'));
    assert.ok(routes.has('/__dockbar__/api/terminal/action'));
    assert.ok(routes.has('/__dockbar__/assets/xterm.js'));
    assert.ok(routes.has('/__dockbar__/assets/addon-fit.js'));
    assert.ok(routes.has('/__dockbar__/assets/xterm.css'));

    const xtermRes = await invokeRoute(routes, 'GET', '/__dockbar__/assets/xterm.js');
    assert.equal(xtermRes.status, 200);
    assert.ok(xtermRes.text.length > 50_000);

    const postCfg = await invokeRoute(routes, 'POST', '/__dockbar__/api/config', {
      apps: [{ id: 'kimi', name: 'Kimi', url: 'https://www.kimi.com/' }],
    });
    assert.equal(postCfg.status, 200);
    assert.equal(postCfg.json().config.apps[0].name, 'Kimi');

    const getState = await invokeRoute(routes, 'GET', '/__dockbar__/api/state');
    assert.equal(getState.status, 200);
    assert.equal(getState.json().ok, true);
    assert.equal(getState.json().config.apps.length, 1);

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('localService helpers classify loopback URLs and pi-web commands safely', () => {
  assert.equal(isLocalWebUrl('http://127.0.0.1:30141/'), true);
  assert.equal(isLocalWebUrl('http://localhost:8080/app'), true);
  assert.equal(isLocalWebUrl('http://mybox.local:3000'), true);
  assert.equal(isLocalWebUrl('https://www.kimi.com/'), false);
  assert.equal(extractPortFromUrl('http://127.0.0.1:30141/'), 30141);
  assert.equal(extractPortFromUrl('https://www.kimi.com/'), 443);

  assert.equal(classifyPiWebCommand('next-server (v15)', 'node /opt/homebrew/bin/pi-web --port 30141 --no-open'), 'piweb');
  assert.equal(classifyPiWebCommand('node /opt/homebrew/bin/pi-web --port 30141', ''), 'piweb');
  assert.equal(classifyPiWebCommand('node next dev -p 30141', ''), 'dev');
  assert.equal(classifyPiWebCommand('ssh -L 30141:127.0.0.1:30141 remote', ''), 'other');
});

test('host plugin mounts /__dockbar__/api/restart and rejects non-local apps', async () => {
  const dir = createTempDir();
  const routes = new Map();
  const ctx = {
    on: () => () => {},
    get: (k) => (k === 'webServer' ? {
      register: (def) => { routes.set(def.path, def.handler); return () => routes.delete(def.path); },
    } : null),
  };
  let restartedId = null;
  const configStore = createConfigStore({ configPath: join(dir, 'config.json'), });
  configStore.update({
    apps: [
      { id: 'local-pi', name: 'pi-web', url: 'http://127.0.0.1:30141/', kind: 'piweb' },
      { id: 'remote-kimi', name: 'Kimi', url: 'https://www.kimi.com/', kind: 'web' },
    ],
  });
  const { hub } = applyHost(ctx, {
    configStore,
    factsHubOptions: { piFactsDir: join(dir, 'pi-facts'), enableTimers: false, fetchFn: null },
    localService: {
      restartApp: async (app) => {
        if (!isLocalWebUrl(app.url)) return { ok: false, message: '仅本地 Web 服务支持重启' };
        restartedId = app.id;
        return { ok: true, message: `${app.name} 已重启` };
      },
    },
  });

  try {
    assert.ok(routes.has('/__dockbar__/api/restart'));
    const okRes = await invokeRoute(routes, 'POST', '/__dockbar__/api/restart', { appId: 'local-pi' });
    assert.equal(okRes.status, 200);
    assert.equal(okRes.json().ok, true);
    assert.equal(restartedId, 'local-pi');

    const badRes = await invokeRoute(routes, 'POST', '/__dockbar__/api/restart', { appId: 'remote-kimi' });
    assert.equal(badRes.status, 400);
    assert.equal(badRes.json().ok, false);

    const missRes = await invokeRoute(routes, 'POST', '/__dockbar__/api/restart', { appId: 'nope' });
    assert.equal(missRes.status, 404);
  } finally {
    hub.dispose();
    rmSync(dir, { recursive: true, force: true });
  }
});

test('client.js registers shell.bottom and shell.overlay via window.__ModuleLoader__ using two-arg slots.register', () => {
  const src = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  let loaded = null;
  const sandbox = {
    window: {
      __ModuleLoader__: {
        load(def) { loaded = def; },
      },
      addEventListener() {},
      removeEventListener() {},
    },
    document: {
      getElementById: () => null,
      createElement: () => ({ textContent: '' }),
      head: { appendChild() {} },
    },
    fetch: () => Promise.resolve({ ok: true, json: async () => ({ ok: true }) }),
    console,
    setTimeout,
    clearTimeout,
    setInterval,
    clearInterval,
  };
  vm.runInNewContext(src, sandbox);
  assert.ok(loaded);
  assert.equal(loaded.id, 'dsh-dockbar');

  const fakeReact = {
    Fragment: Symbol('Fragment'),
    createElement: (...args) => args,
    useState: (v) => [v, () => {}],
    useEffect: () => {},
    useRef: (v) => ({ current: v }),
    useMemo: (fn) => fn(),
    useCallback: (fn) => fn,
  };
  const mod = loaded.factory((id) => (id === 'react' ? fakeReact : null));
  assert.equal(mod.name, 'dsh-dockbar');
  assert.deepEqual([...mod.inject], ['slots', 'sessions', 'uiSession', 'uiWorkspace']);

  const registered = [];
  let cleanupFn = null;
  mod.apply({
    slots: {
      inject(slotName, fn) {
        const res = fn();
        registered.push({ slotName, res });
        return () => {};
      },
      register(desc, component) {
        assert.equal(typeof component, 'function');
        return { desc, component };
      },
    },
    sessions: { list: { getSnapshot: () => ({ byId: {} }), subscribe: () => () => {} } },
    uiSession: { sessionStatus: { getSnapshot: () => new Map(), subscribe: () => () => {} } },
    uiWorkspace: { openSession() {} },
    effect(fn) { cleanupFn = fn(); },
  });

  assert.equal(registered.length, 2);
  assert.equal(registered[0].slotName, 'shell.bottom');
  assert.equal(registered[0].res.desc.name, 'shell.bottom');
  assert.equal(registered[1].slotName, 'shell.overlay');
  assert.equal(registered[1].res.desc.id, 'dockbar.stage');
  assert.equal(typeof cleanupFn, 'function');
  cleanupFn();
});

test('stripAnsi and parseTerminalSignals parse OSC 9/99/777, title spinners, BEL, and split chunks', () => {
  const clean = stripAnsi('\x1b[32m✓ Build done\x1b[0m\r\nloading 10%\rloading 100%\r\n\x1b]9;Claude finished\x07Done');
  assert.equal(clean, '✓ Build done\nloading 100%\nDone');

  const st = { inOsc: false, oscBuf: '', oscEsc: false, pendingEsc: false };
  const s1 = parseTerminalSignals('\x1b]0;⠋ Claude thinking', st);
  assert.equal(s1.length, 0);
  const s2 = parseTerminalSignals('\x07\x1b]9;Waiting for approval\x1b\\\x1b]777;notify;Codex;Task done\x07\x07', st);
  assert.deepEqual(s2, [
    { kind: 'title', title: '⠋ Claude thinking' },
    { kind: 'osc9', text: 'Waiting for approval' },
    { kind: 'osc777', title: 'Codex', text: 'Task done' },
    { kind: 'bell', text: '' },
  ]);
});

test('dockbar_terminal orchestrates multiple Agent CLIs in parallel (create, send, wait all/any, read, close)', async () => {
  const dir = createTempDir();
  try {
    const configStore = createConfigStore({
      configPath: join(dir, 'config.json'),
    });
    let now = 1_700_000_000_000;
    const handles = [];

    const fakeSubprocess = {
      spawnTerminal({ cwd }) {
        const output = new EventEmitter();
        const writes = [];
        let resolveDone = null;
        const h = {
          pid: 5000 + handles.length,
          cwd,
          output,
          writes,
          async write(d) { writes.push(d); },
          async resize() {},
          async inspectActivity() { return { state: 'busy' }; },
          async signalForeground() {},
          async terminate() { resolveDone?.({ exitCode: 0 }); },
          done: new Promise((resolve) => { resolveDone = resolve; }),
        };
        handles.push(h);
        return h;
      },
    };

    const notifications = [];
    const termHub = createTerminalHub({
      subprocess: fakeSubprocess,
      configStore,
      now: () => now,
      enableTimers: false,
      quietMs: 2000,
      onEvent: ({ notification }) => {
        if (notification) notifications.push(notification);
      },
    });

    let registeredTool = null;
    let promptSection = null;
    const fakeCtx = {
      inject(deps, cb) {
        if (deps.includes('tools')) {
          cb({ tools: { register: (t) => { registeredTool = t; return () => {}; } } });
        }
        if (deps.includes('systemPrompt')) {
          cb({ systemPrompt: { section: (s) => { promptSection = s; return () => {}; } } });
        }
      },
    };
    registerAgentTools(fakeCtx, { terminalHub: termHub });
    assert.ok(registeredTool);
    assert.equal(registeredTool.name, 'dockbar_terminal');
    assert.ok(promptSection);

    // 1. Batch create 2 interactive Agent CLI terminals
    const created = await registeredTool.execute({
      action: 'create',
      terminals: [
        { name: 'Claude 前端', cwd: '/tmp', initCmd: 'claude' },
        { name: 'Codex 后端', cwd: '/tmp', initCmd: 'codex' },
      ],
    });
    assert.equal(created.ok, true);
    assert.equal(created.created.length, 2);
    const idA = created.created[0].app.id;
    const idB = created.created[1].app.id;

    // 2. Batch send distinct prompts to both CLIs in parallel
    const sent = await registeredTool.execute({
      action: 'send',
      targets: [
        { appId: idA, text: 'review header css', pressEnter: true },
        { appId: idB, text: 'audit auth middleware', pressEnter: true },
      ],
    });
    assert.equal(sent.ok, true);
    assert.equal(handles[0].writes.includes('review header css'), true);
    assert.equal(handles[1].writes.includes('audit auth middleware'), true);

    // 3. Terminal A emits OSC 9 completion; Terminal B streams text & settles after quietMs
    now += 2500;
    handles[0].output.emit('data', '\x1b[32mHeader CSS looks good!\x1b[0m\r\n\x1b]9;Claude finished\x07');
    handles[1].output.emit('data', 'Auth middleware audit complete: 0 critical issues found.\r\n');

    // wait(mode='any') returns immediately because Terminal A already signaled OSC 9!
    const waitAny = await registeredTool.execute({
      action: 'wait',
      appIds: [idA, idB],
      mode: 'any',
      timeoutMs: 3000,
    });
    assert.equal(waitAny.ok, true);
    assert.equal(waitAny.timedOut, false);
    assert.equal(waitAny.readyIds.includes(idA), true);
    assert.match(waitAny.results[idA].output, /Header CSS looks good!/);
    assert.equal(notifications.some((n) => n.appId === idA), true);

    // Advance virtual clock so Terminal B settles quietly -> pollActivity marks B awaiting-input
    now += 3000;
    await termHub.pollActivity();

    const waitAll = await registeredTool.execute({
      action: 'wait',
      appIds: [idA, idB],
      mode: 'all',
      timeoutMs: 3000,
    });
    assert.equal(waitAll.ok, true);
    assert.equal(waitAll.timedOut, false);
    assert.deepEqual(waitAll.readyIds.sort(), [idA, idB].sort());
    assert.match(waitAll.results[idB].output, /Auth middleware audit complete/);

    // 4. Batch read clean output from both
    const readRes = await registeredTool.execute({ action: 'read', appIds: [idA, idB] });
    assert.equal(readRes.ok, true);
    assert.match(readRes.results[idA].output, /Header CSS looks good!/);
    assert.match(readRes.results[idB].output, /0 critical issues/);

    // 5. Batch close both terminals
    const closed = await registeredTool.execute({ action: 'control', controlOp: 'close', appIds: [idA, idB] });
    assert.equal(closed.ok, true);
    assert.equal(termHub.listTerminals().length, 0);

    termHub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('widgetHub renders templates, evaluates thresholds, polls HTTP/manual metrics, and supports ephemeral runtime widgets', async () => {
  const dir = createTempDir();
  try {
    assert.equal(renderWidgetTemplate('余额 ¥{{balance}} ({{status}})', { balance: 128.5, status: 'OK' }), '余额 ¥128.5 (OK)');
    assert.equal(evaluateCondition('memPct >= 85', { memPct: 90 }), true);
    assert.equal(evaluateCondition('memPct >= 85', { memPct: 60 }), false);
    assert.equal(evaluateCondition('status == "down"', { status: 'down' }), true);

    const configStore = createConfigStore({
      configPath: join(dir, 'config.json'),
    });
    configStore.update({
      widgets: [
        {
          id: 'w-bal',
          name: '余额',
          source: 'http',
          url: '/api/quota',
          template: '¥{{remaining}}',
          warnWhen: 'remaining < 20',
          intervalMs: 10000,
        },
        {
          id: 'w-progress',
          name: '发布进度',
          source: 'manual',
          value: '3/5',
          tone: 'info',
        },
      ],
    });

    const snapshots = [];
    const hub = createWidgetHub({
      configStore,
      enableTimers: false,
      getBaseOrigin: () => 'http://127.0.0.1:45678',
      fetchFn: async (url) => {
        assert.equal(url, 'http://127.0.0.1:45678/api/quota');
        return { ok: true, text: async () => JSON.stringify({ remaining: 12.5 }), json: async () => ({ remaining: 12.5 }) };
      },
      onChange: (list) => snapshots.push(list),
    });
    hub.start();
    await hub.refreshOne('w-bal');

    const all = hub.getSnapshots();
    const bal = all.find((x) => x.id === 'w-bal');
    assert.equal(bal.text, '¥12.5');
    assert.equal(bal.tone, 'warn');

    const prog = all.find((x) => x.id === 'w-progress');
    assert.equal(prog.text, '3/5');
    assert.equal(prog.tone, 'info');

    // Ephemeral runtime widget via setRuntimeWidget
    const disposeRt = hub.setRuntimeWidget('rt-1', { name: '构建', text: '打包中 68%', tone: 'info' });
    assert.equal(hub.getSnapshots().some((x) => x.id === 'rt-1' && x.text === '打包中 68%'), true);
    disposeRt();
    assert.equal(hub.getSnapshots().some((x) => x.id === 'rt-1'), false);

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('actionHub runs dsh-nav, http-toggle, prompt, and open-app actions with UI command dispatch', async () => {
  const dir = createTempDir();
  try {
    const configStore = createConfigStore({
      configPath: join(dir, 'config.json'),
    });
    configStore.update({
      actions: [
        { id: 'act-plugins', name: '插件管理', icon: 'store', target: { type: 'dsh-nav', route: 'plugins' } },
        { id: 'act-toggle', name: '快捷开关', icon: 'shield', target: { type: 'http-toggle', url: '/plugin/toggle', field: 'enabled' } },
        { id: 'act-prompt', name: '今日待办', icon: 'spark', target: { type: 'prompt', prompt: '查看今日待办事项' } },
      ],
    });

    let toggleEnabled = false;
    const emitted = [];
    const hub = createActionHub({
      configStore,
      enableTimers: false,
      getBaseOrigin: () => 'http://127.0.0.1:45678',
      emitUiCommand: (cmd) => emitted.push(cmd),
      fetchFn: async (url, init = {}) => {
        assert.equal(url, 'http://127.0.0.1:45678/plugin/toggle');
        if ((init.method || 'GET').toUpperCase() === 'POST') {
          const parsed = JSON.parse(init.body || '{}');
          toggleEnabled = Boolean(parsed.enabled);
        }
        return { ok: true, json: async () => ({ enabled: toggleEnabled }), text: async () => JSON.stringify({ enabled: toggleEnabled }) };
      },
    });
    hub.start();

    const r1 = await hub.trigger('act-plugins');
    assert.equal(r1.ok, true);
    assert.equal(r1.uiCommand.type, 'dsh_nav');
    assert.equal(r1.uiCommand.route, 'plugins');

    const r2 = await hub.trigger('act-toggle');
    assert.equal(r2.ok, true);
    assert.equal(r2.active, true);
    assert.equal(hub.getStates()['act-toggle'].active, true);

    // Deleting an http-toggle action must prune stale toggleStates on syncWithConfig
    configStore.update({
      actions: configStore.load().actions.filter((a) => a.id !== 'act-toggle'),
    });
    hub.syncWithConfig();
    assert.equal('act-toggle' in hub.getStates(), false);

    const r3 = await hub.trigger('act-prompt');
    assert.equal(r3.ok, true);
    assert.equal(r3.uiCommand.type, 'send_prompt');
    assert.equal(emitted.some((c) => c.type === 'send_prompt' && c.prompt === '查看今日待办事项'), true);

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('dockbar Agent tool provides full conversational CRUD over apps, widgets, actions, and UI commands', async () => {
  const dir = createTempDir();
  try {
    const configStore = createConfigStore({
      configPath: join(dir, 'config.json'),
    });
    const emitted = [];
    const factsHub = createFactsHub({ configStore, enableTimers: false });
    const widgetHub = createWidgetHub({
      configStore,
      enableTimers: false,
      onChange: (list) => factsHub.updateWidgets(list),
    });
    const actionHub = createActionHub({
      configStore,
      enableTimers: false,
      emitUiCommand: (c) => emitted.push(c),
      onChange: (states) => factsHub.updateActionStates(states),
    });

    const tools = new Map();
    const fakeCtx = {
      inject(deps, cb) {
        if (deps.includes('tools')) {
          cb({ tools: { register: (t) => { tools.set(t.name, t); return () => {}; } } });
        }
        if (deps.includes('systemPrompt')) {
          cb({ systemPrompt: { section: () => () => {} } });
        }
      },
    };
    registerAgentTools(fakeCtx, {
      configStore,
      factsHub,
      widgetHub,
      actionHub,
      terminalHub: null,
      emitUiCommand: (c) => emitted.push(c),
    });

    const dockbarTool = tools.get('dockbar');
    assert.ok(dockbarTool, 'dockbar tool must be registered');

    // Add local web app
    const addApp = await dockbarTool.execute({
      action: 'add_app',
      name: 'Vite 前端',
      url: 'http://127.0.0.1:5173',
    });
    assert.equal(addApp.ok, true);
    assert.equal(configStore.load().apps.length, 1);

    // Push live manual widget
    const setW = await dockbarTool.execute({
      action: 'set_widget_value',
      id: 'w-deploy',
      name: '部署',
      value: '构建完成 ✓',
      tone: 'ok',
    });
    assert.equal(setW.ok, true);
    assert.equal(widgetHub.getSnapshots().some((w) => w.id === 'w-deploy' && w.text === '构建完成 ✓'), true);

    // Add & trigger DSH plugin action
    const addAct = await dockbarTool.execute({
      action: 'add_action',
      name: '插件管理',
      icon: 'store',
      actionType: 'dsh-nav',
      route: 'plugins',
    });
    assert.equal(addAct.ok, true);
    const trig = await dockbarTool.execute({ action: 'trigger_action', id: addAct.button.id });
    assert.equal(trig.ok, true);

    // Drive live UI switch + toast
    const uiRes = await dockbarTool.execute({ action: 'ui', uiCommand: 'switch_app', appId: addApp.app.id });
    assert.equal(uiRes.ok, true);
    assert.equal(emitted.some((c) => c.type === 'switch_app' && c.appId === addApp.app.id), true);

    // Check full status report
    const st = await dockbarTool.execute({ action: 'inspect' });
    assert.equal(st.ok, true);
    assert.equal(st.apps.length, 1);
    assert.equal(st.actions.length, 1);
    assert.equal(st.widgets.some((w) => w.id === 'w-deploy'), true);

    factsHub.dispose();
    widgetHub.dispose();
    actionHub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('client UI copy is brand-neutral, never exposes private branding/plugins, and cleanly separates 5 generic categories', () => {
  const clientSrc = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  assert.equal(/pi-web|Pi Web/i.test(clientSrc), false, 'client.js should not mention pi-web');
  assert.equal(/\bACAI\b|evoloop|dsh-wiki|balance-strip|\.dsh-k-btn|\.dsh-al-btn/i.test(clientSrc), false, 'client.js should not leak private brand or plugin identifiers');
  assert.match(clientSrc, /'工作台'/);
  assert.match(clientSrc, /本地 Web/);
  assert.match(clientSrc, /线上 Web/);
  assert.match(clientSrc, /终端/);
  assert.match(clientSrc, /数据显示/);
  assert.match(clientSrc, /插件按钮/);
  assert.match(clientSrc, /dockbar\.tray/);
});

test('pluginCatalog auto-discovers installed plugins, declarative dsh.dockbar manifests, and native workbench entries', () => {
  const dir = createTempDir('dockbar-profile-');
  try {
    mkdirSync(join(dir, 'node_modules', 'dsh-session-manager'), { recursive: true });
    mkdirSync(join(dir, 'node_modules', 'dsh-custom-crm'), { recursive: true });
    mkdirSync(join(dir, 'node_modules', 'dsh-mystery-tool'), { recursive: true });

    writeFileSync(join(dir, 'package.json'), JSON.stringify({
      name: 'dsh-profile-test',
      dsh: {
        profile: {
          bundles: [
            '@deepseek-ai/dsh-base',
            'dsh-dockbar',
            'dsh-session-manager',
            'dsh-custom-crm',
            'dsh-mystery-tool',
          ],
        },
      },
    }));
    writeFileSync(join(dir, 'node_modules', 'dsh-session-manager', 'package.json'), JSON.stringify({
      name: 'dsh-session-manager',
      version: '1.2.4',
    }));
    // Plugin declaring its own `dsh.dockbar` manifest
    writeFileSync(join(dir, 'node_modules', 'dsh-custom-crm', 'package.json'), JSON.stringify({
      name: 'dsh-custom-crm',
      version: '1.2.0',
      dsh: {
        dockbar: {
          label: 'CRM 助手',
          actions: [
            { id: 'crm-open', name: '今日跟进', icon: 'bolt', target: { type: 'prompt', prompt: '列出今日 CRM 待跟进客户' } },
          ],
          widgets: [
            { id: 'crm-leads', name: '待跟进', source: 'http', url: '/crm/leads', template: '{{count}} 条' },
          ],
        },
      },
    }));
    // Unknown third-party plugin with no dockbar metadata -> auto-generates plugin-bundle button!
    writeFileSync(join(dir, 'node_modules', 'dsh-mystery-tool', 'package.json'), JSON.stringify({
      name: 'dsh-mystery-tool',
      version: '0.1.0',
      description: '某个新装的第三方插件',
    }));

    const cat = discoverProfileCatalog({ profileDir: dir });
    assert.equal(cat.installedPlugins.length, 3);
    assert.equal(cat.suggestedActions.some((a) => a.packageName === 'dsh-session-manager' && a.target.route === 'settings'), true);
    assert.equal(cat.suggestedActions.some((a) => a.packageName === 'dsh-custom-crm' && a.name === '今日跟进'), true);
    assert.equal(cat.suggestedActions.some((a) => a.packageName === 'dsh-mystery-tool' && a.target.route === 'plugin-bundle' && a.target.bundleName === 'dsh-mystery-tool'), true);
    // Uninstalled plugin (dsh-tabbit) must NOT appear in suggestions
    assert.equal(cat.suggestedActions.some((a) => a.packageName === 'dsh-tabbit'), false);
    // Discovered widgets from dsh-custom-crm manifest
    assert.equal(cat.suggestedWidgets.some((w) => w.packageName === 'dsh-custom-crm' && w.name === '待跟进'), true);
    // Universal workbench entries present
    assert.equal(cat.suggestedActions.some((a) => a.group === 'workbench' && a.target.route === 'settings'), true);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('actionHub supports programmatic runtime plugin actions via ctx.dockbar.registerAction', async () => {
  const dir = createTempDir();
  try {
    const configStore = createConfigStore({
      configPath: join(dir, 'config.json'),
    });
    const runtimeSnapshots = [];
    const hub = createActionHub({
      configStore,
      enableTimers: false,
      onRuntimeActionsChange: (list) => runtimeSnapshots.push(list),
    });

    let toggled = false;
    const dispose = hub.registerRuntimeAction('ext-shield', {
      name: '安全模式',
      icon: 'shield',
      badge: 'OFF',
      active: false,
      onClick: async () => {
        toggled = !toggled;
        return { ok: true, active: toggled, message: toggled ? '已开启安全模式' : '已关闭安全模式' };
      },
    });

    assert.equal(hub.getRuntimeActions().length, 1);
    const res = await hub.trigger('ext-shield');
    assert.equal(res.ok, true);
    assert.equal(res.active, true);
    assert.equal(hub.getRuntimeActions()[0].active, true);

    dispose();
    assert.equal(hub.getRuntimeActions().length, 0);
    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('visitStore persists per-app lastUrl across restarts, resets on demand, and prunes deleted apps', () => {
  const dir = createTempDir('dockbar-visit-');
  try {
    const statePath = join(dir, 'visit-state.json');
    const s1 = createVisitStore({ statePath });
    assert.equal(s1.record('app-1', { url: 'http://127.0.0.1:30141/?session=abc-123', title: '我的对话' }), true);
    assert.equal(s1.record('app-1', { url: 'javascript:alert(1)', title: 'bad' }), false);

    // Reload from disk (simulates app restart)
    const s2 = createVisitStore({ statePath });
    const all = s2.getAll();
    assert.equal(all['app-1'].lastUrl, 'http://127.0.0.1:30141/?session=abc-123');
    assert.equal(all['app-1'].lastTitle, '我的对话');

    // Prune removes deleted apps while keeping active ones
    s2.record('app-deleted', { url: 'https://www.kimi.com/chat/999', title: 'Kimi' });
    s2.pruneWithApps([{ id: 'app-1', kind: 'web', url: 'http://127.0.0.1:30141/' }]);
    assert.equal(Boolean(s2.getAll()['app-deleted']), false);
    assert.equal(s2.getAll()['app-1'].lastUrl, 'http://127.0.0.1:30141/?session=abc-123');

    // Explicit reset clears single app
    assert.equal(s2.reset('app-1'), true);
    assert.equal(s2.getAll()['app-1'], undefined);
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('factsHub supports single-item dismiss and native memory telemetry without personal endpoints', async () => {
  const dir = createTempDir('dockbar-notif-');
  try {
    const store = createConfigStore({ configPath: join(dir, 'config.json') });
    const hub = createFactsHub({ configStore: store, enableTimers: false });

    // Default showSystemMem is false -> no telemetry
    await hub.pollTelemetry();
    assert.equal(hub.getSnapshot().telemetry, null);

    // When user explicitly enables showSystemMem -> native cross-platform memory + free storage works with zero daemon
    store.update({ notifications: { showSystemMem: true } });
    await hub.pollTelemetry();
    const t = hub.getSnapshot().telemetry;
    assert.match(t?.text || '', /^内存 \d+% · 余 [\d.]+[MGT]$/);
    assert.ok(t?.detail?.includes('存储剩余'), 'telemetry detail must include free storage info');
    assert.equal(typeof t?.memPct, 'number');
    assert.equal(typeof t?.diskAvailGB, 'number');

    // Push two notifications, dismiss one cleanly
    hub.pushNotification({ id: 'n-1', title: '任务 A', body: '完成 A' });
    hub.pushNotification({ id: 'n-2', title: '任务 B', body: '完成 B' });
    assert.equal(hub.getSnapshot().notifications.length, 2);

    hub.ack({ notificationId: 'n-1', dismiss: true });
    assert.equal(hub.getSnapshot().notifications.length, 1);
    assert.equal(hub.getSnapshot().notifications[0].id, 'n-2');
    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('client.js registers valid cross-platform shortcuts without reserved keys, revision churn, or stale webview focus', () => {
  const clientSrc = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  assert.equal(/32101/.test(clientSrc), false, 'client.js must not hardcode personal telemetry ports');
  assert.equal(/code:\s*'(ArrowLeft|ArrowRight|ArrowUp|ArrowDown)'/.test(clientSrc), false,
    'must not register arrow keys which DSH desktop:linux rejects as reserved');
  assert.match(clientSrc, /dockbar\.workbench/);
  assert.match(clientSrc, /dockbar\.toggleLast/);
  assert.match(clientSrc, /dockbar\.prevApp/);
  assert.match(clientSrc, /dockbar\.nextApp/);
  assert.match(clientSrc, /BracketLeft/);
  assert.match(clientSrc, /BracketRight/);
  assert.match(clientSrc, /dockbar\.notifications/);
  assert.match(clientSrc, /dockbar\.slot/);
  assert.match(clientSrc, /focusHostSurface/);
  assert.match(clientSrc, /syncInert/);
  assert.match(clientSrc, /ctx\.inject\(\['shortcuts'\]/);
  assert.match(clientSrc, /dockbar-apps-scroll/);
  assert.match(clientSrc, /dockbar-tray-scroll/);
  assert.match(clientSrc, /reorderList/);
  assert.match(clientSrc, /moveListItem/);
  assert.match(clientSrc, /dockbar-pending-card/);
  assert.match(clientSrc, /暂无待处理或未读消息/);
  assert.equal(/dockbar-pop-filters/.test(clientSrc), false, 'notification center should show pending + unread together without filter tabs');
  assert.equal(/overflowOpen/.test(clientSrc), false, 'dead overflowOpen state should be removed');
  assert.equal(/dockbar-stage-pill/.test(clientSrc), false, 'dead dockbar-stage-pill CSS should be removed');
  assert.equal(/添加到 Dockbar/.test(clientSrc), false, 'modal heading should use consistent Chinese naming');
});

test('parts/compose.mjs output matches committed lib/client.js byte-for-byte and localService user messages are brand-neutral', () => {
  const built = composeClient();
  const committed = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  assert.equal(built.parts, 9);
  assert.equal(built.source, committed, 'run `npm run build` after editing parts/*.js');

  const localSvcSrc = readFileSync(new URL('../lib/localService.js', import.meta.url), 'utf8');
  const userMsgLines = localSvcSrc
    .split('\n')
    .filter((l) => /message:\s*['"`]/.test(l));
  for (const line of userMsgLines) {
    assert.equal(/pi-web/i.test(line), false, `user-facing message in localService.js must not leak pi-web: ${line.trim()}`);
  }
});

test('dockbar Agent tool supports conversational reordering for apps, widgets, and actions', async () => {
  const dir = createTempDir('dockbar-reorder-');
  try {
    const configStore = createConfigStore({ configPath: join(dir, 'config.json') });
    configStore.update({
      apps: [
        { id: 'a1', name: 'Alpha', url: 'https://alpha.example.com/' },
        { id: 'a2', name: 'Beta', url: 'https://beta.example.com/' },
        { id: 'a3', name: 'Gamma', url: 'https://gamma.example.com/' },
      ],
      widgets: [
        { id: 'w1', name: 'W1', source: 'manual', value: '1' },
        { id: 'w2', name: 'W2', source: 'manual', value: '2' },
      ],
      actions: [
        { id: 'act1', name: '插件管理', icon: 'store', target: { type: 'dsh-nav', route: 'plugins' } },
        { id: 'act2', name: '打开设置', icon: 'sliders', target: { type: 'dsh-nav', route: 'settings' } },
      ],
    });
    const hub = createFactsHub({ configStore, enableTimers: false });
    let dockbarTool = null;
    const mockCtx = {
      inject(services, cb) {
        if (services.includes('tools')) {
          cb({
            tools: {
              register(spec) {
                if (spec.name === 'dockbar') dockbarTool = spec;
                return () => {};
              },
            },
          });
        }
      },
    };
    registerAgentTools(mockCtx, { configStore, hub });
    assert.ok(dockbarTool);

    // Move Gamma to first by name
    const r1 = await dockbarTool.execute({ action: 'reorder', target: 'app', name: 'Gamma', position: 'first' });
    assert.equal(r1.ok, true);
    assert.deepEqual(r1.order.map((x) => x.id), ['a3', 'a1', 'a2']);

    // Move Beta before Alpha
    const r2 = await dockbarTool.execute({ action: 'reorder', target: 'app', id: 'a2', beforeId: 'a1' });
    assert.equal(r2.ok, true);
    assert.deepEqual(r2.order.map((x) => x.id), ['a3', 'a2', 'a1']);

    // Explicit order array
    const r3 = await dockbarTool.execute({ action: 'reorder', target: 'app', order: ['a1', 'a2', 'a3'] });
    assert.equal(r3.ok, true);
    assert.deepEqual(r3.order.map((x) => x.id), ['a1', 'a2', 'a3']);

    // Direction move on actions & widgets
    const r4 = await dockbarTool.execute({ action: 'reorder', target: 'action', id: 'act2', direction: 'left' });
    assert.equal(r4.ok, true);
    assert.deepEqual(r4.order.map((x) => x.id), ['act2', 'act1']);

    const r5 = await dockbarTool.execute({ action: 'reorder', target: 'widget', id: 'w1', direction: 'right' });
    assert.equal(r5.ok, true);
    assert.deepEqual(r5.order.map((x) => x.id), ['w2', 'w1']);
    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('DSH 0.2.2 agent event payloads ({ agent, status }) and client running mirror emit workbench notifications', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dockbar-dsh-notif-'));
  try {
    const configStore = createConfigStore({ configPath: join(dir, 'config.json') });
    let t = 50000;
    const hub = createFactsHub({ configStore, now: () => (t += 100) });
    const emittedNotifs = [];
    hub.subscribe((ev, data) => {
      if (ev === 'notification') emittedNotifs.push(data);
    });

    // DSH 0.2.2 payload shape: { agent: { id, session, options }, source } / { agent, status }
    const agent = { id: 'sess-022', session: { id: 'sess-022' }, options: { cwd: '/tmp/proj' }, status: 'idle' };
    hub.onAgentCreated({ agent, source: 'fresh' });
    hub.applyClientSync({ sessionId: 'sess-022', clientId: 'c1', fields: { title: '实现登录模块', selected: false } });
    hub.onAgentStatus({ agent, status: 'running' });
    assert.equal(hub.getSnapshot().summary.dshRunning, 1);

    hub.onAgentStatus({ agent, status: 'idle' });
    let snap = hub.getSnapshot();
    assert.equal(snap.summary.dshRunning, 0);
    assert.equal(snap.summary.dshAttention, 1);
    assert.equal(snap.summary.unreadNotifications, 1);
    assert.equal(snap.attention.length, 1);
    assert.equal(snap.attention[0].source, 'dsh');
    assert.equal(snap.attention[0].title, '实现登录模块');
    assert.equal(emittedNotifs.length, 1);
    assert.equal(emittedNotifs[0].source, 'dsh');

    // Selecting the session inside DSH clears BOTH the dockbar attention pill AND the unread notification
    hub.applyClientSync({ sessionId: 'sess-022', clientId: 'c1', fields: { selected: true } });
    snap = hub.getSnapshot();
    assert.equal(snap.summary.dshAttention, 0);
    assert.equal(snap.summary.unreadNotifications, 0);
    assert.equal(snap.attention.length, 0);

    // Belt-and-suspenders client-side running mirror (even if host agent/status was missed)
    hub.applyClientSync({ sessionId: 'sess-mirror', clientId: 'c1', fields: { title: '后台任务', running: true, selected: false } });
    assert.equal(hub.getSnapshot().summary.dshRunning, 1);
    hub.applyClientSync({ sessionId: 'sess-mirror', clientId: 'c1', fields: { running: false } });
    snap = hub.getSnapshot();
    assert.equal(snap.summary.dshAttention, 1);
    assert.equal(snap.summary.unreadNotifications, 1);
    assert.equal(snap.attention.some((a) => a.sessionId === 'sess-mirror'), true);

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Pending items are never double-counted and clearing from ANY entry point syncs dockbar, bell, and notification center', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dockbar-linked-ack-'));
  try {
    const configStore = createConfigStore({ configPath: join(dir, 'config.json') });
    let t = 60000;
    const hub = createFactsHub({ configStore, now: () => (t += 100) });
    const emittedNotifs = [];
    hub.subscribe((ev, data) => {
      if (ev === 'notification') emittedNotifs.push(data);
    });

    // 1. DSH pending approval: fires OS notification event, shows once in pendingCount, NOT double-counted in unreadNotifications
    hub.applyClientSync({ sessionId: 'sess-p1', clientId: 'c1', fields: { title: '部署审批', pendingInteraction: 'approval' } });
    let snap = hub.getSnapshot();
    assert.equal(snap.summary.pendingCount, 1);
    assert.equal(snap.summary.unreadNotifications, 0);
    assert.equal(emittedNotifs.some((n) => n.kind === 'pending' && n.sessionId === 'sess-p1'), true);

    // Resolving pending interaction inside DSH clears it everywhere
    hub.applyClientSync({ sessionId: 'sess-p1', clientId: 'c1', fields: { pendingInteraction: '' } });
    snap = hub.getSnapshot();
    assert.equal(snap.summary.pendingCount, 0);
    assert.equal(snap.summary.unreadNotifications, 0);
    assert.equal(snap.attention.length, 0);

    // 2. Dismissing a notification in Message Center ALSO clears the dockbar attention pill & returns ackedTerminalIds
    hub.updateTerminals({
      terminals: [
        { appId: 'term-1', name: 'Claude CLI', status: 'running', activity: 'completed', busy: false, completed: true, finishedAt: t, lastSignal: 'Done' },
      ],
      notification: {
        id: 'term-done:term-1:1',
        source: 'terminal',
        appId: 'term-1',
        sessionId: 'term-1',
        kind: 'completed',
        title: '终端 · Claude CLI',
        body: 'Done',
        ts: t,
      },
    });
    snap = hub.getSnapshot();
    assert.equal(snap.summary.terminalUnread, 1);
    assert.equal(snap.summary.unreadNotifications, 1);
    assert.equal(snap.attention.length, 1);

    const dismissRes = hub.ack({ notificationId: 'term-done:term-1:1', dismiss: true });
    assert.deepEqual(dismissRes.ackedTerminalIds, ['term-1']);
    snap = hub.getSnapshot();
    assert.equal(snap.summary.terminalUnread, 0);
    assert.equal(snap.summary.unreadNotifications, 0);
    assert.equal(snap.attention.length, 0);

    // 3. Clicking a Dockbar app tab directly (ack({ appId })) clears both attention pill & unread notifications
    hub.updateTerminals({
      terminals: [
        { appId: 'term-2', name: 'Codex CLI', status: 'running', activity: 'completed', busy: false, completed: true, finishedAt: t + 50, lastSignal: 'Ready' },
      ],
      notification: {
        id: 'term-done:term-2:2',
        source: 'terminal',
        appId: 'term-2',
        sessionId: 'term-2',
        kind: 'completed',
        title: '终端 · Codex CLI',
        body: 'Ready',
        ts: t + 50,
      },
    });
    assert.equal(hub.getSnapshot().summary.terminalUnread, 1);
    assert.equal(hub.getSnapshot().summary.unreadNotifications, 1);

    const tabRes = hub.ack({ appId: 'term-2' });
    assert.deepEqual(tabRes.ackedTerminalIds, ['term-2']);
    snap = hub.getSnapshot();
    assert.equal(snap.summary.terminalUnread, 0);
    assert.equal(snap.summary.unreadNotifications, 0);
    assert.equal(snap.attention.length, 0);

    // 4. Repeated background completions for the same session supersede into 1 crisp unread entry
    hub.pushNotification({ id: 'dsh-done:s-dup:1', source: 'dsh', appId: 'workbench', sessionId: 's-dup', kind: 'completed', title: '工作台 · 任务已完成', body: '第 1 轮', ts: t + 100 });
    hub.pushNotification({ id: 'dsh-done:s-dup:2', source: 'dsh', appId: 'workbench', sessionId: 's-dup', kind: 'completed', title: '工作台 · 任务已完成', body: '第 2 轮', ts: t + 200 });
    snap = hub.getSnapshot();
    const dupUnread = snap.notifications.filter((n) => !n.read && n.sessionId === 's-dup');
    assert.equal(dupUnread.length, 1);
    assert.equal(dupUnread[0].body, '第 2 轮');

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Auto-fill catalog filters disabled plugins and every native action icon is preserved by configStore', () => {
  const dir = mkdtempSync(join(tmpdir(), 'dockbar-autofill-'));
  try {
    const profileDir = join(dir, 'profile');
    mkdirSync(join(profileDir, 'node_modules', 'dsh-enabled-plug'), { recursive: true });
    mkdirSync(join(profileDir, 'node_modules', 'dsh-disabled-plug'), { recursive: true });
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify({
      name: 'test-profile',
      dsh: { profile: { bundles: ['@deepseek-ai/dsh-base', 'dsh-dockbar', 'dsh-enabled-plug'] } },
      dependencies: { 'dsh-enabled-plug': '1.0.0', 'dsh-disabled-plug': '1.0.0' },
    }));
    writeFileSync(join(profileDir, 'node_modules', 'dsh-enabled-plug', 'package.json'), JSON.stringify({
      name: 'dsh-enabled-plug',
      version: '1.0.0',
      dsh: { displayName: '已启用插件' },
    }));
    writeFileSync(join(profileDir, 'node_modules', 'dsh-disabled-plug', 'package.json'), JSON.stringify({
      name: 'dsh-disabled-plug',
      version: '1.0.0',
      dsh: { displayName: '未启用插件' },
    }));

    const catalog = discoverProfileCatalog({ profileDir });
    const pluginActionPkgs = catalog.suggestedActions.filter((a) => a.group === 'plugin').map((a) => a.packageName);
    assert.deepEqual(pluginActionPkgs, ['dsh-enabled-plug']);

    // Verify EVERY suggested action's icon survives configStore normalization intact (e.g. 'plus', 'globe')
    const store = createConfigStore({ configPath: join(dir, 'config.json') });
    const saved = store.update({
      actions: catalog.suggestedActions.map((a, i) => ({
        id: `act-${i}`,
        name: a.name,
        icon: a.icon,
        tooltip: a.tooltip,
        target: a.target,
      })),
    });
    for (let i = 0; i < catalog.suggestedActions.length; i += 1) {
      assert.equal(saved.actions[i].icon, catalog.suggestedActions[i].icon, `icon preserved for ${catalog.suggestedActions[i].name}`);
    }
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('Unified leftOrder interleaves apps and plugin buttons across configStore, Agent reorder, and Cmd/Ctrl+2..9 shortcuts', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dockbar-left-order-'));
  try {
    const configStore = createConfigStore({ configPath: join(dir, 'config.json') });
    const hub = createFactsHub({ configStore });
    let dockbarTool = null;
    const mockCtx = {
      inject(deps, cb) {
        if (deps.includes('tools')) {
          cb({
            tools: {
              register(spec) {
                if (spec.name === 'dockbar') dockbarTool = spec;
                return () => {};
              },
            },
          });
        }
      },
    };
    registerAgentTools(mockCtx, { configStore, hub });

    configStore.update({
      apps: [
        { id: 'app-a', name: '应用A', url: 'https://a.example.com' },
        { id: 'app-b', name: '应用B', url: 'https://b.example.com' },
      ],
      actions: [
        { id: 'act-1', name: '插件管理', icon: 'store', target: { type: 'dsh-nav', route: 'plugins' } },
      ],
    });
    assert.deepEqual(configStore.load().leftOrder, ['app:app-a', 'app:app-b', 'action:act-1']);

    // Interleave plugin button before app-b via conversational reorder (default target: 'left')
    const r1 = await dockbarTool.execute({ action: 'reorder', id: 'act-1', beforeId: 'app-b' });
    assert.equal(r1.ok, true);
    assert.equal(r1.target, 'left');
    assert.deepEqual(configStore.load().leftOrder, ['app:app-a', 'action:act-1', 'app:app-b']);
    assert.deepEqual(
      r1.order.map((x) => ({ ref: x.ref, digit: x.shortcutDigit })),
      [
        { ref: 'app:app-a', digit: 2 },
        { ref: 'action:act-1', digit: 3 },
        { ref: 'app:app-b', digit: 4 },
      ],
    );

    // Move plugin button to very first slot (Cmd/Ctrl+2)
    const r2 = await dockbarTool.execute({ action: 'reorder', id: 'act-1', position: 'first' });
    assert.equal(r2.ok, true);
    assert.deepEqual(configStore.load().leftOrder, ['action:act-1', 'app:app-a', 'app:app-b']);

    // Deleting app-a from interleaved ['app:app-a', 'action:act-1', 'app:app-b'] must NOT teleport app-b left of act-1
    configStore.update({ leftOrder: ['app:app-a', 'action:act-1', 'app:app-b'] });
    configStore.update({ apps: configStore.load().apps.filter((a) => a.id !== 'app-a') });
    assert.deepEqual(configStore.load().leftOrder, ['action:act-1', 'app:app-b']);

    // Separate getUrl / toggleUrl on http-toggle survives configStore and posts to toggleUrl in actionHub
    const savedToggle = configStore.update({
      actions: [
        ...configStore.load().actions,
        {
          id: 'act-tog',
          name: '测试开关',
          icon: 'shield',
          target: { type: 'http-toggle', url: '/plug/status', getUrl: '/plug/status', toggleUrl: '/plug/toggle', field: 'on' },
        },
      ],
    });
    const togSpec = savedToggle.actions.find((a) => a.id === 'act-tog');
    assert.equal(togSpec.target.toggleUrl, '/plug/toggle');
    const seenUrls = [];
    const ah = createActionHub({
      configStore,
      enableTimers: false,
      getBaseOrigin: () => 'http://127.0.0.1:9999',
      fetchFn: async (url) => {
        seenUrls.push(url);
        return { ok: true, async json() { return { on: true }; } };
      },
    });
    const togRes = await ah.trigger('act-tog', { broadcastUi: false });
    assert.equal(togRes.ok, true);
    assert.equal(seenUrls[0], 'http://127.0.0.1:9999/plug/toggle');
    ah.dispose();

    // widgetHub reads text/plain HTTP responses once without double-reading body stream
    configStore.update({
      widgets: [{ id: 'w-txt', name: '健康', source: 'http', url: 'http://127.0.0.1:9999/health' }],
    });
    const wh = createWidgetHub({
      configStore,
      enableTimers: false,
      fetchFn: async () => new Response('healthy', { status: 200, headers: { 'content-type': 'text/plain' } }),
    });
    const wSnaps = await wh.pollDue(true);
    assert.equal(wSnaps[0].text, 'healthy');
    assert.equal(wSnaps[0].tone, 'ok');
    wh.dispose();

    // Verify client.js dispatches Cmd/Ctrl+2..9 via activateLeftItem
    const clientSrc = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
    assert.ok(clientSrc.includes('store.activateLeftItem(i)'), 'native shortcuts must dispatch unified left items');
    assert.ok(clientSrc.includes('store.activateLeftItem(idx - 1)'), 'fallback keydown must dispatch unified left items');
    assert.ok(clientSrc.includes('底栏显示本机内存与存储'), 'toggle label should mention memory and storage');
    assert.equal(/snapshot\.telemetry\s*&&\s*\(snapshot\.widgets/.test(clientSrc), false,
      'telemetry must still render alongside configured widgets');

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('systemMetrics accurately computes memory & free storage across macOS, Linux, and Windows', async () => {
  // 1. macOS Activity Monitor formula (32 GB Apple Silicon sample: ~68%, NOT naive ~91%)
  const vmSample = [
    'Mach Virtual Memory Statistics: (page size of 16384 bytes)',
    'Pages free:                                   135472.',
    'Pages active:                                 720101.',
    'Pages inactive:                               671382.',
    'Pages speculative:                             52359.',
    'Pages wired down:                             252685.',
    'Pages purgeable:                               36300.',
    'File-backed pages:                            470175.',
    'Anonymous pages:                              973667.',
    'Pages occupied by compressor:                 225498.',
  ].join('\n');
  const macMem = parseDarwinVmStat(vmSample, 34359738368);
  assert.ok(macMem);
  assert.equal(macMem.pct, 67);
  assert.ok(macMem.breakdown.cachedBytes > 7 * 1024 ** 3);

  // 2. Linux /proc/meminfo (modern MemAvailable & legacy fallback)
  const linuxModern = parseLinuxMemInfo([
    'MemTotal:       16384000 kB',
    'MemFree:         1024000 kB',
    'MemAvailable:    8192000 kB',
    'Buffers:          512000 kB',
    'Cached:          6656000 kB',
  ].join('\n'));
  assert.equal(linuxModern.pct, 50);

  const linuxLegacy = parseLinuxMemInfo([
    'MemTotal:       10000000 kB',
    'MemFree:         2000000 kB',
    'Buffers:          500000 kB',
    'Cached:          3500000 kB',
    'SReclaimable:     500000 kB',
    'Shmem:            500000 kB',
  ].join('\n'));
  // avail = 2000000 + 500000 + 3500000 + 500000 - 500000 = 6000000 -> used = 40%
  assert.equal(linuxLegacy.pct, 40);

  // 3. Storage formatting & OS-specific bases (darwin SI 1000^3 vs win32/linux GiB 1024^3)
  assert.equal(formatStorageShort(57_000_000_000, { platform: 'darwin' }), '57G');
  assert.equal(formatStorageShort(57_000_000_000, { platform: 'linux' }), '53G');
  assert.equal(formatStorageShort(8.4 * 1024 ** 3, { platform: 'win32' }), '8.4G');
  assert.equal(formatStorageShort(1.5 * 1000 ** 4, { platform: 'darwin' }), '1.5T');

  // 4. Target path resolution per OS
  assert.equal(resolveDiskTargetPath({ platform: 'darwin', existsSync: () => true }), '/System/Volumes/Data');
  assert.equal(resolveDiskTargetPath({ platform: 'win32', homedir: 'D:\\Users\\alice' }), 'D:\\');
  assert.equal(resolveDiskTargetPath({ platform: 'linux', homedir: '/home/bob' }), '/home/bob');

  // 5. POSIX df fallback parser
  const dfParsed = parsePosixDfOutput(
    'Filesystem 1024-blocks Used Available Capacity Mounted on\n/dev/sda1 104857600 52428800 52428800 50% /\n',
  );
  assert.equal(dfParsed.availBytes, 52428800 * 1024);

  // 6. Warning threshold triggers on low disk (<10 GB) even when memory is healthy
  const lowDiskPayload = formatSystemTelemetry(
    { totalBytes: 32 * 1024 ** 3, usedBytes: 12 * 1024 ** 3, availBytes: 20 * 1024 ** 3, pct: 38, breakdown: null },
    { target: 'C:\\', totalBytes: 500 * 1024 ** 3, availBytes: 8.2 * 1024 ** 3 },
    { platform: 'win32' },
  );
  assert.equal(lowDiskPayload.level, 'warn');
  assert.equal(lowDiskPayload.text, '内存 38% · 余 8.2G');
  assert.ok(lowDiskPayload.detail.includes('(C:\\)'));

  // 7. Live collection on host OS returns valid memory & storage
  const live = await collectSystemMetrics();
  assert.ok(live);
  assert.ok(live.memPct >= 1 && live.memPct <= 100);
  assert.ok(live.diskAvailGB > 0);
  assert.match(live.text, /^内存 \d+% · 余 [\d.]+[MGT]$/);
});

test('localService classifies control vs foreground commands and supports detached foreground restart', async () => {
  assert.equal(isControlCommand('sh /Users/lym/.dsh/dockbar/pi-web-restart.sh'), true);
  assert.equal(isControlCommand('pm2 restart app'), true);
  assert.equal(isControlCommand('systemctl --user restart my-web'), true);
  assert.equal(isControlCommand('nohup node server.js >/tmp/s.log 2>&1 &'), true);
  assert.equal(isControlCommand('node server.js && echo ok'), true);
  assert.equal(isControlCommand('/Users/lym/.local/bin/pi-web --no-open'), false);
  assert.equal(isControlCommand('node server.js --port 8080'), false);
  assert.equal(isControlCommand('python3 -m http.server 8000'), false);

  assert.equal(isSshTunnelCommand('ssh -N -L 30141:127.0.0.1:30141 host', ''), true);
  assert.equal(isSshTunnelCommand('node /opt/app/server.js', ''), false);

  // Live detached foreground restart test with a tiny temporary HTTP server script
  if (process.platform !== 'win32') {
    const dir = createTempDir('dockbar-localsvc-');
    let serverPid = 0;
    try {
      const pidFile = join(dir, 'server.pid');
      const scriptFile = join(dir, 'mini-http.mjs');
      // Pick an available ephemeral port
      const net = await import('node:net');
      const port = await new Promise((resolve, reject) => {
        const s = net.createServer();
        s.once('error', reject);
        s.listen(0, '127.0.0.1', () => {
          const p = s.address().port;
          s.close(() => resolve(p));
        });
      });
      writeFileSync(
        scriptFile,
        `import http from 'node:http';\nimport fs from 'node:fs';\nfs.writeFileSync(${JSON.stringify(pidFile)}, String(process.pid));\nconst srv = http.createServer((_req, res) => { res.end('ok'); });\nsrv.listen(${port}, '127.0.0.1');\nsetTimeout(() => process.exit(0), 20000).unref();\n`,
      );
      const mgr = createLocalServiceManager({ dshHome: dir, log: { log() {} } });
      const app = {
        id: 'app-mini',
        name: 'Mini HTTP',
        url: `http://127.0.0.1:${port}/`,
        restartCmd: `${process.execPath} ${scriptFile}`,
      };
      const first = await mgr.restartApp(app);
      assert.equal(first.ok, true, first.message);
      const pid1 = Number(readFileSync(pidFile, 'utf8').trim());
      serverPid = pid1;
      assert.ok(pid1 > 0);

      // Restart again: must cleanly stop pid1 and start a fresh detached pid2
      const second = await mgr.restartApp(app);
      assert.equal(second.ok, true, second.message);
      const pid2 = Number(readFileSync(pidFile, 'utf8').trim());
      serverPid = pid2;
      assert.ok(pid2 > 0 && pid2 !== pid1, `expected new pid (pid1=${pid1}, pid2=${pid2})`);
    } finally {
      if (serverPid > 1) {
        try { process.kill(serverPid, 'SIGTERM'); } catch { /* ignore */ }
      }
      rmSync(dir, { recursive: true, force: true });
    }
  }
});

test('plugin buttons support toggleable panels, panel-popover (web/json/command), and runtime panel API', async () => {
  const dir = createTempDir();
  try {
    const store = createConfigStore({ configPath: join(dir, 'config.json') });
    const saved = store.update({
      actions: [
        {
          id: 'act-main',
          name: '好友',
          icon: 'spark',
          target: { type: 'dsh-nav', route: 'main-panel', panelId: 'friends' },
        },
        {
          id: 'act-sec',
          name: '归档',
          icon: 'sliders',
          target: { type: 'dsh-nav', route: 'settings', sectionId: 'archive-manager', sectionLabel: '归档管理' },
        },
        {
          id: 'act-right',
          name: 'EvoLoop',
          icon: 'spark',
          target: { type: 'dsh-nav', route: 'right-tab', tabId: 'evoloop', selector: '.dsh-al-btn' },
        },
        {
          id: 'act-pop-json',
          name: '状态浮窗',
          icon: 'bolt',
          target: { type: 'panel-popover', panelMode: 'json', url: '/my-plugin/status', width: 9999, height: 50 },
        },
        {
          id: 'act-pop-cmd',
          name: '命令浮窗',
          icon: 'terminal',
          target: { type: 'panel-popover', panelMode: 'command', command: 'echo hello-popover' },
        },
      ],
    });
    assert.equal(saved.actions.length, 5);
    assert.equal(saved.actions[0].target.panelId, 'friends');
    assert.equal(saved.actions[1].target.sectionId, 'archive-manager');
    assert.equal(saved.actions[2].target.selector, '.dsh-al-btn');
    // Width/height clamped cleanly
    assert.equal(saved.actions[3].target.width, 920);
    assert.equal(saved.actions[3].target.height, 180);

    const emitted = [];
    const hub = createActionHub({
      configStore: store,
      enableTimers: false,
      getBaseOrigin: () => 'http://127.0.0.1:41999',
      emitUiCommand: (c) => emitted.push(c),
      fetchFn: async (url) => {
        if (url === 'http://127.0.0.1:41999/my-plugin/status') {
          return {
            ok: true,
            status: 200,
            headers: { get: () => 'application/json' },
            text: async () => JSON.stringify({ ready: true, balance: 42 }),
          };
        }
        return { ok: false, status: 404, headers: { get: () => '' }, text: async () => '' };
      },
      execFn: async (cmd) => ({ ok: true, output: `ran:${cmd}`, message: `ran:${cmd}` }),
    });

    const r1 = await hub.trigger('act-main');
    assert.equal(r1.ok, true);
    assert.equal(r1.uiCommand.route, 'main-panel');
    assert.equal(r1.uiCommand.panelId, 'friends');
    assert.equal(r1.uiCommand.toggle, true);

    const r2 = await hub.trigger('act-pop-json');
    assert.equal(r2.ok, true);
    assert.equal(r2.uiCommand.type, 'toggle_panel_popover');
    assert.equal(r2.uiCommand.panelMode, 'json');

    const jsonData = await hub.fetchPanelData('act-pop-json');
    assert.equal(jsonData.ok, true);
    assert.equal(jsonData.kind, 'json');
    assert.equal(jsonData.data.balance, 42);

    const cmdData = await hub.fetchPanelData('act-pop-cmd');
    assert.equal(cmdData.ok, true);
    assert.equal(cmdData.kind, 'text');
    assert.equal(cmdData.text, 'ran:echo hello-popover');

    // Runtime action with panel popover spec
    const disposeRt = hub.registerRuntimeAction('ext-panel', {
      name: '扩展浮窗',
      icon: 'spark',
      panel: { url: 'http://127.0.0.1:8080/', width: 420, height: 460 },
    });
    assert.equal(hub.getRuntimeActions()[0].kind, 'panel');
    const rtTrigger = await hub.trigger('ext-panel');
    assert.equal(rtTrigger.ok, true);
    assert.equal(rtTrigger.uiCommand.type, 'toggle_panel_popover');
    assert.equal(rtTrigger.uiCommand.url, 'http://127.0.0.1:8080/');
    disposeRt();
    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('pluginCatalog generically inspects installed plugins for switches, right tabs, main panels, settings sections, plugin tabs, and status popovers', () => {
  const dir = createTempDir();
  try {
    const profileDir = join(dir, 'profile');
    const nm = join(profileDir, 'node_modules');
    mkdirSync(nm, { recursive: true });
    writeFileSync(join(profileDir, 'package.json'), JSON.stringify({
      name: 'test-profile',
      dsh: {
        profile: {
          bundles: [
            'dsh-demo-toggle',
            'dsh-demo-right',
            'dsh-demo-main',
            'dsh-demo-settings',
            'dsh-demo-tab',
            'dsh-demo-status',
          ],
        },
      },
    }));

    // 1. Boolean HTTP toggle plugin
    mkdirSync(join(nm, 'dsh-demo-toggle'), { recursive: true });
    writeFileSync(join(nm, 'dsh-demo-toggle', 'package.json'), JSON.stringify({ name: 'dsh-demo-toggle', main: 'index.js' }));
    writeFileSync(join(nm, 'dsh-demo-toggle', 'index.js'), `
      webServer.register({ kind: 'exact', path: '/demo-toggle', handler: (req, res) => {
        if (req.method === 'POST') return { enabled: true };
        return { enabled };
      }});
    `);

    // 2. Right-sidebar tab + header toggle button plugin
    mkdirSync(join(nm, 'dsh-demo-right', 'lib'), { recursive: true });
    writeFileSync(join(nm, 'dsh-demo-right', 'package.json'), JSON.stringify({ name: 'dsh-demo-right', exports: { './client': './lib/client.js' } }));
    writeFileSync(join(nm, 'dsh-demo-right', 'lib', 'client.js'), `
      const TAB_KIND = 'demo-right';
      h('button', { className: 'demo-hdr-btn', 'data-open': 'false' });
      ctx.sidebarRightTabs.register({ id: 'demo-right-id', kind: TAB_KIND, title: () => 'Demo Right' });
      ctx.slots.register({ name: 'conversation.session.header.actions', id: 'demo' }, Btn);
    `);

    // 3. Main panel plugin
    mkdirSync(join(nm, 'dsh-demo-main'), { recursive: true });
    writeFileSync(join(nm, 'dsh-demo-main', 'package.json'), JSON.stringify({ name: 'dsh-demo-main', exports: { './client': './client.js' } }));
    writeFileSync(join(nm, 'dsh-demo-main', 'client.js'), `
      ctx.slots.register({ name: 'main', key: 'demo-board' }, Board);
      ctx.slots.register({ name: 'sidebar.panellist', id: 'demo-board', label: '看板' }, Icon);
    `);

    // 4. Settings section plugin
    mkdirSync(join(nm, 'dsh-demo-settings'), { recursive: true });
    writeFileSync(join(nm, 'dsh-demo-settings', 'package.json'), JSON.stringify({ name: 'dsh-demo-settings', exports: { './client': './client.js' } }));
    writeFileSync(join(nm, 'dsh-demo-settings', 'client.js'), `
      ctx.slots.register({ name: 'settings.section', id: 'demo-sec', label: '演示设置' }, Sec);
    `);

    // 5. Plugin manager tab plugin
    mkdirSync(join(nm, 'dsh-demo-tab'), { recursive: true });
    writeFileSync(join(nm, 'dsh-demo-tab', 'package.json'), JSON.stringify({ name: 'dsh-demo-tab', exports: { './client': './client.js' } }));
    writeFileSync(join(nm, 'dsh-demo-tab', 'client.js'), `
      ctx.slots.register({ name: 'plugins.tab', id: 'demo-market', label: '演示市场' }, Tab);
    `);

    // 6. Read-only JSON status plugin
    mkdirSync(join(nm, 'dsh-demo-status'), { recursive: true });
    writeFileSync(join(nm, 'dsh-demo-status', 'package.json'), JSON.stringify({ name: 'dsh-demo-status', main: 'index.js' }));
    writeFileSync(join(nm, 'dsh-demo-status', 'index.js'), `
      webServer.register({ kind: 'exact', path: '/demo-status', handler: (req, res) => ({ ok: true }) });
    `);

    const cat = discoverProfileCatalog({ profileDir });
    const byPkg = (p) => cat.suggestedActions.find((a) => a.packageName === p);

    const aToggle = byPkg('dsh-demo-toggle');
    assert.equal(aToggle?.behavior, 'toggle');
    assert.equal(aToggle?.target?.type, 'http-toggle');
    assert.equal(aToggle?.target?.url, '/demo-toggle');

    const aRight = byPkg('dsh-demo-right');
    assert.equal(aRight?.behavior, 'panel');
    assert.equal(aRight?.target?.route, 'right-tab');
    assert.equal(aRight?.target?.tabId, 'demo-right');
    assert.equal(aRight?.target?.selector, '.demo-hdr-btn');

    const aMain = byPkg('dsh-demo-main');
    assert.equal(aMain?.behavior, 'panel');
    assert.equal(aMain?.target?.route, 'main-panel');
    assert.equal(aMain?.target?.panelId, 'demo-board');

    const aSec = byPkg('dsh-demo-settings');
    assert.equal(aSec?.behavior, 'panel');
    assert.equal(aSec?.target?.route, 'settings');
    assert.equal(aSec?.target?.sectionId, 'demo-sec');
    assert.equal(aSec?.target?.sectionLabel, '演示设置');

    const aTab = byPkg('dsh-demo-tab');
    assert.equal(aTab?.behavior, 'panel');
    assert.equal(aTab?.target?.route, 'plugin-tab');
    assert.equal(aTab?.target?.tabId, 'demo-market');

    const aStatus = byPkg('dsh-demo-status');
    assert.equal(aStatus?.behavior, 'popover');
    assert.equal(aStatus?.target?.type, 'panel-popover');
    assert.equal(aStatus?.target?.panelMode, 'json');
    assert.equal(aStatus?.target?.url, '/demo-status');
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('factsHub suppresses and auto-clears local web (Pi Web) completion badges when user views that exact session', () => {
  const dir = createTempDir();
  try {
    const store = createConfigStore({ configPath: join(dir, 'config.json') });
    store.update({
      apps: [{ id: 'pi-web', name: 'Pi Web', url: 'http://127.0.0.1:30141/', kind: 'web' }],
    });
    const hub = createFactsHub({ configStore: store, enableTimers: false, fetchFn: null });
    const app = store.load().apps[0];

    // 1. User is actively viewing session s1 inside Pi Web -> s1 finishes -> NO bar badge or notification
    hub.updateClientViewport({
      clientId: 'c1',
      visible: true,
      activeAppId: 'pi-web',
      activeUrl: 'http://127.0.0.1:30141/?session=s1',
    });
    hub.adoptLocalSessionsResponse(app, {
      sessions: [{ id: 's1', name: '当前会话' }, { id: 's2', name: '后台会话' }],
      runningSessionIds: ['s1', 's2'],
    });
    hub.adoptLocalSessionsResponse(app, {
      sessions: [{ id: 's1', name: '当前会话' }, { id: 's2', name: '后台会话' }],
      runningSessionIds: [],
    });

    const snap1 = hub.getSnapshot();
    // s1 was viewed directly -> NOT in attention, NOT in notifications
    assert.equal(snap1.attention.some((a) => a.sessionId === 's1'), false);
    assert.equal(snap1.notifications.some((n) => n.sessionId === 's1'), false);
    // s2 finished in the background (user was on s1) -> DOES show in attention & unread notifications
    assert.equal(snap1.attention.some((a) => a.sessionId === 's2'), true);
    assert.equal(snap1.notifications.some((n) => n.sessionId === 's2' && !n.read), true);

    // 2. User clicks s2 directly inside Pi Web's sidebar -> URL updates to ?session=s2 -> badge & notification auto-clear!
    hub.updateClientViewport({
      clientId: 'c1',
      visible: true,
      activeAppId: 'pi-web',
      activeUrl: 'http://127.0.0.1:30141/?session=s2',
    });
    const snap2 = hub.getSnapshot();
    assert.equal(snap2.attention.some((a) => a.sessionId === 's2'), false);
    assert.equal(snap2.summary.unreadNotifications, 0);

    // 3. Long-running (>10 min) session watched continuously stays suppressed until viewport actually leaves
    let fakeNow = Date.now();
    const longHub = createFactsHub({ configStore: store, enableTimers: false, fetchFn: null, now: () => fakeNow });
    longHub.updateClientViewport({
      clientId: 'c1',
      visible: true,
      activeAppId: 'pi-web',
      activeUrl: 'http://127.0.0.1:30141/?session=long-1',
    });
    longHub.adoptLocalSessionsResponse(app, {
      sessions: [{ id: 'long-1', name: '长任务' }],
      runningSessionIds: ['long-1'],
    });
    fakeNow += 12 * 60_000; // 12 minutes later, user is still watching long-1
    longHub.adoptLocalSessionsResponse(app, {
      sessions: [{ id: 'long-1', name: '长任务' }],
      runningSessionIds: [],
    });
    assert.equal(longHub.getSnapshot().attention.some((a) => a.sessionId === 'long-1'), false);
    assert.equal(longHub.getSnapshot().summary.unreadNotifications, 0);
    longHub.dispose();

    hub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('actionHub http-toggle honors custom onLabel/offLabel in feedback message', async () => {
  const dir = createTempDir();
  try {
    const store = createConfigStore({ configPath: join(dir, 'config.json') });
    store.update({
      actions: [{
        id: 'act-mode',
        name: '模式开关',
        target: { type: 'http-toggle', url: '/mode', field: 'enabled', onLabel: '强力模式', offLabel: '标准模式' },
      }],
    });
    let enabled = false;
    const actionHub = createActionHub({
      configStore: store,
      enableTimers: false,
      getBaseOrigin: () => 'http://127.0.0.1:3000',
      fetchFn: async (_url, opts) => {
        if (opts?.method === 'POST') {
          enabled = JSON.parse(opts.body).enabled;
        }
        return { ok: true, status: 200, json: async () => ({ enabled }) };
      },
    });
    const rOn = await actionHub.trigger('act-mode');
    assert.equal(rOn.ok, true);
    assert.equal(rOn.message, '模式开关：强力模式');
    const rOff = await actionHub.trigger('act-mode');
    assert.equal(rOff.ok, true);
    assert.equal(rOff.message, '模式开关：标准模式');
    actionHub.dispose();
  } finally {
    rmSync(dir, { recursive: true, force: true });
  }
});

test('client.js preserves webview geometry/state, prevents OOPIF hit-test overlap, recalls macOS drag regions, and smooths clicks/scroll', () => {
  const clientSrc = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8');
  assert.equal(/left:\s*-99999px/.test(clientSrc), false, 'stage must not jump to -99999px when hidden');
  assert.equal(/contain:\s*layout style/.test(clientSrc), false, 'stage root must not use contain: layout style around <webview>');
  assert.equal(/html\[data-dockbar-stage-active="1"\]\s+#root\s+\*/.test(clientSrc), false, 'must not use O(N) #root * selector for drag neutralization');
  assert.equal(/ref:\s*\(el\)\s*=>\s*syncInert/.test(clientSrc), false, 'must not use inline ref callbacks that thrash inert on every render');
  assert.match(clientSrc, /\.dockbar-stage-body\s*\{[\s\S]*?position:\s*absolute;[\s\S]*?top:\s*40px;[\s\S]*?overflow:\s*clip;/);
  assert.match(clientSrc, /\.dockbar-stage-pane\.is-bg,\s*\.dockbar-stage-root\.is-hidden \.dockbar-stage-pane\s*\{[\s\S]*?transform:\s*translate3d\(100%, 0, 0\);/);
  assert.match(clientSrc, /\.dockbar-stage-root:not\(\.is-hidden\) \.dockbar-stage-pane\.is-fg\s*\{[\s\S]*?transform:\s*none;/);
  assert.match(clientSrc, /pulseWindowDragRecall/);
  assert.match(clientSrc, /data-window-drag-recall/);
  assert.match(clientSrc, /'data-dockbar':\s*'stage'/);
  assert.match(clientSrc, /ev\.isMainFrame === false/);
  assert.match(clientSrc, /dockbar:session-ui/);
  assert.match(clientSrc, /inFlightVisits/);
  assert.match(clientSrc, /navigator\.sendBeacon/);
  assert.match(clientSrc, /passive:\s*false/);
  assert.match(clientSrc, /draggable:\s*false/);
  assert.match(clientSrc, /'data-shortcut-modal':\s*'1'/);
  assert.equal(/\.dockbar-panel-popover\s*\{[\s\S]*?z-index:\s*9998/.test(clientSrc), false, 'panel popover z-index must stay on unified overlay scale');
});
