/** Registers the dockbar Host service, routes, and tools. */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { createConfigStore } from './configStore.js';
import { createFactsHub } from './factsHub.js';
import { createLocalServiceManager } from './localService.js';
import { createTerminalHub } from './terminalHub.js';
import { createWidgetHub } from './widgetHub.js';
import { createActionHub } from './actionHub.js';
import { discoverProfileCatalog } from './pluginCatalog.js';
import { createVisitStore } from './visitStore.js';
import { registerAgentTools } from './agentTool.js';

export const name = 'dsh-dockbar';
export const inject = ['webServer', 'subprocess'];

const API_PREFIX = '/__dockbar__/api';
const ASSETS_PREFIX = '/__dockbar__/assets';
const VENDOR_DIR = path.join(path.dirname(fileURLToPath(import.meta.url)), 'vendor');

function readJsonBody(req, maxBytes = 256 * 1024) {
  return new Promise((resolve, reject) => {
    let size = 0;
    const chunks = [];
    req.on('data', (chunk) => {
      size += chunk.length;
      if (size > maxBytes) {
        reject(new Error('Request body too large'));
        req.destroy();
        return;
      }
      chunks.push(chunk);
    });
    req.on('end', () => {
      if (!chunks.length) {
        resolve({});
        return;
      }
      try {
        resolve(JSON.parse(Buffer.concat(chunks).toString('utf8')));
      } catch {
        reject(new Error('Invalid JSON payload'));
      }
    });
    req.on('error', reject);
  });
}

function sendJson(res, statusCode, payload) {
  const body = JSON.stringify(payload);
  res.statusCode = statusCode;
  res.setHeader('content-type', 'application/json; charset=utf-8');
  res.setHeader('cache-control', 'no-store');
  res.end(body);
}

function queryParam(req, key) {
  try {
    const u = new URL(req.url || '/', 'http://127.0.0.1');
    return u.searchParams.get(key) || '';
  } catch {
    return '';
  }
}

