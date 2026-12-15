/** Builds dockbar actions from the active profile, package metadata, and known integrations. */
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const CORE_SYSTEM_BUNDLES = new Set([
  '@deepseek-ai/dsh-base',
  '@deepseek-ai/dsh-web-app',
  '@deepseek-ai/dsh-desktop-app',
  'dsh-dockbar',
]);

/**
 * Curated open-source DSH plugin templates — ONLY surfaced when the corresponding
 * package is actually installed/enabled in the active DSH profile.
 * Any other plugin can declare `dsh.dockbar: { label, actions, widgets }` in its own
 * `package.json` to expose custom buttons & metrics automatically.
 */
const KNOWN_PLUGIN_CAPABILITIES = {
  'dsh-session-manager': {
    label: '会话管理工具',
    actions: [
      {
        key: 'archive-settings',
        name: '会话管理工具',
        icon: 'sliders',
        behavior: 'panel',
        tooltip: '打开/关闭设置中的会话管理',
        target: { type: 'dsh-nav', route: 'settings', sectionId: 'archive-manager', sectionLabel: '会话管理工具' },
      },
    ],
  },
  'dsh-tabbit': {
    label: 'Tabbit 浏览器',
    actions: [
      {
        key: 'tabbit-tabs',
        name: '浏览器标签',
        icon: 'globe',
        behavior: 'action',
        tooltip: '查看并管理当前打开的浏览器标签页',
        target: { type: 'prompt', prompt: '帮我列出当前浏览器打开的标签页', newSession: true },
      },
    ],
  },
};

/** Universal DSH workbench navigation entries available in every profile. */
export const NATIVE_WORKBENCH_ACTIONS = [
  {
    key: 'nav-plugins',
    group: 'workbench',
    behavior: 'panel',
    name: '插件管理',
    icon: 'store',
    tooltip: '打开或收起工作台插件管理页',
    target: { type: 'dsh-nav', route: 'plugins' },
  },
  {
    key: 'nav-settings',
    group: 'workbench',
    behavior: 'panel',
    name: '工作台设置',
    icon: 'sliders',
    tooltip: '打开或关闭工作台系统设置',
    target: { type: 'dsh-nav', route: 'settings' },
  },
  {
    key: 'nav-toggle-sidebar',
    group: 'workbench',
    behavior: 'toggle',
    name: '左侧栏开关',
    icon: 'command',
    tooltip: '展开或收起左侧会话栏',
    target: { type: 'dsh-nav', route: 'toggle-sidebar' },
  },
  {
    key: 'nav-right-files',
    group: 'workbench',
    behavior: 'panel',
    name: '右侧文件',
    icon: 'sliders',
    tooltip: '展开或收起右侧文件浏览面板',
    target: { type: 'dsh-nav', route: 'right-tab', tabId: 'files' },
  },
  {
    key: 'nav-right-browser',
    group: 'workbench',
    behavior: 'panel',
    name: '右侧浏览器',
    icon: 'globe',
    tooltip: '展开或收起右侧内置浏览器面板',
    target: { type: 'dsh-nav', route: 'right-tab', tabId: 'browser' },
  },
  {
    key: 'nav-right-terminal',
    group: 'workbench',
    behavior: 'panel',
    name: '右侧终端',
    icon: 'terminal',
    tooltip: '展开或收起右侧内置终端面板',
    target: { type: 'dsh-nav', route: 'right-tab', tabId: 'terminal' },
  },
  {
    key: 'nav-new-session',
    group: 'workbench',
    behavior: 'action',
    name: '新建对话',
    icon: 'plus',
    tooltip: '快速发起一个新的对话会话',
    target: { type: 'dsh-nav', route: 'new-session' },
  },
];

function readJsonSafe(filePath) {
  try {
    if (!fs.existsSync(filePath)) return null;
    return JSON.parse(fs.readFileSync(filePath, 'utf8'));
  } catch {
    return null;
  }
}

