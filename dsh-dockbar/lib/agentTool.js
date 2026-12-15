/** Registers dockbar configuration and terminal tools for the agent. */

const SYSTEM_PROMPT_GUIDANCE = [
  '## DSH Dockbar 全局控制与多终端编排（`dockbar` / `dockbar_terminal`）',
  '当前工作台底部已加载 `dsh-dockbar`，支持通过对话直接管理底栏的五类内容并控制界面：',
  '1. **本地 / 线上 Web 应用**、**终端**、**数据显示（实时指标）**、**DSH 插件按钮** — 使用 `dockbar` 工具：',
  '   - `action="inspect"` 查看底栏全部应用、终端、实时指标读数、插件按钮与待处理状态。',
  '   - `action="add_app" | "update_app" | "remove_app"` 管理本地 Web 应用、线上 Web 应用或终端。',
  '   - `action="add_widget" | "set_widget_value" | "remove_widget"` 添加 HTTP/命令/手动指标，或直接把任务进度/状态数字推送到底栏右侧实时展示。',
  '   - `action="add_action" | "remove_action" | "trigger_action"` 添加或一键触发 DSH 插件快捷按钮（支持打开/收起插件页/主面板/右侧栏/设置分区、弹出式浮窗面板 `panel-popover`（网页/JSON 状态卡/命令输出）、插件状态开关 `http-toggle`、HTTP 路由调用、预设对话指令、切换应用、执行命令）。',
  '   - `action="reorder"` 调整底栏左侧统一列表（应用、终端与插件按钮可自由混排，`target="left"`，同时对应 `⌘2`~`⌘9` 快捷键顺序）或右侧数据显示指标（`target="widget"`）的顺序（支持 `order`、`position="first"|"last"`、1-based `index`、`beforeId`/`afterId` 或 `direction="left"|"right"`）。',
  '   - `action="ui"` 直接实时控制桌面界面：切换前台应用(`switch_app`)、刷新(`reload_app`)、释放远程网页内存(`sleep_app`)、重启本地服务(`restart_service`)、打开网址(`open_url`)、发轻提示(`toast`)或系统通知(`notify`)。',
  '2. **多终端与多 Agent CLI 并行编排** — 使用 `dockbar_terminal` 工具：',
  '   - 支持一次创建多个可见终端（如 `claude`、`codex`、`pi` 或构建进程）、并行下发不同指令（`targets`）、按 `any` 或 `all` 等待完成并带回干净输出；用户随时可在底部 Dockbar 点进去围观或接管。',
].join('\n');

function toJsonSafe(value) {
  return JSON.parse(JSON.stringify(value ?? {}));
}

function formatResult(value) {
  if (!value || typeof value !== 'object') return String(value ?? '');
  try {
    return JSON.stringify(value, null, 2);
  } catch {
    return String(value);
  }
}