export function apply(ctx, options = {}) {
  let detectedBaseOrigin = options.baseOrigin || '';
  const getBaseOrigin = () => detectedBaseOrigin;

  const configStore = options.configStore || createConfigStore(options.configStoreOptions);
  const visitStore = options.visitStore || createVisitStore(options.visitStoreOptions);
  const hub = options.hub || createFactsHub({
    configStore,
    ...(options.factsHubOptions || {}),
  });
  const localService = options.localService || createLocalServiceManager(options.localServiceOptions);
  const subprocess = options.subprocess || (typeof ctx.get === 'function' ? ctx.get('subprocess') : ctx.subprocess) || null;

  const sseClients = new Set();
  const emitUiCommand = (command) => {
    if (!command || typeof command !== 'object') return;
    const payload = { id: `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 5)}`, ts: Date.now(), ...command };
    for (const client of [...sseClients]) {
      const ok = client.writeEvent('ui-command', payload);
      if (!ok) sseClients.delete(client);
    }
  };

  const terminalHub = options.terminalHub || createTerminalHub({
    subprocess,
    configStore,
    onEvent: (ev) => hub.updateTerminals(ev),
    onConfigChanged: () => hub.emitConfigChanged(),
    ...(options.terminalHubOptions || {}),
  });

  const widgetHub = options.widgetHub || createWidgetHub({
    configStore,
    getBaseOrigin,
    onChange: (list) => hub.updateWidgets(list),
    ...(options.widgetHubOptions || {}),
  });

  const actionHub = options.actionHub || createActionHub({
    configStore,
    getBaseOrigin,
    emitUiCommand,
    onChange: (states) => hub.updateActionStates(states),
    onRuntimeActionsChange: (list) => hub.updateRuntimeActions(list),
    ...(options.actionHubOptions || {}),
  });

  const refreshCatalog = () => {
    const cat = discoverProfileCatalog(options.catalogOptions || {});
    hub.updateCatalog(cat);
    return cat;
  };

  hub.start();
  terminalHub.start();
  widgetHub.start();
  actionHub.start();
  hub.updateWidgets(widgetHub.getSnapshots());
  hub.updateActionStates(actionHub.getStates());
  hub.updateRuntimeActions(actionHub.getRuntimeActions());
  visitStore.pruneWithApps(configStore.load().apps || []);
  hub.updateVisitState(visitStore.getAll(), { silent: true });
  refreshCatalog();

  const agentToolStatus = registerAgentTools(ctx, {
    configStore,
    visitStore,
    hub,
    terminalHub,
    widgetHub,
    actionHub,
    localService,
    emitUiCommand,
    refreshCatalog,
  });

  // Expose lightweight programmatic API on ctx (if writable) for sibling host plugins
  const dockbarApi = {
    setWidget: (id, spec) => widgetHub.setRuntimeWidget(id, spec),
    registerAction: (id, spec) => actionHub.registerRuntimeAction(id, spec),
    notify: (n) => hub.pushNotification(n),
    emitUiCommand,
    sendUiCommand: emitUiCommand,
    getCatalog: refreshCatalog,
    getSnapshot: () => hub.getSnapshot(),
  };
  try {
    if (ctx && typeof ctx === 'object' && !ctx.dockbar) {
      Object.defineProperty(ctx, 'dockbar', { value: dockbarApi, configurable: true });
    }
  } catch {
    // ignore if ctx is sealed
  }

  // Cordis agent lifecycle listeners
  const disposers = [];
  if (typeof ctx.on === 'function') {
    const safeOn = (eventName, handler) => {
      try {
        const off = ctx.on(eventName, handler);
        if (typeof off === 'function') disposers.push(off);
      } catch {
        // Event unavailable in minimal test harness
      }
    };
    safeOn('agent/created', (payload) => hub.onAgentCreated(payload));
    safeOn('agent/status', (payload, legacyStatus) => hub.onAgentStatus(payload, legacyStatus));
    safeOn('agent/disposed', (payload) => hub.onAgentDisposed(payload));
  }

  const webServer = typeof ctx.get === 'function' ? ctx.get('webServer') : ctx.webServer;

  function captureOrigin(req) {
    if (detectedBaseOrigin) return;
    const host = req?.headers?.host;
    if (host && typeof host === 'string') {
      detectedBaseOrigin = `http://${host}`;
      // Trigger an immediate refresh once we learn our dynamic local server port
      void widgetHub.pollDue(false);
      void actionHub.pollToggles();
    }
  }

  function registerExact(routePath, handler) {
    if (!webServer || typeof webServer.register !== 'function') return;
    try {
      const dispose = webServer.register({
        kind: 'exact',
        path: routePath,
        handler: async (req, res) => {
          captureOrigin(req);
          try {
            await handler(req, res);
          } catch (err) {
            if (!res.headersSent) {
              sendJson(res, 500, { ok: false, error: err?.message || 'Internal error' });
            }
          }
        },
      });
      if (typeof dispose === 'function') disposers.push(dispose);
    } catch {
      // Never crash host fiber if route registration fails
    }
  }

  // Vendored MIT xterm assets
  const staticAssets = [
    ['xterm.js', 'application/javascript; charset=utf-8'],
    ['addon-fit.js', 'application/javascript; charset=utf-8'],
    ['xterm.css', 'text/css; charset=utf-8'],
  ];
  const assetCache = new Map();
  for (const [fileName, contentType] of staticAssets) {
    registerExact(`${ASSETS_PREFIX}/${fileName}`, async (req, res) => {
      if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
      let buf = assetCache.get(fileName);
      if (!buf) {
        const full = path.join(VENDOR_DIR, fileName);
        if (!fs.existsSync(full)) {
          res.statusCode = 404;
          res.end('Not Found');
          return;
        }
        buf = fs.readFileSync(full);
        assetCache.set(fileName, buf);
      }
      res.statusCode = 200;
      res.setHeader('content-type', contentType);
      res.setHeader('cache-control', 'public, max-age=3600');
      res.end(buf);
    });
  }

  registerExact(`${API_PREFIX}/state`, async (req, res) => {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    return sendJson(res, 200, { ok: true, agentTool: agentToolStatus, ...hub.getSnapshot() });
  });

  registerExact(`${API_PREFIX}/catalog`, async (req, res) => {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const catalog = refreshCatalog();
    return sendJson(res, 200, { ok: true, catalog });
  });

  registerExact(`${API_PREFIX}/config`, async (req, res) => {
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, config: configStore.load() });
    }
    if (req.method === 'POST' || req.method === 'PUT') {
      const prevApps = new Map((configStore.load().apps || []).map((a) => [a.id, a]));
      const body = await readJsonBody(req);
      const next = configStore.update(body);
      for (const a of next.apps || []) {
        const old = prevApps.get(a.id);
        if (old && old.url && a.url && old.url !== a.url) {
          visitStore.reset(a.id);
        }
      }
      visitStore.pruneWithApps(next.apps || []);
      hub.updateVisitState(visitStore.getAll(), { silent: true });
      terminalHub.syncWithConfig();
      widgetHub.syncWithConfig();
      actionHub.syncWithConfig();
      hub.emitConfigChanged();
      return sendJson(res, 200, { ok: true, config: next });
    }
    return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
  });

  registerExact(`${API_PREFIX}/visit`, async (req, res) => {
    if (req.method === 'GET') {
      return sendJson(res, 200, { ok: true, visitState: visitStore.getAll() });
    }
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const appId = String(body.appId || '').trim();
    if (!appId) return sendJson(res, 400, { ok: false, error: 'Missing appId' });
    if (body.reset) {
      visitStore.reset(appId);
    } else if (body.url) {
      visitStore.record(appId, { url: body.url, title: body.title });
      if (body.active === true) {
        hub.updateClientViewport({
          clientId: body.clientId,
          visible: body.visible !== false,
          activeAppId: appId,
          activeUrl: body.url,
        });
      }
    }
    const all = visitStore.getAll();
    hub.updateVisitState(all, { silent: true });
    return sendJson(res, 200, { ok: true, visitState: all });
  });

  registerExact(`${API_PREFIX}/sync`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    if (body.viewport && typeof body.viewport === 'object') {
      hub.updateClientViewport({
        clientId: body.clientId || body.viewport.clientId,
        ...body.viewport,
      });
    }
    if (Array.isArray(body.items)) {
      for (const item of body.items) {
        hub.applyClientSync({
          sessionId: item.sessionId,
          clientId: body.clientId || item.clientId,
          fields: item.fields,
        });
      }
    } else {
      hub.applyClientSync(body);
    }
    return sendJson(res, 200, { ok: true });
  });

  registerExact(`${API_PREFIX}/ack`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    if (body.clear) {
      hub.clearNotifications();
    } else {
      if (body.all) {
        terminalHub.ackTerminal('');
        hub.ack(body);
      } else {
        const res = hub.ack(body);
        if (body.source === 'terminal' && (body.sessionId || body.appId)) {
          terminalHub.ackTerminal(String(body.sessionId || body.appId));
        }
        for (const tid of res?.ackedTerminalIds || []) {
          terminalHub.ackTerminal(String(tid));
        }
      }
    }
    return sendJson(res, 200, { ok: true, ...hub.getSnapshot() });
  });

  registerExact(`${API_PREFIX}/restart`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const appId = String(body.appId || '').trim();
    const cfg = configStore.load();
    const app = (cfg.apps || []).find((a) => a.id === appId);
    if (!app) return sendJson(res, 404, { ok: false, message: '未找到对应的应用配置' });
    if (app.kind === 'terminal') {
      const r = await terminalHub.restart(appId);
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    const result = await localService.restartApp(app);
    return sendJson(res, result.ok ? 200 : 400, result);
  });

  registerExact(`${API_PREFIX}/widget/refresh`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const id = String(body.id || '').trim();
    if (!id) {
      const widgets = await widgetHub.pollDue(true);
      return sendJson(res, 200, { ok: true, widgets });
    }
    const r = await widgetHub.refreshOne(id);
    return sendJson(res, r.ok ? 200 : 404, r);
  });

  registerExact(`${API_PREFIX}/action/trigger`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const actionId = String(body.actionId || body.id || '').trim();
    if (!actionId) return sendJson(res, 400, { ok: false, message: '缺少 actionId' });
    // Caller UI handles returned `uiCommand` directly so we don't double-execute
    const r = await actionHub.trigger(actionId, { broadcastUi: false });
    return sendJson(res, r.ok ? 200 : 400, r);
  });

  registerExact(`${API_PREFIX}/action/panel-data`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const actionId = String(body.actionId || body.id || '').trim();
    if (!actionId) return sendJson(res, 400, { ok: false, message: '缺少 actionId' });
    const r = await actionHub.fetchPanelData(actionId);
    return sendJson(res, r.ok ? 200 : 400, r);
  });

  // Embedded PTY Terminal routes
  registerExact(`${API_PREFIX}/terminal/stream`, async (req, res) => {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const appId = queryParam(req, 'appId');
    terminalHub.attachStream(appId, req, res);
  });

  registerExact(`${API_PREFIX}/terminal/input`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const r = await terminalHub.writeInput(String(body.appId || ''), body.data);
    return sendJson(res, r.ok ? 200 : 400, r);
  });

  registerExact(`${API_PREFIX}/terminal/resize`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const r = await terminalHub.resize(String(body.appId || ''), body.cols, body.rows);
    return sendJson(res, r.ok ? 200 : 400, r);
  });

  registerExact(`${API_PREFIX}/terminal/action`, async (req, res) => {
    if (req.method !== 'POST') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    const body = await readJsonBody(req);
    const appId = String(body.appId || '').trim();
    const action = String(body.action || '').trim();
    if (action === 'start') {
      const r = await terminalHub.ensureStarted(appId, { cols: body.cols, rows: body.rows });
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    if (action === 'restart') {
      const r = await terminalHub.restart(appId, { cols: body.cols, rows: body.rows });
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    if (action === 'interrupt') {
      const r = await terminalHub.interrupt(appId);
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    if (action === 'clear') {
      const r = terminalHub.clearScrollback(appId);
      return sendJson(res, r.ok ? 200 : 400, r);
    }
    return sendJson(res, 400, { ok: false, message: `未知终端操作: ${action}` });
  });

  registerExact(`${API_PREFIX}/events`, async (req, res) => {
    if (req.method !== 'GET') return sendJson(res, 405, { ok: false, error: 'Method Not Allowed' });
    res.statusCode = 200;
    res.setHeader('content-type', 'text/event-stream; charset=utf-8');
    res.setHeader('cache-control', 'no-cache, no-transform');
    res.setHeader('connection', 'keep-alive');
    res.setHeader('x-accel-buffering', 'no');
    res.flushHeaders?.();

    const writeEvent = (eventName, data) => {
      if (res.writableEnded || res.destroyed) return false;
      try {
        res.write(`event: ${eventName}\ndata: ${JSON.stringify(data)}\n\n`);
        return true;
      } catch {
        return false;
      }
    };

    const heartbeat = setInterval(() => {
      if (!res.writableEnded && !res.destroyed) {
        try { res.write(': ping\n\n'); } catch { /* ignore */ }
      }
    }, 25000);
    heartbeat.unref?.();

    const close = () => {
      clearInterval(heartbeat);
      sseClients.delete(client);
      if (!res.writableEnded && !res.destroyed) {
        try { res.end(); } catch { /* ignore */ }
      }
    };
    const client = { res, writeEvent, close };
    sseClients.add(client);
    writeEvent('state', hub.getSnapshot());

    req.on('close', close);
  });

  const unsubHub = hub.subscribe((kind, payload) => {
    for (const client of [...sseClients]) {
      const ok = client.writeEvent(kind, payload);
      if (!ok) client.close();
    }
  });
  disposers.push(unsubHub);

  const cleanup = () => {
    for (const d of disposers) {
      try { d(); } catch { /* ignore */ }
    }
    for (const client of [...sseClients]) {
      client.close();
    }
    sseClients.clear();
    actionHub.dispose();
    widgetHub.dispose();
    terminalHub.dispose();
    hub.dispose();
  };

  if (typeof ctx.effect === 'function') {
    ctx.effect(() => cleanup);
  }

  return { hub, terminalHub, widgetHub, actionHub, configStore, emitUiCommand, cleanup };
}