function shortPluginTitle(pkgName, pkgJson) {
  const known = KNOWN_PLUGIN_CAPABILITIES[pkgName];
  if (known?.label) return known.label;
  const metaTitle = pkgJson?.dsh?.dockbar?.label
    || pkgJson?.dsh?.displayName
    || pkgJson?.dsh?.title
    || pkgJson?.displayName;
  if (metaTitle) return String(metaTitle).trim().slice(0, 24);
  const clean = String(pkgName || '')
    .replace(/^@[^/]+\//, '')
    .replace(/^dsh-/, '')
    .replace(/[-_]+/g, ' ')
    .trim();
  if (!clean) return pkgName;
  return clean.replace(/\b\w/g, (c) => c.toUpperCase()).slice(0, 24);
}

/**
 * Locate the active DSH profile directory containing `package.json` with `dsh.profile.bundles`.
 */
export function resolveActiveProfileDir(options = {}) {
  if (options.profileDir && fs.existsSync(path.join(options.profileDir, 'package.json'))) {
    return options.profileDir;
  }

  // 1. Walk up from this module's runtime path (works inside ~/.dsh/profiles/<name>/node_modules/dsh-dockbar)
  try {
    let cur = path.dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 6; i += 1) {
      const pkg = readJsonSafe(path.join(cur, 'package.json'));
      if (pkg?.dsh?.profile && Array.isArray(pkg.dsh.profile.bundles)) {
        return cur;
      }
      const parent = path.dirname(cur);
      if (parent === cur) break;
      cur = parent;
    }
  } catch {
    // ignore
  }

  // 2. Fall back to $DSH_HOME/profiles/<DSH_PROFILE || desktop || web>
  const dshHome = process.env.DSH_HOME || path.join(os.homedir(), '.dsh');
  const candidates = [
    process.env.DSH_PROFILE,
    'desktop',
    'web',
  ].filter(Boolean);
  for (const name of candidates) {
    const dir = path.join(dshHome, 'profiles', name);
    if (fs.existsSync(path.join(dir, 'package.json'))) return dir;
  }
  return '';
}

function resolvePackageDir(profileDir, pkgName) {
  if (!profileDir || !pkgName) return '';
  const segments = pkgName.startsWith('@') ? pkgName.split('/') : [pkgName];
  const direct = path.join(profileDir, 'node_modules', ...segments);
  if (fs.existsSync(path.join(direct, 'package.json'))) return direct;
  const shared = path.join(path.dirname(profileDir), 'node_modules', ...segments);
  if (fs.existsSync(path.join(shared, 'package.json'))) return shared;
  return '';
}

function readPackageMeta(profileDir, pkgName) {
  const dir = resolvePackageDir(profileDir, pkgName);
  if (!dir) return null;
  return readJsonSafe(path.join(dir, 'package.json'));
}

function readTextCapped(filePath, maxBytes = 640 * 1024) {
  try {
    if (!filePath || !fs.existsSync(filePath)) return '';
    const stat = fs.statSync(filePath);
    if (!stat.isFile() || stat.size === 0) return '';
    if (stat.size <= maxBytes) return fs.readFileSync(filePath, 'utf8');
    const half = Math.floor(maxBytes / 2);
    const fd = fs.openSync(filePath, 'r');
    try {
      const head = Buffer.alloc(half);
      const tail = Buffer.alloc(half);
      const n1 = fs.readSync(fd, head, 0, half, 0);
      const n2 = fs.readSync(fd, tail, 0, half, Math.max(0, stat.size - half));
      return `${head.subarray(0, n1).toString('utf8')}\n${tail.subarray(0, n2).toString('utf8')}`;
    } finally {
      fs.closeSync(fd);
    }
  } catch {
    return '';
  }
}