export function registerAgentTools(ctx, deps = {}) {
  const { configStore, visitStore, terminalHub, widgetHub, actionHub, localService, emitUiCommand, refreshCatalog } = deps;
  const hub = deps.hub || deps.factsHub;
  const status = {
    dockbarToolRegistered: false,
    terminalToolRegistered: false,
    toolRegistered: false,
    promptRegistered: false,
    lastError: '',
  };
  if (!ctx || typeof ctx.inject !== 'function' || (!terminalHub && !(configStore && hub))) return status;

  const syncAll = () => {
    terminalHub?.syncWithConfig?.();
    widgetHub?.syncWithConfig?.();
    actionHub?.syncWithConfig?.();
    hub?.emitConfigChanged?.();
  };

  try {
    ctx.inject(['systemPrompt'], (scope) => {
      if (!scope.systemPrompt || typeof scope.systemPrompt.section !== 'function') return;
      const registerPrompt = () => {
        const dispose = scope.systemPrompt.section({
          name: 'dockbar:control',
          order: 74,
          text: () => SYSTEM_PROMPT_GUIDANCE,
        });
        status.promptRegistered = true;
        return () => {
          status.promptRegistered = false;
          if (typeof dispose === 'function') dispose();
        };
      };
      if (typeof scope.effect === 'function') scope.effect(registerPrompt);
      else registerPrompt();
    });
  } catch (err) {
    status.lastError = String(err?.message || err);
    console.warn('[dsh-dockbar] optional systemPrompt skipped:', err?.message || err);
  }

  try {
    ctx.inject(['tools'], (scope) => {
      if (!scope.tools || typeof scope.tools.register !== 'function') return;

      const registerAll = () => {
        const cleanups = [];

        // Tool 1: `dockbar` — Global Dockbar config, widgets, plugin actions & live UI control
        if (configStore && hub) {
          cleanups.push(scope.tools.register({
            name: 'dockbar',
            description:
              '通过对话控制 DSH 底部 Dockbar：查看全量状态(inspect)、增删改本地/线上 Web 应用与终端(add_app/update_app/remove_app)、管理或实时推送数据显示指标(add_widget/set_widget_value/remove_widget)、管理或触发 DSH 插件按钮(add_action/remove_action/trigger_action)、灵活调整应用/指标/按钮排列顺序(reorder)、以及实时操控前端界面(ui: 切换应用/刷新/释放/重启本地服务/跳转页面/提示通知)。',
            parameters: {
              type: 'object',
              properties: {
                action: {
                  type: 'string',
                  enum: [
                    'inspect',
                    'add_app', 'update_app', 'remove_app',
                    'add_widget', 'set_widget_value', 'remove_widget',
                    'add_action', 'remove_action', 'trigger_action',
                    'reorder',
                    'ui',
                  ],
                  description: '要执行的 Dockbar 操作类型',
                },
                id: { type: 'string', description: '目标应用 / 指标 / 插件按钮 ID（update/remove/trigger/set_widget_value 时使用）' },
                name: { type: 'string', description: '名称（应用名 / 指标名 / 按钮名）' },
                kind: { type: 'string', enum: ['web', 'terminal'], description: 'add_app 时类型：web（本地或线上 Web 应用）或 terminal（终端）' },
                url: { type: 'string', description: 'Web 应用地址、HTTP 指标地址或插件按钮接口地址（支持相对路径如 /api/status）' },
                cwd: { type: 'string', description: '终端或命令的工作目录，默认 ~' },
                initCmd: { type: 'string', description: '终端启动后自动执行的命令' },
                restartCmd: { type: 'string', description: '本地 Web 应用的可选自定义重启命令（支持重启脚本，也支持前台启动命令如 "node server.js"，会自动停旧进程并脱离会话启动；内置兼容服务可留空自动重启）' },
                source: { type: 'string', enum: ['http', 'command', 'manual'], description: 'add_widget 时数据来源：http | command | manual' },
                command: { type: 'string', description: 'command 类型指标或按钮执行的本机命令' },
                template: { type: 'string', description: 'HTTP/命令指标的格式化模板，如 "¥{{balance}}" 或 "内存 {{memPct}}%"' },
                warnWhen: { type: 'string', description: '可选告警阈值条件，如 "memPct >= 85"' },
                intervalMs: { type: 'number', description: '轮询刷新间隔毫秒数（默认 10000，最小 3000）' },
                value: { type: 'string', description: 'manual 指标的显示文本（如 "3/5 已完成"）' },
                detail: { type: 'string', description: '指标悬停详情说明' },
                tone: { type: 'string', enum: ['neutral', 'ok', 'info', 'warn', 'error'], description: '指标语义色调' },
                actionType: {
                  type: 'string',
                  enum: ['dsh-nav', 'http-toggle', 'panel-popover', 'http-action', 'prompt', 'open-app', 'command'],
                  description: 'add_action 时插件按钮类型：dsh-nav（工作台面板/界面开关，点开再点收起）| http-toggle（布尔状态开关）| panel-popover（底栏弹出/收起浮窗面板）| http-action | prompt | open-app | command',
                },
                icon: {
                  type: 'string',
                  enum: ['spark', 'store', 'shield', 'printer', 'command', 'bolt', 'sliders', 'globe', 'terminal', 'play', 'plus', 'refresh', 'bell'],
                  description: '插件按钮图标名',
                },
                route: { type: 'string', description: 'dsh-nav 按钮或 ui(dsh_nav) 跳转目标：main-panel | right-tab | settings | plugins | plugin-tab | plugin-bundle | toggle-sidebar | slot-toggle | new-session' },
                panelId: { type: 'string', description: 'dsh-nav(route="main-panel") 时的主视图面板 ID（如 friends / dsh-wiki）' },
                sectionId: { type: 'string', description: 'dsh-nav(route="settings") 时直达的设置分区 ID（如 archive-manager / agent-kernel）' },
                sectionLabel: { type: 'string', description: 'dsh-nav(route="settings") 时直达的设置分区显示名（可选）' },
                selector: { type: 'string', description: 'dsh-nav(route="slot-toggle") 或 right-tab 兜底的槽位按钮 CSS 选择器' },
                fallbackPanelId: { type: 'string', description: 'dsh-nav(route="right-tab") 在无会话时兜底打开的主视图面板 ID' },
                tabId: { type: 'string', description: 'dsh-nav(route="right-tab" 或 "plugin-tab") 时的页签 ID' },
                tabLabel: { type: 'string', description: 'dsh-nav(route="plugin-tab") 时的页签显示名（用于匹配）' },
                bundleName: { type: 'string', description: 'dsh-nav(route="plugin-bundle") 时的目标插件包名（如 dsh-session-manager）' },
                panelMode: { type: 'string', enum: ['web', 'json', 'command'], description: 'panel-popover 弹出浮窗模式：web（网页浮窗）| json（HTTP 接口状态卡）| command（本机命令输出卡）' },
                width: { type: 'number', description: 'panel-popover 浮窗宽度（280~920，可选）' },
                height: { type: 'number', description: 'panel-popover 浮窗高度（180~760，可选）' },
                field: { type: 'string', description: 'http-toggle 按钮读写的布尔字段名（默认 enabled）' },
                method: { type: 'string', description: 'http-action 的 HTTP 方法（默认 POST）' },
                prompt: { type: 'string', description: 'prompt 按钮触发的对话指令内容' },
                targetAppId: { type: 'string', description: 'open-app 按钮目标 appId' },
                target: { type: 'string', enum: ['left', 'app', 'action', 'widget'], description: 'reorder 调整哪一区顺序：left（左侧统一列表，含应用/终端/插件按钮，可自由混排，默认）| widget（右侧数据显示）| app | action' },
                order: { type: 'array', items: { type: 'string' }, description: 'reorder 时的完整目标顺序（可传 ID 或名称数组）' },
                position: { type: 'string', enum: ['first', 'last'], description: 'reorder 时移到最前(first)或最后(last)' },
                index: { type: 'number', description: 'reorder 时的目标 1-based 序号（1 表示第一个）' },
                beforeId: { type: 'string', description: 'reorder 时移到指定 ID 或名称之前' },
                afterId: { type: 'string', description: 'reorder 时移到指定 ID 或名称之后' },
                direction: { type: 'string', enum: ['left', 'right'], description: 'reorder 时相对当前位置左移(left)或右移(right)' },
                steps: { type: 'number', description: 'reorder 配合 direction 时的移动步数（默认 1）' },
                uiCommand: {
                  type: 'string',
                  enum: ['switch_app', 'reload_app', 'sleep_app', 'restart_service', 'open_url', 'dsh_nav', 'toast', 'notify', 'set_notifications'],
                  description: 'action="ui" 时的实时界面控制命令',
                },
                appId: { type: 'string', description: 'ui 命令目标 appId（"workbench" 表示切回主工作台）' },
                message: { type: 'string', description: 'toast 或 notify 的提示正文' },
                title: { type: 'string', description: 'notify 系统通知标题' },
                notifications: {
                  type: 'object',
                  description: 'ui(set_notifications) 时更新通知与系统状态偏好：{ enabled?, backgroundOnly?, showLocalSessions?, showSystemMem?（底栏显示本机内存占用与剩余存储空间） }',
                  properties: {
                    enabled: { type: 'boolean' },
                    backgroundOnly: { type: 'boolean' },
                    showLocalSessions: { type: 'boolean' },
                    showSystemMem: { type: 'boolean' },
                  },
                },
              },
              required: ['action'],
            },
            output: {
              schema: { type: 'object', additionalProperties: true },
              render(_args, value) {
                return [{ type: 'text', text: formatResult(value) }];
              },
            },
            timeoutMs: 30000,
            async execute(rawArgs) {
              const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
              const action = String(args.action || 'inspect').trim();

              if (action === 'inspect') {
                if (typeof refreshCatalog === 'function') refreshCatalog();
                const snap = hub.getSnapshot();
                return toJsonSafe({
                  action,
                  ok: true,
                  apps: snap.config?.apps || [],
                  appStatus: snap.appStatus || {},
                  widgets: snap.widgets || [],
                  configuredWidgets: snap.config?.widgets || [],
                  actions: snap.config?.actions || [],
                  leftOrder: (snap.config?.leftOrder || []).map((ref, idx) => {
                    const [kind, rawId] = ref.startsWith('action:') ? ['action', ref.slice(7)] : ['app', ref.slice(4)];
                    const item = kind === 'action'
                      ? (snap.config?.actions || []).find((a) => a.id === rawId)
                      : (snap.config?.apps || []).find((a) => a.id === rawId);
                    return {
                      slot: idx + 1,
                      shortcutDigit: idx < 8 ? idx + 2 : null,
                      ref,
                      kind,
                      id: rawId,
                      name: item?.name || rawId,
                    };
                  }),
                  runtimeActions: snap.runtimeActions || [],
                  actionStates: snap.actionStates || {},
                  installedPlugins: snap.catalog?.installedPlugins || [],
                  suggestedActions: snap.catalog?.suggestedActions || [],
                  suggestedWidgets: snap.catalog?.suggestedWidgets || [],
                  attention: snap.attention || [],
                  summary: snap.summary || {},
                  notificationsConfig: snap.config?.notifications || {},
                });
              }

              if (action === 'add_app') {
                const cur = configStore.load();
                const kind = args.kind === 'terminal' ? 'terminal' : 'web';
                const newId = String(args.id || `${kind === 'terminal' ? 'term' : 'app'}-${Date.now().toString(36)}`);
                const entry = kind === 'terminal'
                  ? { id: newId, name: args.name || '', kind: 'terminal', cwd: args.cwd || '~', initCmd: args.initCmd || '' }
                  : { id: newId, name: args.name || '', kind: 'web', url: args.url || '', restartCmd: args.restartCmd || '' };
                const next = configStore.update({ apps: [...(cur.apps || []), entry] });
                syncAll();
                const created = next.apps.find((a) => a.id === newId) || next.apps[next.apps.length - 1];
                if (!created) return toJsonSafe({ action, ok: false, error: '应用参数无效，请检查 URL 或配置' });
                return toJsonSafe({ action, ok: true, app: created });
              }

              if (action === 'update_app') {
                const targetId = String(args.id || args.appId || '').trim();
                const cur = configStore.load();
                const apps = [...(cur.apps || [])];
                const idx = apps.findIndex((a) => a.id === targetId);
                if (idx < 0) return toJsonSafe({ action, ok: false, error: `未找到应用: ${targetId}` });
                const prevUrl = apps[idx].url;
                apps[idx] = {
                  ...apps[idx],
                  ...(args.name !== undefined ? { name: args.name } : {}),
                  ...(args.url !== undefined ? { url: args.url } : {}),
                  ...(args.cwd !== undefined ? { cwd: args.cwd } : {}),
                  ...(args.initCmd !== undefined ? { initCmd: args.initCmd } : {}),
                  ...(args.restartCmd !== undefined ? { restartCmd: args.restartCmd } : {}),
                };
                const next = configStore.update({ apps });
                const updated = next.apps.find((a) => a.id === targetId);
                if (visitStore && updated?.url && prevUrl && updated.url !== prevUrl) {
                  visitStore.reset(targetId);
                  hub?.updateVisitState?.(visitStore.getAll(), { silent: true });
                }
                syncAll();
                return toJsonSafe({ action, ok: true, app: updated });
              }

              if (action === 'remove_app') {
                const targetId = String(args.id || args.appId || '').trim();
                const cur = configStore.load();
                const exists = (cur.apps || []).some((a) => a.id === targetId);
                if (!exists) return toJsonSafe({ action, ok: false, error: `未找到应用: ${targetId}` });
                configStore.update({ apps: cur.apps.filter((a) => a.id !== targetId) });
                syncAll();
                emitUiCommand?.({ type: 'close_app', appId: targetId });
                return toJsonSafe({ action, ok: true, removedId: targetId });
              }

              if (action === 'add_widget') {
                const cur = configStore.load();
                const newId = String(args.id || `widget-${Date.now().toString(36)}`);
                const source = args.source || (args.url ? 'http' : (args.command ? 'command' : 'manual'));
                const entry = {
                  id: newId,
                  name: args.name || '指标',
                  source,
                  url: args.url,
                  command: args.command,
                  cwd: args.cwd,
                  template: args.template,
                  warnWhen: args.warnWhen,
                  intervalMs: args.intervalMs,
                  value: args.value,
                  detail: args.detail,
                  tone: args.tone,
                };
                const next = configStore.update({ widgets: [...(cur.widgets || []), entry] });
                syncAll();
                if (source !== 'manual') await widgetHub?.refreshOne?.(newId);
                const created = next.widgets.find((w) => w.id === newId);
                if (!created) return toJsonSafe({ action, ok: false, error: '指标参数无效，请提供有效的 url / command / value' });
                return toJsonSafe({ action, ok: true, widget: created, snapshots: widgetHub?.getSnapshots?.() || [] });
              }

              if (action === 'set_widget_value') {
                const targetId = String(args.id || `widget-${Date.now().toString(36)}`).trim();
                const cur = configStore.load();
                const widgets = [...(cur.widgets || [])];
                const idx = widgets.findIndex((w) => w.id === targetId);
                if (idx >= 0) {
                  widgets[idx] = {
                    ...widgets[idx],
                    source: 'manual',
                    name: args.name || widgets[idx].name,
                    value: String(args.value ?? widgets[idx].value ?? '--'),
                    detail: args.detail !== undefined ? String(args.detail) : (widgets[idx].detail || ''),
                    tone: args.tone || widgets[idx].tone || 'info',
                  };
                } else {
                  widgets.push({
                    id: targetId,
                    name: args.name || '状态',
                    source: 'manual',
                    value: String(args.value ?? '--'),
                    detail: String(args.detail ?? ''),
                    tone: args.tone || 'info',
                  });
                }
                const next = configStore.update({ widgets });
                syncAll();
                return toJsonSafe({ action, ok: true, widget: next.widgets.find((w) => w.id === targetId) });
              }

              if (action === 'remove_widget') {
                const targetId = String(args.id || '').trim();
                const cur = configStore.load();
                if (!(cur.widgets || []).some((w) => w.id === targetId)) {
                  return toJsonSafe({ action, ok: false, error: `未找到指标: ${targetId}` });
                }
                configStore.update({ widgets: cur.widgets.filter((w) => w.id !== targetId) });
                syncAll();
                return toJsonSafe({ action, ok: true, removedId: targetId });
              }

              if (action === 'add_action') {
                const cur = configStore.load();
                const newId = String(args.id || `act-${Date.now().toString(36)}`);
                const type = String(args.actionType || '').trim();
                const entry = {
                  id: newId,
                  name: args.name || '快捷按钮',
                  icon: args.icon || 'spark',
                  target: {
                    type,
                    route: args.route,
                    panelId: args.panelId,
                    sectionId: args.sectionId,
                    sectionLabel: args.sectionLabel,
                    selector: args.selector,
                    fallbackPanelId: args.fallbackPanelId,
                    tabId: args.tabId,
                    tabLabel: args.tabLabel,
                    bundleName: args.bundleName,
                    panelMode: args.panelMode,
                    width: args.width,
                    height: args.height,
                    url: args.url,
                    getUrl: args.url,
                    field: args.field,
                    onLabel: args.onLabel,
                    offLabel: args.offLabel,
                    method: args.method,
                    prompt: args.prompt,
                    appId: args.targetAppId || args.appId,
                    command: args.command,
                    cwd: args.cwd,
                  },
                };
                const next = configStore.update({ actions: [...(cur.actions || []), entry] });
                syncAll();
                const created = next.actions.find((a) => a.id === newId);
                if (!created) return toJsonSafe({ action, ok: false, error: '插件按钮参数无效，请检查 actionType 与对应参数' });
                return toJsonSafe({ action, ok: true, button: created });
              }

              if (action === 'remove_action') {
                const targetId = String(args.id || '').trim();
                const cur = configStore.load();
                if (!(cur.actions || []).some((a) => a.id === targetId)) {
                  return toJsonSafe({ action, ok: false, error: `未找到插件按钮: ${targetId}` });
                }
                configStore.update({ actions: cur.actions.filter((a) => a.id !== targetId) });
                syncAll();
                return toJsonSafe({ action, ok: true, removedId: targetId });
              }

              if (action === 'trigger_action') {
                const targetId = String(args.id || '').trim();
                if (!actionHub) return toJsonSafe({ action, ok: false, error: 'actionHub 不可用' });
                const res = await actionHub.trigger(targetId, { broadcastUi: true });
                return toJsonSafe({ action, ...res });
              }

              if (action === 'reorder') {
                const rawTarget = String(args.target || 'left').trim();
                const cur = configStore.load();

                // Unified left-rail ordering (apps + terminals + plugin buttons together)
                if (rawTarget === 'left' || (!args.target && rawTarget !== 'widget')) {
                  const appById = new Map((cur.apps || []).map((a) => [a.id, a]));
                  const actionById = new Map((cur.actions || []).map((a) => [a.id, a]));
                  const entries = (cur.leftOrder || []).map((ref) => {
                    if (ref.startsWith('action:')) {
                      const id = ref.slice(7);
                      const item = actionById.get(id);
                      return item ? { ref, kind: 'action', id, name: item.name } : null;
                    }
                    const id = ref.slice(4);
                    const item = appById.get(id);
                    return item ? { ref, kind: 'app', id, name: item.name } : null;
                  }).filter(Boolean);

                  if (entries.length <= 1) {
                    return toJsonSafe({ action, ok: true, target: 'left', order: entries, note: '当前左侧项数不足 2 个，无需重排' });
                  }

                  const matchLeftIdx = (needle, arr = entries) => {
                    const s = String(needle || '').trim();
                    if (!s) return -1;
                    const byRef = arr.findIndex((e) => e.ref === s);
                    if (byRef >= 0) return byRef;
                    const byId = arr.findIndex((e) => e.id === s);
                    if (byId >= 0) return byId;
                    const lower = s.toLowerCase();
                    return arr.findIndex((e) => String(e.name || '').trim().toLowerCase() === lower);
                  };

                  let nextEntries = null;
                  if (Array.isArray(args.order) && args.order.length > 0) {
                    const picked = [];
                    const used = new Set();
                    for (const token of args.order) {
                      const idx = matchLeftIdx(token, entries);
                      if (idx >= 0 && !used.has(idx)) {
                        used.add(idx);
                        picked.push(entries[idx]);
                      }
                    }
                    for (let i = 0; i < entries.length; i += 1) {
                      if (!used.has(i)) picked.push(entries[i]);
                    }
                    nextEntries = picked;
                  } else {
                    const fromIdx = matchLeftIdx(args.id || args.appId || args.name, entries);
                    if (fromIdx < 0) {
                      return toJsonSafe({ action, ok: false, error: '未找到要移动的左侧条目（应用或插件按钮），请提供正确的 id、ref 或 name' });
                    }
                    const [moved] = entries.splice(fromIdx, 1);
                    let toIdx = fromIdx;
                    if (args.position === 'first') {
                      toIdx = 0;
                    } else if (args.position === 'last') {
                      toIdx = entries.length;
                    } else if (Number.isFinite(Number(args.index))) {
                      toIdx = Math.max(0, Math.min(entries.length, Math.round(Number(args.index)) - 1));
                    } else if (args.beforeId) {
                      const refIdx = matchLeftIdx(args.beforeId, entries);
                      if (refIdx >= 0) toIdx = refIdx;
                    } else if (args.afterId) {
                      const refIdx = matchLeftIdx(args.afterId, entries);
                      if (refIdx >= 0) toIdx = refIdx + 1;
                    } else if (args.direction === 'left' || args.direction === 'right') {
                      const delta = Math.max(1, Math.round(Number(args.steps) || 1));
                      toIdx = args.direction === 'left'
                        ? Math.max(0, fromIdx - delta)
                        : Math.min(entries.length, fromIdx + delta);
                    } else {
                      return toJsonSafe({ action, ok: false, error: '请提供 order、position(first|last)、index、beforeId/afterId 或 direction(left|right)' });
                    }
                    entries.splice(toIdx, 0, moved);
                    nextEntries = entries;
                  }

                  const nextLeftOrder = nextEntries.map((e) => e.ref);
                  const saved = configStore.update({ leftOrder: nextLeftOrder });
                  syncAll();
                  emitUiCommand?.({ type: 'toast', text: '已更新底栏排列顺序', tone: 'info' });
                  return toJsonSafe({
                    action,
                    ok: true,
                    target: 'left',
                    order: (saved.leftOrder || []).map((ref, i) => {
                      const isAct = ref.startsWith('action:');
                      const id = isAct ? ref.slice(7) : ref.slice(4);
                      const item = isAct ? actionById.get(id) : appById.get(id);
                      return { index: i + 1, shortcutDigit: i < 8 ? i + 2 : null, ref, kind: isAct ? 'action' : 'app', id, name: item?.name || id };
                    }),
                  });
                }

                const targetKind = rawTarget === 'widget' ? 'widget' : (rawTarget === 'action' ? 'action' : 'app');
                const fieldKey = targetKind === 'widget' ? 'widgets' : (targetKind === 'action' ? 'actions' : 'apps');
                const list = [...(cur[fieldKey] || [])];
                if (list.length <= 1) {
                  return toJsonSafe({ action, ok: true, target: targetKind, items: list, note: '当前项数不足 2 个，无需重排' });
                }
                const matchIdx = (needle) => {
                  const s = String(needle || '').trim();
                  if (!s) return -1;
                  const byId = list.findIndex((item) => item.id === s);
                  if (byId >= 0) return byId;
                  const lower = s.toLowerCase();
                  return list.findIndex((item) => String(item.name || '').trim().toLowerCase() === lower);
                };

                let nextList = null;
                if (Array.isArray(args.order) && args.order.length > 0) {
                  const picked = [];
                  const used = new Set();
                  for (const token of args.order) {
                    const idx = matchIdx(token);
                    if (idx >= 0 && !used.has(idx)) {
                      used.add(idx);
                      picked.push(list[idx]);
                    }
                  }
                  for (let i = 0; i < list.length; i += 1) {
                    if (!used.has(i)) picked.push(list[i]);
                  }
                  nextList = picked;
                } else {
                  const fromIdx = matchIdx(args.id || args.appId || args.name);
                  if (fromIdx < 0) {
                    return toJsonSafe({ action, ok: false, error: `未找到要移动的${targetKind === 'widget' ? '指标' : (targetKind === 'action' ? '插件按钮' : '应用')}，请提供正确的 id 或 name` });
                  }
                  const [moved] = list.splice(fromIdx, 1);
                  let toIdx = fromIdx;
                  if (args.position === 'first') {
                    toIdx = 0;
                  } else if (args.position === 'last') {
                    toIdx = list.length;
                  } else if (Number.isFinite(Number(args.index))) {
                    toIdx = Math.max(0, Math.min(list.length, Math.round(Number(args.index)) - 1));
                  } else if (args.beforeId) {
                    const refIdx = list.findIndex((item) => item.id === String(args.beforeId).trim() || String(item.name || '').trim().toLowerCase() === String(args.beforeId).trim().toLowerCase());
                    if (refIdx >= 0) toIdx = refIdx;
                  } else if (args.afterId) {
                    const refIdx = list.findIndex((item) => item.id === String(args.afterId).trim() || String(item.name || '').trim().toLowerCase() === String(args.afterId).trim().toLowerCase());
                    if (refIdx >= 0) toIdx = refIdx + 1;
                  } else if (args.direction === 'left' || args.direction === 'right') {
                    const delta = Math.max(1, Math.round(Number(args.steps) || 1));
                    toIdx = args.direction === 'left'
                      ? Math.max(0, fromIdx - delta)
                      : Math.min(list.length, fromIdx + delta);
                  } else {
                    return toJsonSafe({ action, ok: false, error: '请提供 order、position(first|last)、index、beforeId/afterId 或 direction(left|right)' });
                  }
                  list.splice(toIdx, 0, moved);
                  nextList = list;
                }

                const saved = configStore.update({ [fieldKey]: nextList });
                syncAll();
                emitUiCommand?.({ type: 'toast', text: '已更新底栏按钮顺序', tone: 'info' });
                return toJsonSafe({
                  action,
                  ok: true,
                  target: targetKind,
                  order: (saved[fieldKey] || []).map((item, i) => ({ index: i + 1, id: item.id, name: item.name })),
                });
              }

              if (action === 'ui') {
                const cmd = String(args.uiCommand || '').trim();
                if (cmd === 'switch_app') {
                  const target = String(args.appId || args.id || 'workbench').trim();
                  emitUiCommand?.({ type: 'switch_app', appId: target });
                  return toJsonSafe({ action, ok: true, uiCommand: cmd, appId: target });
                }
                if (cmd === 'reload_app') {
                  const target = String(args.appId || args.id || '').trim();
                  emitUiCommand?.({ type: 'reload_app', appId: target });
                  return toJsonSafe({ action, ok: true, uiCommand: cmd, appId: target });
                }
                if (cmd === 'sleep_app') {
                  const target = String(args.appId || args.id || '').trim();
                  emitUiCommand?.({ type: 'sleep_app', appId: target });
                  return toJsonSafe({ action, ok: true, uiCommand: cmd, appId: target });
                }
                if (cmd === 'restart_service') {
                  const target = String(args.appId || args.id || '').trim();
                  const app = (configStore.load().apps || []).find((a) => a.id === target);
                  if (!app) return toJsonSafe({ action, ok: false, error: `未找到应用: ${target}` });
                  if (app.kind === 'terminal') {
                    const r = await terminalHub.restart(target);
                    return toJsonSafe({ action, ...r });
                  }
                  const r = await localService?.restartApp?.(app);
                  if (r?.ok) emitUiCommand?.({ type: 'reload_app', appId: target });
                  return toJsonSafe({ action, ...(r || { ok: false, error: '无法重启服务' }) });
                }
                if (cmd === 'open_url') {
                  const url = String(args.url || '').trim();
                  if (!url) return toJsonSafe({ action, ok: false, error: '请提供 url' });
                  emitUiCommand?.({ type: 'open_url', appId: String(args.appId || args.id || ''), url });
                  return toJsonSafe({ action, ok: true, uiCommand: cmd, url });
                }
                if (cmd === 'dsh_nav') {
                  emitUiCommand?.({ type: 'dsh_nav', route: String(args.route || 'plugins'), tabId: String(args.tabId || '') });
                  return toJsonSafe({ action, ok: true, uiCommand: cmd, route: args.route || 'plugins' });
                }
                if (cmd === 'toast') {
                  emitUiCommand?.({ type: 'toast', text: String(args.message || args.value || '操作完成'), tone: args.tone === 'error' ? 'error' : 'info' });
                  return toJsonSafe({ action, ok: true, uiCommand: cmd });
                }
                if (cmd === 'notify') {
                  hub.pushNotification({
                    source: 'dsh',
                    appId: String(args.appId || 'workbench'),
                    kind: 'info',
                    title: String(args.title || 'DSH Dockbar'),
                    body: String(args.message || ''),
                  });
                  return toJsonSafe({ action, ok: true, uiCommand: cmd });
                }
                if (cmd === 'set_notifications') {
                  const next = configStore.update({ notifications: args.notifications || {} });
                  syncAll();
                  return toJsonSafe({ action, ok: true, notifications: next.notifications });
                }
                return toJsonSafe({ action, ok: false, error: `未知 uiCommand: ${cmd}` });
              }

              return toJsonSafe({ action, ok: false, error: `不支持的 action: ${action}` });
            },
          }));
          status.dockbarToolRegistered = true;
          status.toolRegistered = true;
        }

        // Tool 2: `dockbar_terminal` — Parallel multi-terminal & multi-Agent CLI orchestration
        if (terminalHub) {
        cleanups.push(scope.tools.register({
          name: 'dockbar_terminal',
          description:
            '查看、创建、读取、并行控制与等待 DSH 底部 Dockbar 中的一个或多个原生终端（可编排多个 Agent CLI 如 pi / claude / codex、构建脚本或本地服务，用户可在界面实时围观与接管）。',
          parameters: {
            type: 'object',
            properties: {
              action: {
                type: 'string',
                enum: ['list', 'create', 'send', 'read', 'wait', 'control'],
                description: 'list | create | send | read | wait | control',
              },
              appId: { type: 'string', description: '单个目标终端 ID' },
              appIds: { type: 'array', items: { type: 'string' }, description: '多个目标终端 ID 列表' },
              name: { type: 'string', description: 'create 时单个终端名称' },
              cwd: { type: 'string', description: 'create 时工作目录，默认 ~' },
              initCmd: { type: 'string', description: 'create 时启动后自动执行的命令' },
              terminals: {
                type: 'array',
                description: 'create 时批量创建多个终端：[{ name, cwd?, initCmd? }]',
                items: {
                  type: 'object',
                  properties: {
                    name: { type: 'string' },
                    cwd: { type: 'string' },
                    initCmd: { type: 'string' },
                  },
                },
              },
              text: { type: 'string', description: 'send 时输入的文本或 prompt' },
              pressEnter: { type: 'boolean', description: 'send 时是否在 text 后按回车' },
              key: { type: 'string', description: 'send 时发送控制按键：enter | ctrl+c | ctrl+d | escape | tab | up | down' },
              targets: {
                type: 'array',
                description: 'send 时向多个终端并行发送不同指令：[{ appId, text?, pressEnter?, key? }]',
                items: {
                  type: 'object',
                  properties: {
                    appId: { type: 'string' },
                    text: { type: 'string' },
                    pressEnter: { type: 'boolean' },
                    key: { type: 'string' },
                  },
                  required: ['appId'],
                },
              },
              tailLines: { type: 'number', description: 'read / wait 返回尾部行数' },
              maxChars: { type: 'number', description: 'read 最大字符数' },
              mode: { type: 'string', enum: ['any', 'all'], description: 'wait 模式：any 或 all' },
              timeoutMs: { type: 'number', description: 'wait 最长等待毫秒数' },
              settleMs: { type: 'number', description: 'wait 输出静默判定毫秒数' },
              controlOp: { type: 'string', enum: ['interrupt', 'restart', 'clear', 'close'], description: 'control 操作类型' },
            },
            required: ['action'],
          },
          output: {
            schema: { type: 'object', additionalProperties: true },
            render(_args, value) {
              return [{ type: 'text', text: formatResult(value) }];
            },
          },
          timeoutMs: 310000,
          async execute(rawArgs, callCtx) {
            const args = rawArgs && typeof rawArgs === 'object' ? rawArgs : {};
            const action = String(args.action || 'list').trim();

            if (action === 'list') {
              const terminals = terminalHub.listTerminals();
              return toJsonSafe({ action, ok: true, count: terminals.length, terminals });
            }

            if (action === 'create') {
              const specs = Array.isArray(args.terminals) && args.terminals.length > 0
                ? args.terminals
                : [{ name: args.name, cwd: args.cwd, initCmd: args.initCmd }];
              const created = await Promise.all(specs.map((spec) => terminalHub.createTerminal({
                name: spec?.name || '',
                cwd: spec?.cwd || '~',
                initCmd: spec?.initCmd || '',
                autoStart: true,
              })));
              return toJsonSafe({ action, ok: created.every((r) => r.ok), created });
            }

            if (action === 'send') {
              const targets = Array.isArray(args.targets) && args.targets.length > 0
                ? args.targets
                : (args.appId
                  ? [{ appId: args.appId, text: args.text, pressEnter: args.pressEnter, key: args.key }]
                  : []);
              if (targets.length === 0) {
                return toJsonSafe({ action, ok: false, error: '请提供 appId 或 targets 数组' });
              }
              const results = await Promise.all(targets.map((t) => terminalHub.sendInput(String(t.appId || ''), {
                text: t.text ?? '',
                pressEnter: Boolean(t.pressEnter),
                key: t.key || '',
              })));
              return toJsonSafe({ action, ok: results.every((r) => r.ok), results });
            }

            if (action === 'read') {
              const ids = Array.isArray(args.appIds) && args.appIds.length > 0
                ? args.appIds
                : (args.appId ? [args.appId] : terminalHub.listTerminals().map((t) => t.appId));
              if (ids.length === 0) {
                return toJsonSafe({ action, ok: true, results: {}, note: '当前没有已配置的终端' });
              }
              const results = {};
              for (const id of ids) {
                results[id] = terminalHub.readOutput(String(id), {
                  tailLines: args.tailLines || 80,
                  maxChars: args.maxChars || 12000,
                });
              }
              return toJsonSafe({ action, ok: Object.values(results).every((r) => r.ok), results });
            }

            if (action === 'wait') {
              const ids = Array.isArray(args.appIds) && args.appIds.length > 0
                ? args.appIds
                : (args.appId ? [args.appId] : terminalHub.listTerminals().filter((t) => t.status === 'running').map((t) => t.appId));
              if (ids.length === 0) {
                return toJsonSafe({ action, ok: false, error: '没有可等待的终端，请提供 appId 或 appIds' });
              }
              const res = await terminalHub.waitFor({
                appIds: ids,
                mode: args.mode === 'all' ? 'all' : 'any',
                timeoutMs: args.timeoutMs || 60000,
                settleMs: args.settleMs || 2500,
                tailLines: args.tailLines || 40,
                signal: callCtx?.signal || null,
              });
              return toJsonSafe({ action, ...res });
            }

            if (action === 'control') {
              const op = String(args.controlOp || '').trim();
              const ids = Array.isArray(args.appIds) && args.appIds.length > 0
                ? args.appIds
                : (args.appId ? [args.appId] : []);
              if (!op || ids.length === 0) {
                return toJsonSafe({ action, ok: false, error: '请提供 controlOp (interrupt|restart|clear|close) 以及 appId 或 appIds' });
              }
              const results = await Promise.all(ids.map(async (id) => {
                const sid = String(id);
                if (op === 'interrupt') return { appId: sid, ...(await terminalHub.interrupt(sid)) };
                if (op === 'restart') return { appId: sid, ...(await terminalHub.restart(sid)) };
                if (op === 'clear') return { appId: sid, ...terminalHub.clearScrollback(sid) };
                if (op === 'close') return { appId: sid, ...(await terminalHub.removeTerminal(sid)) };
                return { appId: sid, ok: false, message: `未知 controlOp: ${op}` };
              }));
              return toJsonSafe({ action, controlOp: op, ok: results.every((r) => r.ok), results });
            }

            return toJsonSafe({ action, ok: false, error: `不支持的 action: ${action}` });
          },
        }));
        status.terminalToolRegistered = true;
        status.toolRegistered = true;
        }

        return () => {
          status.dockbarToolRegistered = false;
          status.terminalToolRegistered = false;
          status.toolRegistered = false;
          for (const d of cleanups) {
            if (typeof d === 'function') d();
          }
        };
      };

      if (typeof scope.effect === 'function') scope.effect(registerAll);
      else registerAll();
    });
  } catch (err) {
    status.lastError = String(err?.message || err);
    console.warn('[dsh-dockbar] optional tools registration skipped:', err?.message || err);
  }
  return status;
}