function resolveSimpleIdent(src, rawExpr) {
  const expr = String(rawExpr || '').trim();
  if (!expr) return '';
  const lit = expr.match(/^['"`]([^'"`]+)['"`]$/);
  if (lit) return lit[1].trim();
  if (/^[A-Za-z_$][\w$]*$/.test(expr)) {
    const re = new RegExp(`\\b(?:const|let|var)\\s+${expr}\\s*=\\s*['"\`]([^'"\`]+)['"\`]`);
    const m = src.match(re);
    if (m) return m[1].trim();
  }
  return '';
}

function pickEntryFiles(pkgDir, pkgMeta) {
  const hostCandidates = new Set();
  const clientCandidates = new Set();

  const addIfFile = (set, rel) => {
    if (!rel || typeof rel !== 'string') return;
    const cleaned = rel.replace(/^\.\//, '');
    const full = path.join(pkgDir, cleaned);
    try {
      if (fs.existsSync(full) && fs.statSync(full).isFile()) set.add(full);
    } catch { /* ignore */ }
  };

  if (typeof pkgMeta?.main === 'string') addIfFile(hostCandidates, pkgMeta.main);
  const exp = pkgMeta?.exports;
  if (exp && typeof exp === 'object') {
    const rootExp = exp['.'];
    if (typeof rootExp === 'string') addIfFile(hostCandidates, rootExp);
    else if (rootExp && typeof rootExp === 'object') addIfFile(hostCandidates, rootExp.default || rootExp.import || rootExp.node);
    const cliExp = exp['./client'];
    if (typeof cliExp === 'string') addIfFile(clientCandidates, cliExp);
    else if (cliExp && typeof cliExp === 'object') addIfFile(clientCandidates, cliExp.default || cliExp.import || cliExp.browser);
  }
  for (const rel of ['index.js', 'lib/index.js', 'lib/http.js', 'lib/http-routes.js', 'src/index.js']) addIfFile(hostCandidates, rel);
  for (const rel of ['client.js', 'lib/client.js', 'dist/client.js']) addIfFile(clientCandidates, rel);

  return { hostFiles: [...hostCandidates], clientFiles: [...clientCandidates] };
}

function inferBehavior(target) {
  if (!target || typeof target !== 'object') return 'action';
  if (target.type === 'http-toggle') return 'toggle';
  if (target.type === 'panel-popover') return 'popover';
  if (target.type === 'dsh-nav') {
    if (target.route === 'toggle-sidebar') return 'toggle';
    if (target.route === 'new-session') return 'action';
    return 'panel';
  }
  return 'action';
}

/**
 * Generically inspect an installed plugin's host & client bundles to auto-discover
 * real interactive buttons (HTTP boolean switches, right-sidebar tabs, main panels,
 * settings sections, plugin tabs, slot popovers, and status popover cards).
 */
export function inspectInstalledPlugin(pkgDir, pkgName, pkgMeta, label) {
  if (!pkgDir || !pkgMeta) return [];
  const { hostFiles, clientFiles } = pickEntryFiles(pkgDir, pkgMeta);
  const hostSrc = hostFiles.map((f) => readTextCapped(f)).join('\n');
  const clientSrc = clientFiles.map((f) => readTextCapped(f)).join('\n');
  const discovered = [];
  const seen = new Set();
  const push = (entry) => {
    if (!entry || seen.has(entry.key)) return;
    seen.add(entry.key);
    discovered.push({
      behavior: inferBehavior(entry.target),
      ...entry,
    });
  };

  // 1. Host HTTP boolean toggle route: exact route supporting GET + POST with `enabled` boolean
  if (hostSrc) {
    const exactPaths = [];
    for (const m of hostSrc.matchAll(/webServer\.register\(\s*\{[^}]*kind:\s*['"]exact['"][^}]*path:\s*['"]([^'"]+)['"]/gs)) {
      exactPaths.push(m[1]);
    }
    for (const m of hostSrc.matchAll(/webServer\.register\(\s*['"](\/[^'"]+)['"]/g)) {
      exactPaths.push(m[1]);
    }
    const uniquePaths = [...new Set(exactPaths)].filter((p) => p.startsWith('/') && !p.startsWith('/__dockbar__'));
    const hasPost = /\bPOST\b/.test(hostSrc);
    const hasEnabledBool = /\{\s*enabled\s*[,}]|typeof\s+[^&\n]*\.enabled\s*===\s*['"]boolean['"]/.test(hostSrc);

    if (hasPost && hasEnabledBool && uniquePaths.length === 1) {
      const routePath = uniquePaths[0];
      push({
        key: `auto:${pkgName}:toggle:${routePath}`,
        name: `${label}开关`.slice(0, 24),
        icon: /shield|armor|pojia/i.test(pkgName + hostSrc) ? 'shield' : 'bolt',
        behavior: 'toggle',
        tooltip: `点击切换 ${label} 开启/关闭状态 (${routePath})`,
        target: { type: 'http-toggle', url: routePath, getUrl: routePath, field: 'enabled' },
      });
    }

    // 2. Host read-only JSON status route -> collapsible status popover panel
    const statusRoute = uniquePaths.find((p) => /\/(status|state|balance|health|summary)\b/i.test(p) || (uniquePaths.length === 1 && !hasPost));
    if (statusRoute && !(hasPost && hasEnabledBool && uniquePaths.length === 1)) {
      push({
        key: `auto:${pkgName}:popover:${statusRoute}`,
        name: `${label}状态`.slice(0, 24),
        icon: /print/i.test(pkgName) ? 'printer' : 'spark',
        behavior: 'popover',
        tooltip: `点击弹出/收起 ${label} 实时状态面板 (${statusRoute})`,
        target: { type: 'panel-popover', panelMode: 'json', url: statusRoute, width: 380, height: 320 },
      });
    }
  }

  if (clientSrc) {
    // Detect interactive header/hero toggle button selector ONLY when the plugin registers a header/hero slot
    let headerToggleSelector = '';
    const hasHeaderSlot = /conversation\.(?:session\.header\.actions|hero\.options)/.test(clientSrc);
    if (hasHeaderSlot) {
      const toggleBtnMatch = clientSrc.match(/className:\s*['"]([a-zA-Z0-9_-]+)['"][^]{0,220}?(?:['"]data-open['"]|['"]aria-pressed['"])/);
      if (toggleBtnMatch) {
        headerToggleSelector = `.${toggleBtnMatch[1]}`;
      }
    }

    // Collect registered main panel keys
    const mainPanelKeys = [];
    for (const m of clientSrc.matchAll(/slots\.register\(\s*\{\s*name:\s*['"]main['"][^}]*key:\s*([^,\s}]+)/g)) {
      const k = resolveSimpleIdent(clientSrc, m[1]);
      if (k && k !== 'plugins') mainPanelKeys.push(k);
    }

    // 3. Right sidebar tab (`sidebarRightTabs.register({ id, kind })`) -> collapsible right panel
    const coveredPanels = new Set();
    for (const m of clientSrc.matchAll(/sidebarRightTabs\.register\(\s*\{([^}]+)\}/gs)) {
      const block = m[1];
      const kindMatch = block.match(/\bkind:\s*([^,\s}]+)/);
      const idMatch = block.match(/\bid:\s*([^,\s}]+)/);
      const tabKind = resolveSimpleIdent(clientSrc, kindMatch?.[1] || idMatch?.[1]);
      if (!tabKind) continue;
      const fallbackPanelId = mainPanelKeys.includes(tabKind) ? tabKind : '';
      if (fallbackPanelId) coveredPanels.add(fallbackPanelId);
      push({
        key: `auto:${pkgName}:right-tab:${tabKind}`,
        name: label,
        icon: /wiki|book|doc/i.test(pkgName) ? 'sliders' : 'spark',
        behavior: 'panel',
        tooltip: `打开或收起 ${label} 右侧面板`,
        target: {
          type: 'dsh-nav',
          route: 'right-tab',
          tabId: tabKind,
          ...(headerToggleSelector ? { selector: headerToggleSelector } : {}),
          ...(fallbackPanelId ? { fallbackPanelId } : {}),
        },
      });
    }

    // 4. Main panel (`slots.register({ name: 'main', key })`) -> toggleable main view panel
    for (const panelId of [...new Set(mainPanelKeys)]) {
      if (coveredPanels.has(panelId)) continue;
      push({
        key: `auto:${pkgName}:main:${panelId}`,
        name: label,
        icon: 'spark',
        behavior: 'panel',
        tooltip: `打开或收起 ${label} 主面板`,
        target: { type: 'dsh-nav', route: 'main-panel', panelId },
      });
    }

    // 5. Plugin manager tab (`slots.register({ name: 'plugins.tab', id })`) -> toggleable plugin tab
    for (const m of clientSrc.matchAll(/slots\.register\(\s*\{\s*name:\s*['"]plugins\.tab['"]([^}]+)\}/gs)) {
      const block = m[1];
      const idMatch = block.match(/\bid:\s*([^,\s}]+)/);
      const lblMatch = block.match(/\blabel:\s*(?:\(\)\s*=>\s*)?['"]([^'"]+)['"]/);
      const tabId = resolveSimpleIdent(clientSrc, idMatch?.[1]);
      if (!tabId) continue;
      const tabLabel = lblMatch ? lblMatch[1].trim() : label;
      push({
        key: `auto:${pkgName}:plugin-tab:${tabId}`,
        name: tabLabel.slice(0, 24),
        icon: /market|store/i.test(pkgName + tabId) ? 'store' : 'spark',
        behavior: 'panel',
        tooltip: `打开或收起「${tabLabel}」页签`,
        target: { type: 'dsh-nav', route: 'plugin-tab', tabId, tabLabel },
      });
    }

    // 6. Header/Hero slot popover trigger (when not already covered by right-tab or http-toggle)
    const hasRightOrToggle = discovered.some((d) => d.target?.type === 'http-toggle' || d.target?.route === 'right-tab');
    if (headerToggleSelector && !hasRightOrToggle && /conversation\.(?:session\.header\.actions|hero\.options)/.test(clientSrc)) {
      push({
        key: `auto:${pkgName}:slot-toggle:${headerToggleSelector}`,
        name: label,
        icon: /kernel/i.test(pkgName) ? 'command' : 'sliders',
        behavior: 'panel',
        tooltip: `点击弹出或收起 ${label} 控制面板`,
        target: { type: 'dsh-nav', route: 'slot-toggle', selector: headerToggleSelector },
      });
    }

    // 7. Settings section (`slots.register({ name: 'settings.section', id })`) -> toggleable settings section
    for (const m of clientSrc.matchAll(/slots\.register\(\s*\{\s*name:\s*['"]settings\.section['"]([^}]+)\}/gs)) {
      const block = m[1];
      const idMatch = block.match(/\bid:\s*([^,\s}]+)/);
      const lblMatch = block.match(/\blabel:\s*(?:\(\)\s*=>\s*)?['"]([^'"]+)['"]/);
      const sectionId = resolveSimpleIdent(clientSrc, idMatch?.[1]);
      if (!sectionId) continue;
      const sectionLabel = lblMatch ? lblMatch[1].trim() : label;
      push({
        key: `auto:${pkgName}:settings:${sectionId}`,
        name: sectionLabel.slice(0, 24),
        icon: 'sliders',
        behavior: 'panel',
        tooltip: `打开或关闭设置 → ${sectionLabel}`,
        target: { type: 'dsh-nav', route: 'settings', sectionId, sectionLabel },
      });
    }
  }

  return discovered;
}

function readPatchInsertedPackages(profileDir) {
  const inserted = new Set();
  if (!profileDir) return inserted;
  try {
    const raw = fs.readFileSync(path.join(profileDir, 'cordis.patch.yml'), 'utf8');
    let inInsert = false;
    let curName = '';
    let curDisabled = false;
    const flush = () => {
      if (curName && !curDisabled) {
        const pkg = curName.startsWith('@')
          ? curName.split('/').slice(0, 2).join('/')
          : curName.split('/')[0];
        if (pkg) inserted.add(pkg);
      }
      curName = '';
      curDisabled = false;
    };
    for (const line of raw.split(/\r?\n/)) {
      const clean = line.replace(/#.*$/, '');
      if (!clean.trim()) continue;
      if (/^-\s+insert:\s*$/.test(clean)) {
        flush();
        inInsert = true;
        continue;
      }
      if (/^-\s+/.test(clean)) {
        flush();
        inInsert = false;
        continue;
      }
      if (!inInsert) continue;
      if (/^\s+-\s+/.test(clean)) flush();
      const nm = clean.match(/^\s*(?:-\s+)?name:\s*['"]?([@a-zA-Z0-9_./-]+)['"]?\s*$/);
      if (nm) curName = nm[1];
      if (/^\s*disabled:\s*true\s*$/i.test(clean)) curDisabled = true;
    }
    flush();
  } catch {
    // ignore missing/unreadable cordis.patch.yml
  }
  return inserted;
}

/**
 * Scan the active profile and build a live catalog of installed plugins,
 * auto-generated plugin buttons, plugin widgets, and native DSH workbench entries.
 */
export function discoverProfileCatalog(options = {}) {
  const profileDir = resolveActiveProfileDir(options);
  const profilePkg = profileDir ? readJsonSafe(path.join(profileDir, 'package.json')) : null;
  const profileName = profileDir ? path.basename(profileDir) : '';
  const patchInserted = readPatchInsertedPackages(profileDir);

  const bundleSet = new Set();
  const rawBundles = Array.isArray(profilePkg?.dsh?.profile?.bundles) ? profilePkg.dsh.profile.bundles : [];
  for (const b of rawBundles) {
    if (typeof b === 'string' && b.trim()) bundleSet.add(b.trim());
  }
  for (const dep of Object.keys(profilePkg?.dependencies || {})) {
    if (dep.trim()) bundleSet.add(dep.trim());
  }

  const installedPlugins = [];
  const suggestedActions = [];
  const suggestedWidgets = [];
  const seenActionKeys = new Set();
  const seenWidgetKeys = new Set();

  for (const pkgName of bundleSet) {
    if (CORE_SYSTEM_BUNDLES.has(pkgName)) continue;
    const pkgMeta = profileDir ? readPackageMeta(profileDir, pkgName) : null;
    const label = shortPluginTitle(pkgName, pkgMeta);
    const version = String(pkgMeta?.version || '');
    const description = String(pkgMeta?.description || '').trim().slice(0, 120);

    const enabledInProfile = rawBundles.length > 0
      ? (rawBundles.includes(pkgName) || patchInserted.has(pkgName))
      : true;
    installedPlugins.push({
      packageName: pkgName,
      label,
      version,
      description,
      enabledInProfile,
    });

    // Skip disabled/unloaded dependencies when suggesting clickable Dockbar buttons & widgets
    if (!enabledInProfile) continue;

    // 1. Declarative `dsh.dockbar` contributions in the plugin's own package.json
    const manifestDock = pkgMeta?.dsh?.dockbar;
    let addedCustomAction = false;
    if (manifestDock && Array.isArray(manifestDock.actions)) {
      for (const act of manifestDock.actions) {
        if (!act || !act.name || !act.target) continue;
        const key = `pkg:${pkgName}:${act.id || act.name}`;
        if (seenActionKeys.has(key)) continue;
        seenActionKeys.add(key);
        addedCustomAction = true;
        suggestedActions.push({
          key,
          group: 'plugin',
          behavior: act.behavior || inferBehavior(act.target),
          packageName: pkgName,
          pluginLabel: label,
          name: String(act.name).slice(0, 24),
          icon: String(act.icon || 'spark'),
          tooltip: String(act.tooltip || `${label} · ${act.name}`).slice(0, 100),
          target: act.target,
        });
      }
    }
    if (manifestDock && Array.isArray(manifestDock.widgets)) {
      for (const w of manifestDock.widgets) {
        if (!w || !w.name) continue;
        const key = `pkgw:${pkgName}:${w.id || w.name}`;
        if (seenWidgetKeys.has(key)) continue;
        seenWidgetKeys.add(key);
        suggestedWidgets.push({
          key,
          packageName: pkgName,
          pluginLabel: label,
          ...w,
        });
      }
    }

    // 2. Curated open-source plugin capabilities
    const known = KNOWN_PLUGIN_CAPABILITIES[pkgName];
    if (known?.actions) {
      for (const act of known.actions) {
        const key = `known:${pkgName}:${act.key}`;
        if (seenActionKeys.has(key)) continue;
        seenActionKeys.add(key);
        addedCustomAction = true;
        suggestedActions.push({
          key,
          group: 'plugin',
          behavior: act.behavior || inferBehavior(act.target),
          packageName: pkgName,
          pluginLabel: label,
          name: act.name,
          icon: act.icon || 'spark',
          tooltip: act.tooltip || label,
          target: act.target,
        });
      }
    }
    if (known?.widgets) {
      for (const w of known.widgets) {
        const key = `knownw:${pkgName}:${w.key}`;
        if (seenWidgetKeys.has(key)) continue;
        seenWidgetKeys.add(key);
        suggestedWidgets.push({
          key,
          packageName: pkgName,
          pluginLabel: label,
          ...w,
        });
      }
    }

    // 3. Generic static inspection of installed plugin slots & HTTP toggle/status routes
    if (!addedCustomAction && profileDir && pkgMeta) {
      const pkgDir = resolvePackageDir(profileDir, pkgName);
      const inspected = inspectInstalledPlugin(pkgDir, pkgName, pkgMeta, label);
      for (const act of inspected) {
        if (seenActionKeys.has(act.key)) continue;
        seenActionKeys.add(act.key);
        addedCustomAction = true;
        suggestedActions.push({
          ...act,
          group: 'plugin',
          packageName: pkgName,
          pluginLabel: label,
        });
      }
    }

    // 4. Generic fallback: ANY remaining installed plugin can still open/collapse its DSH plugin page in 1 click!
    if (!addedCustomAction) {
      const key = `bundle:${pkgName}`;
      if (!seenActionKeys.has(key)) {
        seenActionKeys.add(key);
        suggestedActions.push({
          key,
          group: 'plugin',
          behavior: 'panel',
          packageName: pkgName,
          pluginLabel: label,
          name: label,
          icon: 'spark',
          tooltip: description || `打开或收起 ${pkgName} 插件页`,
          target: { type: 'dsh-nav', route: 'plugin-bundle', bundleName: pkgName },
        });
      }
    }
  }

  // Append universal DSH native workbench buttons
  for (const nav of NATIVE_WORKBENCH_ACTIONS) {
    suggestedActions.push({ ...nav });
  }

  return {
    profileName,
    profileDir,
    installedPlugins,
    suggestedActions,
    suggestedWidgets,
  };
}
