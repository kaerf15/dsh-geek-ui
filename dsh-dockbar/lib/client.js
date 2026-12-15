/** Client factory. Rebuild lib/client.js with node parts/build.mjs after editing parts. */
(function () {
  if (typeof window === 'undefined' || !window.__ModuleLoader__) return;

  window.__ModuleLoader__.load({
    id: 'dsh-dockbar',
    deps: ['react', 'react-dom'],
    factory(require) {
      const React = require('react');
      let createPortal = null;
      try {
        const ReactDOM = require('react-dom');
        if (ReactDOM && typeof ReactDOM.createPortal === 'function') {
          createPortal = ReactDOM.createPortal;
        }
      } catch {
        createPortal = null;
      }
      const { createElement: h, useCallback, useEffect, useMemo, useRef, useState } = React;
      const useLayoutEffect = React.useLayoutEffect || useEffect;

      const API = '/__dockbar__/api';
      const ASSETS = '/__dockbar__/assets';
      const STYLE_ID = 'dockbar-styles-v1';
      const DOCK_HEIGHT = 38;

      const PRESETS_BY_TAB = {
        'local-web': [
          { name: '本地开发 (5173)', url: 'http://127.0.0.1:5173/' },
          { name: '本地服务 (3000)', url: 'http://127.0.0.1:3000/' },
          { name: '本地服务 (8080)', url: 'http://127.0.0.1:8080/' },
        ],
        'online-web': [
          { name: 'DeepSeek', url: 'https://chat.deepseek.com/' },
          { name: 'GitHub', url: 'https://github.com/' },
        ],
        terminal: [
          { name: '终端', cwd: '~', initCmd: '' },
          { name: 'Claude Code', cwd: '~', initCmd: 'claude' },
          { name: 'Codex CLI', cwd: '~', initCmd: 'codex' },
          { name: 'OpenCode', cwd: '~', initCmd: 'opencode' },
        ],
        widget: [
          { name: '内存占比', source: 'command', cwd: '~', command: 'node -e "const o=require(\'os\');console.log(Math.round((1-o.freemem()/o.totalmem())*100)+\'%\')"', intervalMs: 10000 },
          { name: 'HTTP 指标', source: 'http', url: '/api/status', template: '{{status}}', intervalMs: 15000 },
          { name: '状态便签', source: 'manual', value: '就绪', tone: 'info' },
        ],
        action: [],
      };

      const MODAL_TABS = [
        ['local-web', '本地 Web'],
        ['online-web', '线上 Web'],
        ['terminal', '终端'],
        ['widget', '数据显示'],
        ['action', '插件按钮'],
      ];

      /** Lazily load MIT xterm.js + FitAddon + xterm.css ONLY when user opens a Terminal app. */
      let xtermLoadPromise = null;
      function loadXtermAssets() {
        if (typeof window === 'undefined' || typeof document === 'undefined') {
          return Promise.reject(new Error('No DOM'));
        }
        if (window.Terminal && window.FitAddon?.FitAddon) {
          return Promise.resolve({ Terminal: window.Terminal, FitAddon: window.FitAddon.FitAddon });
        }
        if (xtermLoadPromise) return xtermLoadPromise;

        const loadCss = (href) => new Promise((resolve) => {
          if (document.querySelector(`link[data-dockbar-xterm="1"]`)) return resolve();
          const link = document.createElement('link');
          link.rel = 'stylesheet';
          link.href = href;
          link.dataset.dockbarXterm = '1';
          link.onload = () => resolve();
          link.onerror = () => resolve();
          document.head.appendChild(link);
        });
        const loadJs = (src) => new Promise((resolve, reject) => {
          const s = document.createElement('script');
          s.src = src;
          s.async = false;
          s.onload = () => resolve();
          s.onerror = () => reject(new Error(`加载终端组件失败: ${src}`));
          document.head.appendChild(s);
        });

        xtermLoadPromise = (async () => {
          await loadCss(`${ASSETS}/xterm.css`);
          if (!window.Terminal) await loadJs(`${ASSETS}/xterm.js`);
          if (!window.FitAddon?.FitAddon) await loadJs(`${ASSETS}/addon-fit.js`);
          if (!window.Terminal || !window.FitAddon?.FitAddon) {
            throw new Error('xterm.js 初始化失败');
          }
          return { Terminal: window.Terminal, FitAddon: window.FitAddon.FitAddon };
        })().catch((err) => {
          xtermLoadPromise = null;
          throw err;
        });
        return xtermLoadPromise;
      }

      function isDarkThemeActive() {
        if (typeof document === 'undefined') return false;
        return Boolean(
          document.body?.hasAttribute('data-ds-dark-theme')
          || document.documentElement?.getAttribute('data-ds-theme-source') === 'dark'
        );
      }

      function xtermThemeFor(dark) {
        if (dark) {
          return {
            background: '#141518',
            foreground: '#e4e4e7',
            cursor: '#60a5fa',
            cursorAccent: '#141518',
            selectionBackground: 'rgba(96, 165, 250, 0.28)',
            black: '#27272a',
            red: '#f87171',
            green: '#4ade80',
            yellow: '#facc15',
            blue: '#60a5fa',
            magenta: '#c084fc',
            cyan: '#22d3ee',
            white: '#e4e4e7',
            brightBlack: '#71717a',
            brightRed: '#fca5a5',
            brightGreen: '#86efac',
            brightYellow: '#fde047',
            brightBlue: '#93c5fd',
            brightMagenta: '#d8b4fe',
            brightCyan: '#67e8f9',
            brightWhite: '#fafafa',
          };
        }
        return {
          background: '#fafafa',
          foreground: '#1f2329',
          cursor: '#2563eb',
          cursorAccent: '#fafafa',
          selectionBackground: 'rgba(37, 99, 235, 0.18)',
          black: '#1f2329',
          red: '#dc2626',
          green: '#16a34a',
          yellow: '#ca8a04',
          blue: '#2563eb',
          magenta: '#9333ea',
          cyan: '#0891b2',
          white: '#e2e8f0',
          brightBlack: '#64748b',
          brightRed: '#ef4444',
          brightGreen: '#22c55e',
          brightYellow: '#eab308',
          brightBlue: '#3b82f6',
          brightMagenta: '#a855f7',
          brightCyan: '#06b6d4',
          brightWhite: '#ffffff',
        };
      }

      /** Build the unified ordered list of left-bar items (apps + terminals + plugin buttons). */
      function getLeftItems(cfg) {
        const apps = Array.isArray(cfg?.apps) ? cfg.apps : [];
        const actions = Array.isArray(cfg?.actions) ? cfg.actions : [];
        const appById = new Map(apps.map((a) => [a.id, a]));
        const actionById = new Map(actions.map((a) => [a.id, a]));
        const out = [];
        const seen = new Set();
        const rawOrder = Array.isArray(cfg?.leftOrder) ? cfg.leftOrder : [];
        for (const rawRef of rawOrder) {
          const ref = String(rawRef || '').trim();
          if (!ref || seen.has(ref)) continue;
          if (ref.startsWith('app:')) {
            const item = appById.get(ref.slice(4));
            if (item) {
              seen.add(ref);
              out.push({ ref, kind: 'app', item });
            }
          } else if (ref.startsWith('action:')) {
            const item = actionById.get(ref.slice(7));
            if (item) {
              seen.add(ref);
              out.push({ ref, kind: 'action', item });
            }
          }
        }
        for (const a of apps) {
          const ref = `app:${a.id}`;
          if (!seen.has(ref)) {
            seen.add(ref);
            out.push({ ref, kind: 'app', item: a });
          }
        }
        for (const a of actions) {
          const ref = `action:${a.id}`;
          if (!seen.has(ref)) {
            seen.add(ref);
            out.push({ ref, kind: 'action', item: a });
          }
        }
        return out;
      }
      function injectStyles() {
        if (typeof document === 'undefined') return;
        if (document.getElementById(STYLE_ID)) return;
        const style = document.createElement('style');
        style.id = STYLE_ID;
        style.textContent = `
          :root {
            --dockbar-bg: var(--dsw-alias-bg-base, #ffffff);
            --dockbar-surface: var(--dsw-alias-bg-layer-1, rgba(15, 23, 42, 0.045));
            --dockbar-surface-hover: rgba(15, 23, 42, 0.08);
            --dockbar-surface-active: rgba(37, 99, 235, 0.11);
            --dockbar-border: var(--dsw-alias-border-l3, rgba(15, 23, 42, 0.09));
            --dockbar-fg: var(--dsw-alias-label-primary, #1f2329);
            --dockbar-muted: var(--dsw-alias-label-secondary, #64748b);
            --dockbar-accent: #2563eb;
            --dockbar-green: #16a34a;
            --dockbar-amber: #d97706;
            --dockbar-amber-bg: rgba(217, 119, 6, 0.12);
            --dockbar-blue-bg: rgba(37, 99, 235, 0.1);
            --dockbar-violet: #7c3aed;
            --dockbar-violet-bg: rgba(124, 58, 237, 0.11);
            --dockbar-popover-bg: rgba(255, 255, 255, 0.96);
            --dockbar-shadow: 0 12px 36px rgba(15, 23, 42, 0.14), 0 1px 3px rgba(15, 23, 42, 0.08);
          }
          body[data-ds-dark-theme],
          html[data-ds-theme-source="dark"] {
            --dockbar-bg: var(--dsw-alias-bg-base, #161618);
            --dockbar-surface: var(--dsw-alias-bg-layer-1, rgba(255, 255, 255, 0.06));
            --dockbar-surface-hover: rgba(255, 255, 255, 0.11);
            --dockbar-surface-active: rgba(96, 165, 250, 0.18);
            --dockbar-border: var(--dsw-alias-border-l3, rgba(255, 255, 255, 0.1));
            --dockbar-fg: var(--dsw-alias-label-primary, #f4f4f5);
            --dockbar-muted: var(--dsw-alias-label-secondary, #a1a1aa);
            --dockbar-accent: #60a5fa;
            --dockbar-green: #22c55e;
            --dockbar-amber: #fbbf24;
            --dockbar-amber-bg: rgba(251, 191, 36, 0.16);
            --dockbar-blue-bg: rgba(96, 165, 250, 0.16);
            --dockbar-violet: #a78bfa;
            --dockbar-violet-bg: rgba(167, 139, 250, 0.16);
            --dockbar-popover-bg: rgba(28, 28, 31, 0.96);
            --dockbar-shadow: 0 16px 44px rgba(0, 0, 0, 0.48), 0 0 0 1px rgba(255, 255, 255, 0.08);
          }

          .dockbar-bar {
            height: ${DOCK_HEIGHT}px;
            width: 100%;
            box-sizing: border-box;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            padding: 0 10px;
            background: var(--dockbar-bg);
            border-top: 0.5px solid var(--dockbar-border);
            color: var(--dockbar-fg);
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
            font-size: 12px;
            user-select: none;
            position: relative;
            z-index: 45;
            -webkit-app-region: no-drag;
          }
          .dockbar-left,
          .dockbar-center,
          .dockbar-right {
            display: flex;
            align-items: center;
            gap: 4px;
            min-width: 0;
          }
          .dockbar-left {
            flex: 0 1 auto;
            max-width: 72%;
            overflow: hidden;
          }
          .dockbar-apps-scroll,
          .dockbar-tray-scroll {
            display: flex;
            align-items: center;
            gap: 4px;
            min-width: 0;
            overflow-x: auto;
            overscroll-behavior-x: contain;
            scroll-behavior: auto;
            scrollbar-width: none;
          }
          .dockbar-apps-scroll::-webkit-scrollbar,
          .dockbar-tray-scroll::-webkit-scrollbar { display: none; }
          .dockbar-center {
            flex: 1 1 64px;
            min-width: 0;
            justify-content: flex-start;
            overflow: hidden;
            gap: 5px;
            padding-left: 2px;
          }
          .dockbar-right {
            flex: 0 1 auto;
            max-width: 36%;
            gap: 5px;
          }
          .dockbar-right [data-dockbar-bell="1"] {
            flex-shrink: 0;
          }
          .dockbar-draggable {
            position: relative;
          }
          .dockbar-draggable.is-dragging {
            opacity: 0.42;
          }
          .dockbar-draggable.is-drag-before::before,
          .dockbar-draggable.is-drag-after::after {
            content: '';
            position: absolute;
            top: 4px;
            bottom: 4px;
            width: 2px;
            border-radius: 2px;
            background: var(--dockbar-accent);
            pointer-events: none;
          }
          .dockbar-draggable.is-drag-before::before { left: -2px; }
          .dockbar-draggable.is-drag-after::after { right: -2px; }

          .dockbar-divider {
            width: 1px;
            height: 16px;
            background: var(--dockbar-border);
            margin: 0 2px;
            flex-shrink: 0;
          }

          .dockbar-app {
            position: relative;
            display: inline-flex;
            align-items: center;
            gap: 6px;
            height: 26px;
            padding: 0 9px;
            border: 0.5px solid transparent;
            border-radius: 7px;
            background: transparent;
            color: var(--dockbar-muted);
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
            transition: background 140ms ease, color 140ms ease, border-color 140ms ease;
            flex-shrink: 0;
            white-space: nowrap;
            outline: none;
          }
          .dockbar-app:hover {
            background: var(--dockbar-surface-hover);
            color: var(--dockbar-fg);
          }
          .dockbar-app.is-active {
            background: var(--dockbar-surface-active);
            color: var(--dockbar-accent);
            border-color: color-mix(in srgb, var(--dockbar-accent) 24%, transparent);
            font-weight: 600;
          }
          .dockbar-app-icon {
            width: 15px;
            height: 15px;
            border-radius: 4px;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 10px;
            font-weight: 700;
            flex-shrink: 0;
            overflow: hidden;
          }
          .dockbar-app-icon img {
            width: 15px;
            height: 15px;
            object-fit: contain;
            display: block;
          }
          .dockbar-app-label {
            max-width: 112px;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .dockbar-run-pill {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 15px;
            height: 15px;
            padding: 0 4px;
            border-radius: 999px;
            background: var(--dockbar-green);
            color: #fff;
            font-size: 10px;
            font-weight: 700;
            line-height: 1;
            animation: dockbarPulse 2.4s ease-in-out infinite;
          }
          .dockbar-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            flex-shrink: 0;
          }
          .dockbar-dot.is-amber { background: var(--dockbar-amber); }
          .dockbar-dot.is-violet { background: var(--dockbar-violet); }
          .dockbar-dot.is-green {
            background: var(--dockbar-green);
            animation: dockbarPulse 2.4s ease-in-out infinite;
          }

          .dockbar-icon-btn {
            position: relative;
            width: 26px;
            height: 26px;
            border: none;
            border-radius: 7px;
            background: transparent;
            color: var(--dockbar-muted);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background 140ms ease, color 140ms ease;
            flex-shrink: 0;
            outline: none;
          }
          .dockbar-icon-btn:hover {
            background: var(--dockbar-surface-hover);
            color: var(--dockbar-fg);
          }
          .dockbar-icon-btn.is-active {
            background: var(--dockbar-surface-active);
            color: var(--dockbar-accent);
          }
          .dockbar-bell-badge {
            position: absolute;
            top: 2px;
            right: 2px;
            min-width: 13px;
            height: 13px;
            padding: 0 3px;
            border-radius: 999px;
            background: #ef4444;
            color: #fff;
            font-size: 9px;
            font-weight: 700;
            line-height: 13px;
            text-align: center;
            box-shadow: 0 0 0 1.5px var(--dockbar-bg);
          }

          .dockbar-attn-pill {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            height: 24px;
            max-width: 210px;
            padding: 0 8px;
            border-radius: 999px;
            border: 0.5px solid transparent;
            font-size: 11.5px;
            cursor: pointer;
            transition: filter 120ms ease, transform 120ms ease, background 120ms ease;
            flex-shrink: 1;
            min-width: 0;
          }
          .dockbar-attn-pill:hover {
            filter: brightness(0.96);
          }
          .dockbar-attn-pill.kind-pending {
            background: var(--dockbar-amber-bg);
            color: var(--dockbar-amber);
            border-color: color-mix(in srgb, var(--dockbar-amber) 28%, transparent);
          }
          .dockbar-attn-pill.kind-completed {
            background: var(--dockbar-blue-bg);
            color: var(--dockbar-accent);
            border-color: color-mix(in srgb, var(--dockbar-accent) 22%, transparent);
          }
          .dockbar-attn-pill.kind-local-completed,
          .dockbar-attn-pill.kind-terminal-completed {
            background: var(--dockbar-violet-bg);
            color: var(--dockbar-violet);
            border-color: color-mix(in srgb, var(--dockbar-violet) 24%, transparent);
          }
          .dockbar-attn-badge {
            font-weight: 600;
            flex-shrink: 0;
          }
          .dockbar-attn-title {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
            color: var(--dockbar-fg);
            opacity: 0.9;
          }
          .dockbar-attn-close {
            width: 14px;
            height: 14px;
            border: none;
            border-radius: 50%;
            background: transparent;
            color: inherit;
            opacity: 0.55;
            display: inline-flex;
            align-items: center;
            justify-content: center;
            font-size: 11px;
            cursor: pointer;
            padding: 0;
            flex-shrink: 0;
          }
          .dockbar-attn-close:hover {
            opacity: 1;
            background: rgba(0, 0, 0, 0.08);
          }

          .dockbar-telemetry {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            height: 22px;
            padding: 0 7px;
            border-radius: 6px;
            background: var(--dockbar-surface);
            color: var(--dockbar-muted);
            font-size: 11px;
            font-variant-numeric: tabular-nums;
            white-space: nowrap;
          }
          .dockbar-telemetry.is-warn {
            background: var(--dockbar-amber-bg);
            color: var(--dockbar-amber);
          }

          /* CRITICAL for Electron hiddenInset titlebar:
             Electron computes -webkit-app-region:drag by geometry + document order, NOT z-index.
             Target only DSH's actual drag-strip elements (avoiding O(N) "#root *" recalcs) and
             pair with pulseWindowDragRecall() to work around macOS electron#32341 stale drag cache. */
          html[data-dockbar-stage-active="1"] #root [data-window-drag],
          html[data-dockbar-stage-active="1"] #root [data-window-drag-controls],
          html[data-dockbar-stage-active="1"] #root .frame::before {
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }

          /* Multi-App Stage Overlay (covers viewport above 38px dock).
             Keep exact viewport bounds + overflow:clip instead of display:none or -99999px jumps:
             - Active pane stays at transform:none (zero pointer/wheel coordinate offset)
             - Inactive panes & hidden stage translate off-edge (100%) inside overflow:clip so ZERO
               hidden <webview> OOPIF surfaces overlap [0, W] in Chromium Viz hit-testing, while every
               mounted <webview>/<iframe>/xterm preserves its exact invariant (W x (H - 40)) size! */
          .dockbar-stage-root {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: ${DOCK_HEIGHT}px;
            z-index: 50;
            background: var(--dockbar-bg);
            overflow: clip;
            pointer-events: auto;
            visibility: visible;
            -webkit-app-region: no-drag;
            app-region: no-drag;
          }
          /* When returning to 工作台: keep exact viewport frame clipped, reset app-region to initial
             so body>:not(#root) never blocks 工作台's own titlebar drag, and slide panes off-edge. */
          .dockbar-stage-root.is-hidden {
            visibility: hidden;
            pointer-events: none;
            z-index: -1;
            -webkit-app-region: initial !important;
            app-region: initial !important;
          }
          .dockbar-stage-root.is-hidden * {
            -webkit-app-region: initial !important;
            app-region: initial !important;
          }
          .dockbar-stage-bar {
            position: absolute;
            top: 0;
            left: 0;
            right: 0;
            height: 40px;
            z-index: 4;
            display: grid;
            grid-template-columns: minmax(96px, 1fr) minmax(200px, 460px) minmax(96px, 1fr);
            align-items: center;
            gap: 10px;
            padding: 0 12px;
            background: var(--dockbar-bg);
            border-bottom: 0.5px solid var(--dockbar-border);
            -webkit-app-region: drag;
          }
          html[data-platform="darwin"]:not([data-fullscreen]) .dockbar-stage-bar {
            padding-left: 84px;
          }
          html[data-windows-titlebar] .dockbar-stage-bar {
            padding-right: 146px;
          }
          .dockbar-stage-bar button,
          .dockbar-stage-bar input,
          .dockbar-stage-bar form,
          .dockbar-stage-bar .dockbar-stage-left,
          .dockbar-stage-bar .dockbar-stage-right,
          .dockbar-stage-bar .dockbar-stage-url-wrap,
          .dockbar-stage-bar .dockbar-stage-action-group {
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }
          .dockbar-stage-left {
            display: flex;
            align-items: center;
            gap: 2px;
            min-width: 0;
          }
          .dockbar-stage-right {
            display: flex;
            align-items: center;
            justify-content: flex-end;
            gap: 4px;
            min-width: 0;
          }
          .dockbar-stage-url-form {
            width: 100%;
            min-width: 0;
            display: flex;
            align-items: center;
            justify-content: center;
          }
          .dockbar-stage-url-wrap {
            width: 100%;
            height: 26px;
            display: flex;
            align-items: center;
            gap: 6px;
            padding: 0 10px;
            border-radius: 999px;
            border: 0.5px solid transparent;
            background: var(--dockbar-surface);
            transition: border-color 160ms ease, background 160ms ease, box-shadow 160ms ease;
          }
          .dockbar-stage-url-wrap:hover {
            background: var(--dockbar-surface-hover);
          }
          .dockbar-stage-url-wrap:focus-within {
            border-color: color-mix(in srgb, var(--dockbar-accent) 55%, transparent);
            background: var(--dockbar-bg);
            box-shadow: 0 0 0 2.5px color-mix(in srgb, var(--dockbar-accent) 12%, transparent);
          }
          .dockbar-stage-url-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            flex-shrink: 0;
            background: var(--dockbar-muted);
            opacity: 0.45;
          }
          .dockbar-stage-url-dot.is-local {
            background: var(--dockbar-green);
            opacity: 0.9;
            box-shadow: 0 0 0 2px color-mix(in srgb, var(--dockbar-green) 18%, transparent);
          }
          .dockbar-stage-url-input {
            width: 100%;
            height: 100%;
            padding: 0;
            border: none;
            background: transparent;
            color: var(--dockbar-muted);
            font-size: 11.5px;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", system-ui, sans-serif;
            text-align: center;
            outline: none;
            overflow: hidden;
            text-overflow: ellipsis;
          }
          .dockbar-stage-url-input:focus {
            color: var(--dockbar-fg);
            text-align: left;
          }
          .dockbar-stage-nav-btn {
            width: 26px;
            height: 26px;
            border: none;
            border-radius: 7px;
            background: transparent;
            color: var(--dockbar-muted);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            transition: background 140ms ease, color 140ms ease, opacity 140ms ease;
            flex-shrink: 0;
          }
          .dockbar-stage-nav-btn:hover:not(:disabled) {
            background: var(--dockbar-surface-hover);
            color: var(--dockbar-fg);
          }
          .dockbar-stage-nav-btn:disabled {
            opacity: 0.3;
            cursor: default;
          }
          .dockbar-stage-action-group {
            display: inline-flex;
            align-items: center;
            gap: 2px;
            padding: 2px;
            border-radius: 9px;
            background: var(--dockbar-surface);
            border: 0.5px solid var(--dockbar-border);
          }
          .dockbar-stage-action-btn {
            height: 24px;
            padding: 0 8px;
            border: none;
            border-radius: 7px;
            background: transparent;
            color: var(--dockbar-muted);
            font-size: 11.5px;
            font-weight: 500;
            display: inline-flex;
            align-items: center;
            gap: 5px;
            cursor: pointer;
            transition: background 140ms ease, color 140ms ease, opacity 140ms ease;
            white-space: nowrap;
          }
          .dockbar-stage-action-btn.is-icon-only {
            width: 24px;
            padding: 0;
            justify-content: center;
          }
          .dockbar-stage-action-btn:hover:not(:disabled) {
            background: var(--dockbar-bg);
            color: var(--dockbar-fg);
            box-shadow: 0 1px 2px rgba(15, 23, 42, 0.06);
          }
          .dockbar-stage-action-btn:disabled {
            opacity: 0.55;
            cursor: default;
          }
          .dockbar-stage-action-sep {
            width: 0.5px;
            height: 13px;
            background: var(--dockbar-border);
            margin: 0 1px;
          }
          .dockbar-spin {
            animation: dockbarSpin 0.85s linear infinite;
          }
          @keyframes dockbarSpin {
            from { transform: rotate(0deg); }
            to { transform: rotate(360deg); }
          }
          .dockbar-toast {
            position: fixed;
            right: 14px;
            bottom: ${DOCK_HEIGHT + 12}px;
            z-index: 80;
            max-width: 340px;
            padding: 8px 13px;
            border-radius: 10px;
            background: var(--dockbar-popover-bg);
            backdrop-filter: blur(16px);
            -webkit-backdrop-filter: blur(16px);
            border: 0.5px solid var(--dockbar-border);
            box-shadow: var(--dockbar-shadow);
            color: var(--dockbar-fg);
            font-size: 12px;
            display: flex;
            align-items: center;
            gap: 7px;
            pointer-events: auto;
            animation: dockbarToastIn 180ms cubic-bezier(0.16, 1, 0.3, 1);
          }
          .dockbar-toast.is-error {
            border-color: rgba(239, 68, 68, 0.32);
            color: #dc2626;
          }
          @keyframes dockbarToastIn {
            from { opacity: 0; transform: translateY(6px); }
            to { opacity: 1; transform: translateY(0); }
          }
          .dockbar-stage-progress {
            position: absolute;
            left: 0;
            right: 0;
            bottom: 0;
            height: 1.5px;
            background: linear-gradient(90deg, transparent, var(--dockbar-accent), transparent);
            animation: dockbarLoad 1.2s ease-in-out infinite;
          }
          /* Constant invariant height (top: 40px -> bottom: 0) even when stage bar unmounts on hide:
             eliminates the ±40px viewport resize that previously reset SPA scroll & layout state. */
          .dockbar-stage-body {
            position: absolute;
            top: 40px;
            left: 0;
            right: 0;
            bottom: 0;
            overflow: clip;
            background: var(--dockbar-bg);
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }
          .dockbar-stage-pane {
            position: absolute;
            inset: 0;
            width: 100%;
            height: 100%;
            display: flex;
            flex-direction: column;
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }
          .dockbar-stage-pane.is-bg,
          .dockbar-stage-root.is-hidden .dockbar-stage-pane {
            transform: translate3d(100%, 0, 0);
            visibility: hidden;
            pointer-events: none;
            z-index: 0;
          }
          .dockbar-stage-root:not(.is-hidden) .dockbar-stage-pane.is-fg {
            transform: none;
            visibility: visible;
            pointer-events: auto;
            z-index: 2;
          }
          .dockbar-stage-frame,
          .dockbar-stage-pane webview {
            width: 100%;
            height: 100%;
            border: none;
            flex: 1 1 auto;
            display: flex;
            background: #fff;
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }
          .dockbar-term-host {
            width: 100%;
            height: 100%;
            padding: 10px 12px 6px;
            box-sizing: border-box;
            background: #fafafa;
            overflow: hidden;
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }
          body[data-ds-dark-theme] .dockbar-term-host,
          html[data-ds-theme-source="dark"] .dockbar-term-host {
            background: #141518;
          }
          .dockbar-term-host .xterm {
            height: 100%;
          }
          .dockbar-term-pill {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            height: 24px;
            padding: 0 10px;
            border-radius: 999px;
            background: var(--dockbar-surface);
            color: var(--dockbar-muted);
            font-size: 11.5px;
            font-family: ui-monospace, SFMono-Regular, "SF Mono", Menlo, monospace;
            max-width: 100%;
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .dockbar-term-status {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            font-size: 11.5px;
            font-weight: 500;
            color: var(--dockbar-muted);
            padding-left: 4px;
            white-space: nowrap;
          }
          .dockbar-stage-url-dot.is-offline {
            background: #ef4444;
            opacity: 0.85;
          }

          /* Right Data Widgets & Unified Left Plugin Buttons */
          .dockbar-tray-sep {
            width: 1px;
            height: 14px;
            background: var(--dockbar-border);
            margin: 0 2px;
            flex-shrink: 0;
          }
          .dockbar-widget-pill {
            display: inline-flex;
            align-items: center;
            gap: 5px;
            height: 24px;
            padding: 0 8px;
            border-radius: 7px;
            border: 0.5px solid var(--dockbar-border);
            background: var(--dockbar-surface);
            color: var(--dockbar-fg);
            font-size: 11px;
            font-weight: 500;
            font-variant-numeric: tabular-nums;
            cursor: pointer;
            max-width: 190px;
            transition: background 120ms ease, border-color 120ms ease, transform 100ms ease;
            flex-shrink: 0;
          }
          .dockbar-widget-pill:hover {
            background: var(--dockbar-surface-hover);
            border-color: color-mix(in srgb, var(--dockbar-fg) 18%, transparent);
          }
          .dockbar-widget-pill:active { transform: scale(0.97); }
          .dockbar-widget-pill.tone-warn {
            border-color: color-mix(in srgb, var(--dockbar-amber) 35%, transparent);
            background: var(--dockbar-amber-bg);
            color: var(--dockbar-amber);
          }
          .dockbar-widget-pill.tone-error {
            border-color: rgba(239, 68, 68, 0.35);
            background: rgba(239, 68, 68, 0.11);
            color: #ef4444;
          }
          .dockbar-widget-pill.tone-info {
            border-color: color-mix(in srgb, var(--dockbar-accent) 26%, transparent);
            background: var(--dockbar-blue-bg);
            color: var(--dockbar-accent);
          }
          .dockbar-widget-dot {
            width: 5.5px;
            height: 5.5px;
            border-radius: 50%;
            flex-shrink: 0;
            background: var(--dockbar-muted);
            opacity: 0.6;
          }
          .dockbar-widget-dot.tone-ok { background: var(--dockbar-green); opacity: 1; }
          .dockbar-widget-dot.tone-info { background: var(--dockbar-accent); opacity: 1; }
          .dockbar-widget-dot.tone-warn { background: var(--dockbar-amber); opacity: 1; }
          .dockbar-widget-dot.tone-error { background: #ef4444; opacity: 1; }
          .dockbar-widget-text {
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }

          .dockbar-action-btn {
            display: inline-flex;
            align-items: center;
            gap: 5.5px;
            height: 26px;
            padding: 0 9px;
            border-radius: 7px;
            border: 0.5px solid transparent;
            background: transparent;
            color: var(--dockbar-muted);
            font-size: 12px;
            font-weight: 500;
            cursor: pointer;
            transition: background 140ms ease, color 140ms ease, border-color 140ms ease, transform 100ms ease;
            flex-shrink: 0;
            white-space: nowrap;
            outline: none;
          }
          .dockbar-action-btn:hover {
            background: var(--dockbar-surface-hover);
            color: var(--dockbar-fg);
          }
          .dockbar-action-btn:active { transform: scale(0.96); }
          .dockbar-action-btn.is-active {
            background: var(--dockbar-surface-active);
            color: var(--dockbar-accent);
            border-color: color-mix(in srgb, var(--dockbar-accent) 28%, transparent);
          }
          .dockbar-action-switch-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            flex-shrink: 0;
            border: 1.5px solid var(--dockbar-muted);
            opacity: 0.65;
            box-sizing: border-box;
            transition: background 140ms ease, border-color 140ms ease, box-shadow 140ms ease, opacity 140ms ease;
          }
          .dockbar-action-btn.is-active .dockbar-action-switch-dot {
            background: #22c55e;
            border-color: #22c55e;
            opacity: 1;
            box-shadow: 0 0 0 2px rgba(34, 197, 94, 0.22);
          }
          .dockbar-action-caret {
            display: inline-flex;
            align-items: center;
            opacity: 0.55;
            transition: transform 150ms cubic-bezier(0.16, 1, 0.3, 1), opacity 140ms ease;
          }
          .dockbar-action-btn.is-active .dockbar-action-caret {
            transform: rotate(180deg);
            opacity: 0.95;
          }

          /* Floating Action Panel Popover (anchored above bottom bar button) */
          .dockbar-panel-popover {
            position: fixed;
            bottom: calc(var(--dockbar-h) + 10px);
            z-index: 66;
            display: flex;
            flex-direction: column;
            border-radius: 13px;
            border: 0.5px solid var(--dockbar-border);
            background: var(--dockbar-popover-bg);
            color: var(--dockbar-fg);
            box-shadow: 0 20px 48px rgba(0, 0, 0, 0.24), 0 4px 12px rgba(0, 0, 0, 0.1);
            overflow: hidden;
            pointer-events: auto;
            backdrop-filter: saturate(180%) blur(20px);
            -webkit-backdrop-filter: saturate(180%) blur(20px);
            animation: dockbar-pop-in 140ms cubic-bezier(0.16, 1, 0.3, 1);
          }
          @keyframes dockbar-pop-in {
            from { opacity: 0; transform: translateY(6px) scale(0.985); }
            to { opacity: 1; transform: translateY(0) scale(1); }
          }
          .dockbar-panel-popover-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            height: 36px;
            padding: 0 10px 0 12px;
            border-bottom: 0.5px solid var(--dockbar-border);
            background: var(--dockbar-surface);
            flex-shrink: 0;
          }
          .dockbar-panel-popover-title {
            font-size: 12.5px;
            font-weight: 600;
            color: var(--dockbar-fg);
            overflow: hidden;
            text-overflow: ellipsis;
            white-space: nowrap;
          }
          .dockbar-panel-popover-actions {
            display: inline-flex;
            align-items: center;
            gap: 4px;
            flex-shrink: 0;
          }
          .dockbar-panel-popover-body {
            position: relative;
            flex: 1 1 auto;
            min-height: 0;
            overflow: auto;
            background: var(--dockbar-bg);
          }
          .dockbar-panel-popover-body.is-web {
            overflow: hidden;
            display: flex;
          }
          .dockbar-panel-popover-frame {
            width: 100%;
            height: 100%;
            border: 0;
            background: transparent;
            flex: 1 1 auto;
          }
          .dockbar-panel-kv {
            padding: 10px 12px;
            display: flex;
            flex-direction: column;
            gap: 6px;
            font-size: 12px;
          }
          .dockbar-panel-kv-row {
            display: flex;
            align-items: flex-start;
            justify-content: space-between;
            gap: 12px;
            padding: 6px 8px;
            border-radius: 8px;
            background: var(--dockbar-surface);
            border: 0.5px solid var(--dockbar-border);
          }
          .dockbar-panel-kv-key {
            color: var(--dockbar-muted);
            font-weight: 500;
            flex-shrink: 0;
            max-width: 44%;
            word-break: break-word;
          }
          .dockbar-panel-kv-val {
            color: var(--dockbar-fg);
            text-align: right;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 11.5px;
            word-break: break-all;
            white-space: pre-wrap;
          }
          .dockbar-panel-pre {
            margin: 0;
            padding: 12px;
            font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
            font-size: 11.5px;
            line-height: 1.5;
            white-space: pre-wrap;
            word-break: break-word;
            color: var(--dockbar-fg);
          }
          .dockbar-panel-empty {
            padding: 20px 14px;
            text-align: center;
            font-size: 12px;
            color: var(--dockbar-muted);
          }
          .dockbar-chip-tag {
            display: inline-block;
            margin-left: 4px;
            padding: 0 4px;
            border-radius: 4px;
            font-size: 9.5px;
            font-weight: 600;
            line-height: 14px;
            vertical-align: middle;
            background: color-mix(in srgb, var(--dockbar-muted) 14%, transparent);
            color: var(--dockbar-muted);
          }
          .dockbar-chip-tag.is-toggle {
            background: rgba(34, 197, 94, 0.14);
            color: #16a34a;
          }
          .dockbar-chip-tag.is-panel {
            background: color-mix(in srgb, var(--dockbar-accent) 14%, transparent);
            color: var(--dockbar-accent);
          }
          .dockbar-chip-tag.is-popover {
            background: rgba(139, 92, 246, 0.14);
            color: #7c3aed;
          }

          /* Unified 5-Tab Segmented Control inside Add Modal */
          .dockbar-seg-tabs {
            display: grid;
            grid-template-columns: repeat(5, minmax(0, 1fr));
            gap: 3px;
            padding: 3px;
            border-radius: 10px;
            background: var(--dockbar-surface);
            border: 0.5px solid var(--dockbar-border);
            margin-bottom: 12px;
          }
          .dockbar-seg-tab {
            height: 28px;
            border: none;
            border-radius: 7px;
            background: transparent;
            color: var(--dockbar-muted);
            font-size: 11.5px;
            font-weight: 500;
            cursor: pointer;
            transition: background 130ms ease, color 130ms ease, box-shadow 130ms ease;
            white-space: nowrap;
          }
          .dockbar-seg-tab:hover {
            color: var(--dockbar-fg);
          }
          .dockbar-seg-tab.is-active {
            background: var(--dockbar-bg);
            color: var(--dockbar-fg);
            font-weight: 600;
            box-shadow: 0 1px 3px rgba(15, 23, 42, 0.1), 0 0 0 0.5px var(--dockbar-border);
          }
          .dockbar-modal-grid {
            display: grid;
            grid-template-columns: 1fr 1fr;
            gap: 10px;
          }

          .dockbar-stage-error {
            position: absolute;
            inset: 0;
            display: flex;
            flex-direction: column;
            align-items: center;
            justify-content: center;
            gap: 10px;
            background: var(--dockbar-bg);
            color: var(--dockbar-fg);
            padding: 24px;
            text-align: center;
          }
          .dockbar-stage-chip-btn {
            height: 26px;
            padding: 0 9px;
            border-radius: 7px;
            border: 0.5px solid var(--dockbar-border);
            background: var(--dockbar-surface);
            color: var(--dockbar-fg);
            font-size: 11.5px;
            font-weight: 500;
            cursor: pointer;
            display: inline-flex;
            align-items: center;
            gap: 4px;
            white-space: nowrap;
          }
          .dockbar-stage-chip-btn:hover {
            background: var(--dockbar-surface-hover);
          }
          .dockbar-stage-chip-btn.is-primary {
            background: var(--dockbar-accent);
            border-color: transparent;
            color: #fff;
          }

          /* Floating Popover & Modal */
          .dockbar-backdrop {
            position: fixed;
            inset: 0;
            z-index: 75;
            background: rgba(15, 23, 42, 0.24);
            backdrop-filter: blur(4px);
            display: flex;
            align-items: center;
            justify-content: center;
            pointer-events: auto;
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }
          .dockbar-modal {
            width: 420px;
            max-width: calc(100vw - 32px);
            background: var(--dockbar-popover-bg);
            border: 0.5px solid var(--dockbar-border);
            border-radius: 14px;
            box-shadow: var(--dockbar-shadow);
            padding: 18px 20px;
            color: var(--dockbar-fg);
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
          }
          .dockbar-modal h3 {
            margin: 0 0 12px;
            font-size: 15px;
            font-weight: 600;
          }
          .dockbar-field {
            display: flex;
            flex-direction: column;
            gap: 5px;
            margin-bottom: 12px;
          }
          .dockbar-field label {
            font-size: 11.5px;
            color: var(--dockbar-muted);
            font-weight: 500;
          }
          .dockbar-field input,
          .dockbar-field select {
            height: 34px;
            padding: 0 10px;
            border-radius: 8px;
            border: 0.5px solid var(--dockbar-border);
            background: var(--dockbar-surface);
            color: var(--dockbar-fg);
            font-size: 12.5px;
            outline: none;
          }
          .dockbar-field input:focus,
          .dockbar-field select:focus {
            border-color: var(--dockbar-accent);
            background: var(--dockbar-bg);
          }
          .dockbar-presets {
            display: flex;
            flex-wrap: wrap;
            gap: 6px;
            margin-bottom: 12px;
          }
          .dockbar-modal-foot {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            margin-top: 14px;
          }

          .dockbar-dismiss-mask {
            position: fixed;
            top: 0;
            left: 0;
            right: 0;
            bottom: ${DOCK_HEIGHT}px;
            z-index: 60;
            background: transparent;
            pointer-events: auto;
            -webkit-app-region: no-drag !important;
            app-region: no-drag !important;
          }

          .dockbar-popover {
            position: fixed;
            right: 12px;
            bottom: ${DOCK_HEIGHT + 10}px;
            width: 376px;
            max-width: calc(100vw - 24px);
            max-height: min(560px, calc(100vh - 80px));
            display: flex;
            flex-direction: column;
            background: var(--dockbar-popover-bg);
            backdrop-filter: blur(20px);
            border: 0.5px solid var(--dockbar-border);
            border-radius: 14px;
            box-shadow: var(--dockbar-shadow);
            color: var(--dockbar-fg);
            z-index: 65;
            pointer-events: auto;
            overflow: hidden;
            font-family: -apple-system, BlinkMacSystemFont, "SF Pro Text", "Segoe UI", system-ui, sans-serif;
          }
          .dockbar-pop-head {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            padding: 11px 13px 10px;
            border-bottom: 0.5px solid var(--dockbar-border);
          }
          .dockbar-pop-title-wrap {
            display: inline-flex;
            align-items: center;
            gap: 6px;
            min-width: 0;
          }
          .dockbar-pop-title {
            font-size: 13px;
            font-weight: 600;
            letter-spacing: -0.01em;
          }
          .dockbar-pop-count {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            min-width: 18px;
            height: 16px;
            padding: 0 5px;
            border-radius: 999px;
            font-size: 10.5px;
            font-weight: 600;
            background: var(--dockbar-blue-bg);
            color: var(--dockbar-accent);
          }
          .dockbar-pop-head-actions {
            display: inline-flex;
            align-items: center;
            gap: 4px;
          }
          .dockbar-pop-icon-btn {
            display: inline-flex;
            align-items: center;
            justify-content: center;
            width: 26px;
            height: 24px;
            border: 0.5px solid transparent;
            border-radius: 7px;
            background: transparent;
            color: var(--dockbar-muted);
            cursor: pointer;
            transition: background 120ms ease, color 120ms ease, border-color 120ms ease;
          }
          .dockbar-pop-icon-btn:hover {
            background: var(--dockbar-surface-hover);
            color: var(--dockbar-fg);
          }
          .dockbar-pop-icon-btn.is-active {
            background: var(--dockbar-blue-bg);
            color: var(--dockbar-accent);
            border-color: color-mix(in srgb, var(--dockbar-accent) 30%, transparent);
          }
          .dockbar-pop-icon-btn.is-muted {
            color: var(--dockbar-amber);
            background: var(--dockbar-amber-bg);
          }
          .dockbar-pop-list {
            flex: 1 1 auto;
            overflow-y: auto;
            padding: 8px;
            min-height: 110px;
            max-height: 340px;
            display: flex;
            flex-direction: column;
            gap: 4px;
          }
          .dockbar-pop-section-label {
            font-size: 10.5px;
            font-weight: 600;
            color: var(--dockbar-muted);
            padding: 4px 6px 2px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            letter-spacing: 0.02em;
          }
          .dockbar-pop-empty {
            padding: 30px 16px;
            text-align: center;
            color: var(--dockbar-muted);
            font-size: 12px;
            display: flex;
            flex-direction: column;
            align-items: center;
            gap: 6px;
          }
          .dockbar-pending-card {
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 10px;
            width: 100%;
            text-align: left;
            padding: 9px 10px;
            border-radius: 10px;
            border: 0.5px solid color-mix(in srgb, var(--dockbar-amber) 34%, transparent);
            background: var(--dockbar-amber-bg);
            color: var(--dockbar-fg);
            cursor: pointer;
            transition: filter 120ms ease, transform 120ms ease;
          }
          .dockbar-pending-card:hover {
            filter: brightness(0.97);
          }
          .dockbar-pending-cta {
            flex: 0 0 auto;
            display: inline-flex;
            align-items: center;
            gap: 3px;
            height: 22px;
            padding: 0 8px;
            border-radius: 6px;
            font-size: 11px;
            font-weight: 600;
            background: var(--dockbar-amber);
            color: #fff;
          }
          .dockbar-notif-item {
            position: relative;
            display: flex;
            align-items: stretch;
            border-radius: 9px;
            transition: background 120ms ease;
          }
          .dockbar-notif-item:hover {
            background: var(--dockbar-surface-hover);
          }
          .dockbar-notif-item.is-unread {
            background: color-mix(in srgb, var(--dockbar-blue-bg) 70%, transparent);
          }
          .dockbar-notif-item.is-unread:hover {
            background: var(--dockbar-blue-bg);
          }
          .dockbar-notif-row {
            flex: 1 1 auto;
            min-width: 0;
            text-align: left;
            border: none;
            background: transparent;
            color: inherit;
            padding: 8px 10px;
            border-radius: 9px;
            cursor: pointer;
            display: flex;
            flex-direction: column;
            gap: 3px;
          }
          .dockbar-notif-meta {
            display: flex;
            align-items: center;
            gap: 6px;
            font-size: 10.5px;
            color: var(--dockbar-muted);
          }
          .dockbar-notif-src-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            flex: 0 0 auto;
          }
          .dockbar-notif-src-dot.src-dsh { background: var(--dockbar-accent); }
          .dockbar-notif-src-dot.src-local { background: #0d9488; }
          .dockbar-notif-src-dot.src-terminal { background: var(--dockbar-green); }
          .dockbar-notif-src-dot.src-other { background: var(--dockbar-muted); }
          .dockbar-notif-unread-dot {
            width: 6px;
            height: 6px;
            border-radius: 50%;
            background: var(--dockbar-accent);
            flex: 0 0 auto;
          }
          .dockbar-notif-dismiss {
            position: absolute;
            top: 6px;
            right: 6px;
            width: 20px;
            height: 20px;
            border: none;
            border-radius: 6px;
            background: var(--dockbar-bg);
            color: var(--dockbar-muted);
            display: inline-flex;
            align-items: center;
            justify-content: center;
            cursor: pointer;
            opacity: 0;
            transition: opacity 120ms ease, color 120ms ease, background 120ms ease;
          }
          .dockbar-notif-item:hover .dockbar-notif-dismiss {
            opacity: 1;
          }
          .dockbar-notif-dismiss:hover {
            color: var(--dockbar-fg);
            background: var(--dockbar-surface-hover);
          }
          .dockbar-pop-settings {
            border-top: 0.5px solid var(--dockbar-border);
            padding: 10px 13px 11px;
            display: flex;
            flex-direction: column;
            gap: 8px;
            background: color-mix(in srgb, var(--dockbar-surface) 55%, transparent);
          }
          .dockbar-pop-foot {
            border-top: 0.5px solid var(--dockbar-border);
            padding: 7px 12px;
            display: flex;
            align-items: center;
            justify-content: space-between;
            gap: 8px;
            font-size: 10.5px;
            color: var(--dockbar-muted);
            background: color-mix(in srgb, var(--dockbar-surface) 35%, transparent);
          }
          .dockbar-kbd {
            display: inline-flex;
            align-items: center;
            padding: 0 4px;
            height: 16px;
            border-radius: 4px;
            border: 0.5px solid var(--dockbar-border);
            background: var(--dockbar-bg);
            color: var(--dockbar-muted);
            font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
            font-size: 10px;
            font-weight: 500;
            line-height: 1;
          }
          .dockbar-app-kbd {
            margin-left: 2px;
            font-size: 9.5px;
            height: 15px;
            padding: 0 4px;
            opacity: 0.85;
          }
          .dockbar-toggle-row {
            display: flex;
            align-items: center;
            justify-content: space-between;
            font-size: 12px;
            color: var(--dockbar-fg);
          }
          .dockbar-switch {
            width: 32px;
            height: 18px;
            border-radius: 999px;
            border: none;
            background: var(--dockbar-surface-hover);
            position: relative;
            cursor: pointer;
            transition: background 150ms ease;
            padding: 0;
          }
          .dockbar-switch.is-on {
            background: var(--dockbar-accent);
          }
          .dockbar-switch::after {
            content: '';
            position: absolute;
            top: 2px;
            left: 2px;
            width: 14px;
            height: 14px;
            border-radius: 50%;
            background: #fff;
            transition: transform 150ms ease;
          }
          .dockbar-switch.is-on::after {
            transform: translateX(14px);
          }

          .dockbar-ctxmenu {
            position: fixed;
            min-width: 148px;
            padding: 5px;
            border-radius: 10px;
            background: var(--dockbar-popover-bg);
            backdrop-filter: blur(18px);
            border: 0.5px solid var(--dockbar-border);
            box-shadow: var(--dockbar-shadow);
            z-index: 70;
            pointer-events: auto;
            display: flex;
            flex-direction: column;
            gap: 2px;
          }
          .dockbar-ctxmenu button {
            border: none;
            background: transparent;
            color: var(--dockbar-fg);
            font-size: 12px;
            text-align: left;
            padding: 6px 10px;
            border-radius: 6px;
            cursor: pointer;
          }
          .dockbar-ctxmenu button:hover:not(:disabled) {
            background: var(--dockbar-surface-hover);
          }
          .dockbar-ctxmenu button:disabled {
            opacity: 0.36;
            cursor: default;
          }
          .dockbar-ctxmenu button.is-danger {
            color: #ef4444;
          }
          .dockbar-ctxmenu-sep {
            height: 0.5px;
            background: var(--dockbar-border);
            margin: 4px 6px;
          }
          .dockbar-preset-group {
            margin-bottom: 10px;
          }
          .dockbar-preset-label {
            font-size: 11px;
            font-weight: 500;
            color: var(--dockbar-muted);
            margin-bottom: 5px;
            display: flex;
            align-items: center;
            justify-content: space-between;
          }
          .dockbar-chip-plugin {
            border-color: rgba(59, 130, 246, 0.28) !important;
            background: rgba(59, 130, 246, 0.08) !important;
          }
          .dockbar-chip-plugin:hover {
            background: rgba(59, 130, 246, 0.16) !important;
          }
          .dockbar-action-badge {
            font-size: 10px;
            line-height: 1;
            padding: 2px 5px;
            border-radius: 999px;
            background: rgba(59, 130, 246, 0.16);
            color: var(--dockbar-accent);
            font-weight: 600;
          }
          .dockbar-tray-slot {
            display: inline-flex;
            align-items: center;
            gap: 4px;
          }

          @keyframes dockbarPulse {
            0%, 100% { opacity: 1; }
            50% { opacity: 0.52; }
          }
          @keyframes dockbarLoad {
            0% { transform: translateX(-100%); }
            100% { transform: translateX(100%); }
          }
        `;
        document.head.appendChild(style);
      }

      function getDesktopBrowserBridge() {
        const d = typeof window !== 'undefined' ? window.dshDesktop : null;
        if (d && d.browser && typeof d.browser.acquire === 'function' && typeof d.browser.release === 'function') {
          return d.browser;
        }
        return null;
      }

      async function apiJson(method, path, body) {
        const res = await fetch(`${API}${path}`, {
          method,
          credentials: 'include',
          headers: body !== undefined ? { 'content-type': 'application/json' } : undefined,
          body: body !== undefined ? JSON.stringify(body) : undefined,
        });
        const data = await res.json().catch(() => null);
        if (!res.ok) throw new Error(data?.error || `HTTP ${res.status}`);
        return data;
      }

      function formatTimeShort(ts) {
        if (!ts) return '';
        try {
          const d = new Date(ts);
          return `${String(d.getHours()).padStart(2, '0')}:${String(d.getMinutes()).padStart(2, '0')}`;
        } catch {
          return '';
        }
      }

      function formatTimeRelative(ts) {
        if (!ts) return '';
        const diff = Math.max(0, Date.now() - Number(ts));
        if (diff < 45_000) return '刚刚';
        if (diff < 3_600_000) return `${Math.floor(diff / 60_000)}分钟前`;
        if (diff < 86_400_000) return formatTimeShort(ts);
        try {
          const d = new Date(ts);
          return `${d.getMonth() + 1}/${d.getDate()} ${formatTimeShort(ts)}`;
        } catch {
          return formatTimeShort(ts);
        }
      }

      function isMacPlatform() {
        if (typeof navigator === 'undefined') return false;
        return /mac|darwin/i.test(navigator.platform || navigator.userAgent || '');
      }

      function syncInert(el, hidden) {
        if (!el) return;
        const next = Boolean(hidden);
        try {
          if (el.inert !== next) {
            el.inert = next;
          }
        } catch { /* ignore */ }
      }

      // macOS Electron #32341 workaround (mirrors DSH ui-web's drag-recall pulse):
      // changing -webkit-app-region via CSS or mounting/hiding a drag bar can leave
      // stale NSWindow draggable regions cached over the top of <webview> until
      // document.body toggles `data-window-drag-recall` across a compositor frame.
      let dragRecallRafA = 0;
      let dragRecallRafB = 0;
      function pulseWindowDragRecall() {
        if (typeof document === 'undefined' || !document.body) return;
        if (document.documentElement?.dataset?.platform !== 'darwin' && !isMacPlatform()) return;
        try {
          if (dragRecallRafA && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(dragRecallRafA);
          if (dragRecallRafB && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(dragRecallRafB);
          document.body.setAttribute('data-window-drag-recall', '');
          if (typeof requestAnimationFrame === 'function') {
            dragRecallRafA = requestAnimationFrame(() => {
              dragRecallRafA = 0;
              dragRecallRafB = requestAnimationFrame(() => {
                dragRecallRafB = 0;
                try { document.body.removeAttribute('data-window-drag-recall'); } catch { /* ignore */ }
              });
            });
          } else {
            document.body.removeAttribute('data-window-drag-recall');
          }
        } catch { /* ignore */ }
      }

      function focusHostSurface(preferWorkbenchInput = false) {
        if (typeof document === 'undefined') return;
        try {
          if (typeof window !== 'undefined' && typeof window.focus === 'function') {
            window.focus();
          }
          if (preferWorkbenchInput) {
            const root = document.getElementById('root');
            const input = root?.querySelector?.('[contenteditable="true"], textarea:not([disabled])');
            if (input && typeof input.focus === 'function') {
              const rect = input.getBoundingClientRect();
              if (rect.width > 0 && rect.height > 0) {
                input.focus({ preventScroll: true });
                return;
              }
            }
          }
          const bar = document.querySelector('[data-dockbar="bar"]');
          if (bar && typeof bar.focus === 'function') {
            bar.focus({ preventScroll: true });
          }
        } catch { /* ignore */ }
      }

      function defaultShortcutLabels() {
        const mac = isMacPlatform();
        const desktop = Boolean(getDesktopBrowserBridge());
        if (mac) {
          return {
            workbench: desktop ? '⌘1' : '⌘⌥1',
            toggleLast: '⌘⇧1',
            prevApp: '⌘⌥[',
            nextApp: '⌘⌥]',
            notifications: desktop ? '⌘⌥N' : '⌘⌥⇧N',
          };
        }
        return {
          workbench: desktop ? 'Ctrl+1' : 'Ctrl+Alt+1',
          toggleLast: 'Ctrl+Shift+1',
          prevApp: 'Ctrl+Alt+[',
          nextApp: 'Ctrl+Alt+]',
          notifications: desktop ? 'Ctrl+Alt+N' : 'Ctrl+Alt+Shift+N',
        };
      }

      function appInitial(name) {
        const s = String(name || 'W').trim();
        return s ? s[0].toUpperCase() : 'W';
      }

      function isLocalWebUrl(rawUrl) {
        try {
          const u = new URL(String(rawUrl || ''));
          const host = u.hostname.toLowerCase();
          return (
            host === '127.0.0.1' ||
            host === 'localhost' ||
            host === '::1' ||
            host === '[::1]' ||
            host === '0.0.0.0' ||
            host.endsWith('.local')
          );
        } catch {
          return false;
        }
      }
      /** Crisp monochrome 14px SVG icons for stage & dock chrome. */
      function IconSvg({ name, size = 14, className = '' }) {
        const common = {
          width: size,
          height: size,
          viewBox: '0 0 24 24',
          fill: 'none',
          stroke: 'currentColor',
          strokeWidth: 1.9,
          strokeLinecap: 'round',
          strokeLinejoin: 'round',
          className: className || undefined,
        };
        if (name === 'back') return h('svg', common, h('polyline', { points: '15 18 9 12 15 6' }));
        if (name === 'forward') return h('svg', common, h('polyline', { points: '9 18 15 12 9 6' }));
        if (name === 'refresh') return h('svg', common, h('path', { d: 'M21 12a9 9 0 1 1-2.64-6.36' }), h('polyline', { points: '21 3 21 9 15 9' }));
        if (name === 'restart') return h('svg', common, h('path', { d: 'M12 2v6' }), h('path', { d: 'M18.36 6.64A9 9 0 1 1 5.64 6.64' }));
        if (name === 'sleep') return h('svg', common, h('path', { d: 'M21 12.79A9 9 0 1 1 11.21 3 7 7 0 0 0 21 12.79z' }));
        if (name === 'external') return h('svg', common, h('path', { d: 'M18 13v6a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h6' }), h('polyline', { points: '15 3 21 3 21 9' }), h('line', { x1: 10, y1: 14, x2: 21, y2: 3 }));
        if (name === 'settings' || name === 'sliders') return h('svg', common, h('line', { x1: 4, y1: 21, x2: 4, y2: 14 }), h('line', { x1: 4, y1: 10, x2: 4, y2: 3 }), h('line', { x1: 12, y1: 21, x2: 12, y2: 12 }), h('line', { x1: 12, y1: 8, x2: 12, y2: 3 }), h('line', { x1: 20, y1: 21, x2: 20, y2: 16 }), h('line', { x1: 20, y1: 12, x2: 20, y2: 3 }), h('line', { x1: 1, y1: 14, x2: 7, y2: 14 }), h('line', { x1: 9, y1: 8, x2: 15, y2: 8 }), h('line', { x1: 17, y1: 16, x2: 23, y2: 16 }));
        if (name === 'plus') return h('svg', common, h('line', { x1: 12, y1: 5, x2: 12, y2: 19 }), h('line', { x1: 5, y1: 12, x2: 19, y2: 12 }));
        if (name === 'terminal') return h('svg', common, h('polyline', { points: '4 17 10 11 4 5' }), h('line', { x1: 12, y1: 19, x2: 20, y2: 19 }));
        if (name === 'stop') return h('svg', common, h('rect', { x: 6, y: 6, width: 12, height: 12, rx: 2 }));
        if (name === 'clear') return h('svg', common, h('path', { d: 'M3 6h18' }), h('path', { d: 'M8 6V4h8v2' }), h('path', { d: 'M19 6l-1 14H6L5 6' }));
        if (name === 'spark') return h('svg', common, h('path', { d: 'M12 3l1.9 5.3L19 10.2l-5.1 1.9L12 17.5l-1.9-5.4L5 10.2l5.1-1.9L12 3z' }));
        if (name === 'store') return h('svg', common, h('path', { d: 'M3 9l1.5-5h15L21 9' }), h('path', { d: 'M4 9v10a1 1 0 0 0 1 1h14a1 1 0 0 0 1-1V9' }), h('path', { d: 'M9 20v-6h6v6' }));
        if (name === 'shield') return h('svg', common, h('path', { d: 'M12 22s8-4 8-10V5l-8-3-8 3v7c0 6 8 10 8 10z' }));
        if (name === 'printer') return h('svg', common, h('polyline', { points: '6 9 6 2 18 2 18 9' }), h('path', { d: 'M6 18H4a2 2 0 0 1-2-2v-5a2 2 0 0 1 2-2h16a2 2 0 0 1 2 2v5a2 2 0 0 1-2 2h-2' }), h('rect', { x: 6, y: 14, width: 12, height: 8 }));
        if (name === 'command') return h('svg', common, h('path', { d: 'M18 3a3 3 0 0 0-3 3v12a3 3 0 0 0 3 3 3 3 0 0 0 3-3 3 3 0 0 0-3-3H6a3 3 0 0 0-3 3 3 3 0 0 0 3 3 3 3 0 0 0 3-3V6a3 3 0 0 0-3-3 3 3 0 0 0-3 3 3 3 0 0 0 3 3h12a3 3 0 0 0 3-3 3 3 0 0 0-3-3z' }));
        if (name === 'bolt') return h('svg', common, h('polygon', { points: '13 2 3 14 12 14 11 22 21 10 12 10 13 2' }));
        if (name === 'globe') return h('svg', common, h('circle', { cx: 12, cy: 12, r: 9 }), h('line', { x1: 3, y1: 12, x2: 21, y2: 12 }), h('path', { d: 'M12 3a14.5 14.5 0 0 1 0 18 14.5 14.5 0 0 1 0-18z' }));
        if (name === 'play') return h('svg', common, h('polygon', { points: '6 4 20 12 6 20 6 4' }));
        if (name === 'bell') return h('svg', common, h('path', { d: 'M18 8A6 6 0 0 0 6 8c0 7-3 9-3 9h18s-3-2-3-9' }), h('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }));
        if (name === 'bellOff') return h('svg', common, h('path', { d: 'M13.73 21a2 2 0 0 1-3.46 0' }), h('path', { d: 'M18.63 13A17.89 17.89 0 0 1 18 8' }), h('path', { d: 'M6.26 6.26A5.86 5.86 0 0 0 6 8c0 7-3 9-3 9h14' }), h('path', { d: 'M18 8a6 6 0 0 0-9.33-5' }), h('line', { x1: 1, y1: 1, x2: 23, y2: 23 }));
        if (name === 'x') return h('svg', common, h('line', { x1: 18, y1: 6, x2: 6, y2: 18 }), h('line', { x1: 6, y1: 6, x2: 18, y2: 18 }));
        if (name === 'check') return h('svg', common, h('polyline', { points: '20 6 9 17 4 12' }));
        if (name === 'home') return h('svg', common, h('path', { d: 'M3 10.5L12 3l9 7.5' }), h('path', { d: 'M5 9.5V20a1 1 0 0 0 1 1h12a1 1 0 0 0 1-1V9.5' }));
        return null;
      }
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
      /** Memoized app pane: status polling must not remount the WebView or iframe. */
      const AppStagePane = (typeof React.memo === 'function' ? React.memo : (c) => c)(function AppStagePane({ appId, appName, appUrl, initialUrl, active, onMetaChange, onVisitChange, paneRefMap }) {
        const paneElRef = useRef(null);
        const containerRef = useRef(null);
        const wvRef = useRef(null);
        const activeRef = useRef(active);
        const prevActiveRef = useRef(active);
        const initialLoadedRef = useRef(false);
        const appNameRef = useRef(appName);
        const appUrlRef = useRef(appUrl);
        appNameRef.current = appName;
        appUrlRef.current = appUrl;
        const initialUrlRef = useRef(initialUrl || appUrl);
        if (!initialLoadedRef.current && initialUrl && /^https?:\/\//i.test(initialUrl)) {
          initialUrlRef.current = initialUrl;
        }
        const onVisitRef = useRef(onVisitChange);
        onVisitRef.current = onVisitChange;
        activeRef.current = active;
        const [errorMsg, setErrorMsg] = useState('');
        const bridge = useMemo(() => getDesktopBrowserBridge(), []);
        const isDesktopWebview = Boolean(bridge);

        useLayoutEffect(() => {
          syncInert(paneElRef.current, !active);
        }, [active]);

        // Immediately transfer focus when becoming active, and flush latest URL when switching away
        useEffect(() => {
          if (!isDesktopWebview) return undefined;
          const wasActive = prevActiveRef.current;
          prevActiveRef.current = active;

          if (wasActive && !active && wvRef.current) {
            try {
              const curUrl = typeof wvRef.current.getURL === 'function' ? wvRef.current.getURL() : '';
              const curTitle = typeof wvRef.current.getTitle === 'function' ? wvRef.current.getTitle() : '';
              if (curUrl && /^https?:\/\//i.test(curUrl)) {
                onVisitRef.current?.(appId, curUrl, curTitle, { immediate: true });
              }
              if (typeof wvRef.current.blur === 'function') {
                wvRef.current.blur();
              }
            } catch { /* ignore */ }
            return undefined;
          }

          if (!active) return undefined;

          const focusWebview = () => {
            try {
              const el = wvRef.current;
              if (!activeRef.current || !el || !el.isConnected) return;
              const curActive = typeof document !== 'undefined' ? document.activeElement : null;
              if (curActive === el) return;
              if (curActive && typeof curActive.closest === 'function' && curActive.closest('.dockbar-stage-bar')) return;
              if (typeof el.focus === 'function') el.focus();
            } catch { /* ignore */ }
          };
          const raf = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame(focusWebview)
            : null;
          const retryFocus = setTimeout(focusWebview, 80);

          // Lightweight 3s URL sync while active to catch SPA history.replaceState transitions
          const urlPoll = setInterval(() => {
            try {
              if (!wvRef.current || typeof wvRef.current.getURL !== 'function') return;
              const curUrl = wvRef.current.getURL();
              if (curUrl && /^https?:\/\//i.test(curUrl)) {
                const curTitle = typeof wvRef.current.getTitle === 'function' ? wvRef.current.getTitle() : '';
                onMetaChange(appId, { url: curUrl, ...(curTitle ? { title: curTitle } : {}) });
                onVisitRef.current?.(appId, curUrl, curTitle, { immediate: false });
              }
            } catch { /* ignore */ }
          }, 3000);

          return () => {
            if (raf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
            clearTimeout(retryFocus);
            clearInterval(urlPoll);
          };
        }, [active, appId, isDesktopWebview, onMetaChange]);

        useEffect(() => {
          if (!isDesktopWebview) return undefined;
          const hostEl = containerRef.current;
          if (!hostEl) return undefined;

          initialLoadedRef.current = false;
          let disposed = false;
          let leaseId = '';
          let unsubOpen = null;
          let wvEl = null;
          let firstDoc = true;
          const getBootUrl = () => initialUrlRef.current || appUrlRef.current;

          const flushVisitOnly = (immediateVisit = true, useBeacon = false) => {
            if (!wvEl) return;
            try {
              const curUrl = typeof wvEl.getURL === 'function' ? wvEl.getURL() : '';
              if (!curUrl || curUrl.startsWith('about:blank') || !/^https?:\/\//i.test(curUrl)) return;
              const curTitle = (typeof wvEl.getTitle === 'function' ? wvEl.getTitle() : '') || appNameRef.current;
              onVisitRef.current?.(appId, curUrl, curTitle, { immediate: immediateVisit, beacon: useBeacon });
            } catch { /* ignore */ }
          };

          const updateMeta = (immediateVisit = false, eventUrl = '', useBeacon = false) => {
            if (disposed || !wvEl) return;
            try {
              const bootUrl = getBootUrl();
              const rawUrl = (typeof eventUrl === 'string' && /^https?:\/\//i.test(eventUrl))
                ? eventUrl
                : (typeof wvEl.getURL === 'function' ? wvEl.getURL() : bootUrl);
              const currentUrl = rawUrl || bootUrl;
              const isBootstrap = !currentUrl || currentUrl.startsWith('about:blank');
              if (!isBootstrap && firstDoc && typeof wvEl.clearHistory === 'function') {
                wvEl.clearHistory();
                firstDoc = false;
              }
              const title = (typeof wvEl.getTitle === 'function' ? wvEl.getTitle() : '') || appNameRef.current;
              const resolvedUrl = isBootstrap ? bootUrl : currentUrl;
              onMetaChange(appId, {
                url: resolvedUrl,
                title,
                loading: typeof wvEl.isLoading === 'function' ? wvEl.isLoading() : false,
                canGoBack: typeof wvEl.canGoBack === 'function' ? wvEl.canGoBack() : false,
                canGoForward: typeof wvEl.canGoForward === 'function' ? wvEl.canGoForward() : false,
              });
              if (!isBootstrap && /^https?:\/\//i.test(currentUrl)) {
                onVisitRef.current?.(appId, currentUrl, title, { immediate: immediateVisit, beacon: useBeacon });
              }
            } catch {
              // Webview not ready yet
            }
          };

          const flushOnUnload = () => {
            flushVisitOnly(true, true);
          };
          const flushOnHidden = () => {
            if (typeof document !== 'undefined' && document.hidden) {
              flushVisitOnly(true, true);
            }
          };
          window.addEventListener('beforeunload', flushOnUnload);
          window.addEventListener('pagehide', flushOnUnload);
          if (typeof document !== 'undefined') {
            document.addEventListener('visibilitychange', flushOnHidden);
          }

          onMetaChange(appId, { url: getBootUrl(), title: appNameRef.current, loading: true, canGoBack: false, canGoForward: false });

          bridge.acquire(`dockbar:${appId}`).then((reservation) => {
            if (disposed) {
              bridge.release(reservation.lease).catch(() => {});
              return;
            }
            leaseId = reservation.lease;
            const el = document.createElement('webview');
            el.dataset.sidebarBrowserFrame = 'webview';
            el.setAttribute('name', reservation.lease);
            el.setAttribute('partition', reservation.partition);
            el.setAttribute('allowpopups', '');
            el.setAttribute('src', `about:blank#${reservation.lease}`);
            el.style.width = '100%';
            el.style.height = '100%';
            el.style.flex = '1 1 auto';
            el.style.display = 'flex';
            wvEl = el;
            wvRef.current = el;

            paneRefMap.current.set(appId, {
              goBack: () => { try { if (el.canGoBack()) el.goBack(); } catch {} },
              goForward: () => { try { if (el.canGoForward()) el.goForward(); } catch {} },
              reload: () => {
                setErrorMsg('');
                try { el.reload(); } catch {}
              },
              loadURL: (targetUrl) => {
                setErrorMsg('');
                if (targetUrl && /^https?:\/\//i.test(targetUrl)) {
                  onMetaChange(appId, { url: targetUrl, loading: true });
                  onVisitRef.current?.(appId, targetUrl, appNameRef.current, { immediate: true });
                }
                try { void el.loadURL(targetUrl).catch((err) => {
                  if (!disposed && err?.code !== 'ERR_ABORTED') {
                    console.warn('[dsh-dockbar] loadURL failed:', targetUrl, err);
                  }
                }); } catch {}
              },
              focus: () => {
                try { if (typeof el.focus === 'function') el.focus(); } catch {}
              },
            });

            if (typeof bridge.onOpenRequested === 'function') {
              unsubOpen = bridge.onOpenRequested(reservation.lease, (nextUrl) => {
                if (!disposed && nextUrl && typeof el.loadURL === 'function') {
                  onMetaChange(appId, { loading: true });
                  void el.loadURL(nextUrl).catch((err) => {
                    if (!disposed && err?.code !== 'ERR_ABORTED') {
                      console.warn('[dsh-dockbar] openRequested navigation failed:', nextUrl, err);
                    }
                  });
                }
              });
            }

            el.addEventListener('dom-ready', () => {
              if (disposed) return;
              if (!initialLoadedRef.current) {
                initialLoadedRef.current = true;
                const bootUrl = getBootUrl();
                void el.loadURL(bootUrl).catch((err) => {
                  if (!disposed && err?.code !== 'ERR_ABORTED') {
                    setErrorMsg(err?.message || '页面加载失败');
                  }
                });
              }
              if (activeRef.current && typeof el.focus === 'function') {
                const curActive = typeof document !== 'undefined' ? document.activeElement : null;
                if (!(curActive && typeof curActive.closest === 'function' && curActive.closest('.dockbar-stage-bar'))) {
                  try { el.focus(); } catch {}
                }
              }
              updateMeta();
            });
            el.addEventListener('did-start-loading', () => {
              if (!disposed) onMetaChange(appId, { loading: true });
            });
            el.addEventListener('did-stop-loading', () => {
              updateMeta();
            });
            el.addEventListener('did-navigate', (ev) => {
              setErrorMsg('');
              updateMeta(true, ev?.url || '');
            });
            el.addEventListener('did-navigate-in-page', (ev) => {
              if (ev && ev.isMainFrame === false) return;
              updateMeta(false, ev?.url || '');
            });
            el.addEventListener('page-title-updated', () => {
              updateMeta();
            });
            el.addEventListener('did-fail-load', (ev) => {
              if (disposed) return;
              if (ev && ev.isMainFrame && ev.errorCode !== -3) {
                setErrorMsg(`无法加载页面 (${ev.errorDescription || ev.errorCode})`);
                onMetaChange(appId, { loading: false });
              }
            });

            hostEl.innerHTML = '';
            hostEl.appendChild(el);
          }).catch((err) => {
            if (!disposed) {
              setErrorMsg(err?.message || '无法初始化原生 WebView');
              onMetaChange(appId, { loading: false });
            }
          });

          return () => {
            window.removeEventListener('beforeunload', flushOnUnload);
            window.removeEventListener('pagehide', flushOnUnload);
            if (typeof document !== 'undefined') {
              document.removeEventListener('visibilitychange', flushOnHidden);
            }
            flushVisitOnly(true, true);
            disposed = true;
            wvRef.current = null;
            paneRefMap.current.delete(appId);
            if (typeof unsubOpen === 'function') {
              try { unsubOpen(); } catch {}
            }
            if (wvEl) {
              try { wvEl.remove(); } catch {}
              wvEl = null;
            }
            if (leaseId) {
              bridge.release(leaseId).catch(() => {});
            }
          };
        }, [appId, isDesktopWebview, bridge, onMetaChange, paneRefMap]);

        // Browser fallback (dsh web) using keep-alive iframe
        const iframeRef = useRef(null);
        const [iframeUrl, setIframeUrl] = useState(() => initialUrlRef.current || appUrl);
        useEffect(() => {
          if (isDesktopWebview) return undefined;
          const bootUrl = initialUrlRef.current || appUrlRef.current;
          setIframeUrl(bootUrl);
          onMetaChange(appId, { url: bootUrl, title: appNameRef.current, loading: false, canGoBack: false, canGoForward: false });
          paneRefMap.current.set(appId, {
            goBack: () => {},
            goForward: () => {},
            reload: () => {
              if (iframeRef.current) iframeRef.current.src = iframeRef.current.src;
            },
            loadURL: (nextUrl) => {
              setIframeUrl(nextUrl);
              onMetaChange(appId, { url: nextUrl });
              onVisitRef.current?.(appId, nextUrl, appNameRef.current, { immediate: true });
            },
          });
          return () => {
            paneRefMap.current.delete(appId);
          };
        }, [appId, isDesktopWebview, onMetaChange, paneRefMap]);

        return h(
          'div',
          {
            className: `dockbar-stage-pane ${active ? 'is-fg' : 'is-bg'}`,
            ref: paneElRef,
            onPointerDownCapture: () => {
              if (activeRef.current && wvRef.current && typeof document !== 'undefined' && document.activeElement !== wvRef.current) {
                try { if (typeof wvRef.current.focus === 'function') wvRef.current.focus(); } catch {}
              }
            },
          },
          isDesktopWebview
            ? h('div', { ref: containerRef, style: { width: '100%', height: '100%', display: 'flex' } })
            : h('iframe', {
              ref: iframeRef,
              className: 'dockbar-stage-frame',
              src: iframeUrl,
              title: appName,
              allow: 'clipboard-read; clipboard-write',
            }),
          errorMsg && h(
            'div',
            { className: 'dockbar-stage-error' },
            h('div', { style: { fontSize: '14px', fontWeight: 600 } }, appName),
            h('div', { style: { fontSize: '12.5px', color: 'var(--dockbar-muted)', maxWidth: '360px' } }, errorMsg),
            h(
              'div',
              { style: { display: 'flex', gap: '8px', marginTop: '4px' } },
              h('button', {
                type: 'button',
                className: 'dockbar-stage-chip-btn is-primary',
                onClick: () => {
                  setErrorMsg('');
                  paneRefMap.current.get(appId)?.loadURL(initialUrlRef.current || appUrl);
                },
              }, '重试加载'),
              h('button', {
                type: 'button',
                className: 'dockbar-stage-chip-btn',
                onClick: () => window.open(appUrl, '_blank', 'noopener,noreferrer'),
              }, '在外部浏览器打开 ↗'),
            ),
          ),
        );
      });

      /** Embedded PTY Terminal pane (lazily loads MIT xterm.js + FitAddon, keeps PTY alive on host). */
      const TerminalStagePane = (typeof React.memo === 'function' ? React.memo : (c) => c)(function TerminalStagePane({ appId, appName, active, onAckTerminal, onTermMeta, paneRefMap }) {
        const paneElRef = useRef(null);
        const hostRef = useRef(null);
        const termRef = useRef(null);
        const fitRef = useRef(null);
        const activeRef = useRef(active);
        activeRef.current = active;
        const [loadError, setLoadError] = useState('');

        useLayoutEffect(() => {
          syncInert(paneElRef.current, !active);
        }, [active]);

        // Focus & refit immediately when switched to foreground
        useEffect(() => {
          if (!active) return undefined;
          onAckTerminal(appId);
          const raf = typeof requestAnimationFrame === 'function'
            ? requestAnimationFrame(() => {
              try {
                if (fitRef.current) fitRef.current.fit();
                if (termRef.current) termRef.current.focus();
              } catch { /* ignore */ }
            })
            : null;
          return () => {
            if (raf !== null && typeof cancelAnimationFrame === 'function') cancelAnimationFrame(raf);
          };
        }, [active, appId, onAckTerminal]);

        useEffect(() => {
          const el = hostRef.current;
          if (!el) return undefined;
          let disposed = false;
          let term = null;
          let fitAddon = null;
          let es = null;
          let resizeObserver = null;
          let themeObserver = null;
          let inputBuf = '';
          let inputTimer = null;
          let rzTimer = null;

          const flushInput = () => {
            if (inputTimer) { clearTimeout(inputTimer); inputTimer = null; }
            if (!inputBuf || disposed) return;
            const payload = inputBuf;
            inputBuf = '';
            fetch(`${API}/terminal/input`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ appId, data: payload }),
            }).catch(() => {});
          };

          const sendResize = () => {
            if (!term || disposed) return;
            try {
              if (fitAddon) fitAddon.fit();
              fetch(`${API}/terminal/resize`, {
                method: 'POST',
                credentials: 'include',
                headers: { 'content-type': 'application/json' },
                body: JSON.stringify({ appId, cols: term.cols, rows: term.rows }),
              }).catch(() => {});
            } catch { /* ignore */ }
          };

          loadXtermAssets().then(({ Terminal, FitAddon }) => {
            if (disposed) return;
            term = new Terminal({
              cursorBlink: true,
              fontSize: 13,
              lineHeight: 1.32,
              fontFamily: 'ui-monospace, SFMono-Regular, "SF Mono", Menlo, Monaco, Consolas, monospace',
              scrollback: 5000,
              allowProposedApi: true,
              theme: xtermThemeFor(isDarkThemeActive()),
            });
            fitAddon = new FitAddon();
            term.loadAddon(fitAddon);
            term.open(el);
            termRef.current = term;
            fitRef.current = fitAddon;

            // Let Dockbar global shortcuts bubble through even while terminal has focus
            term.attachCustomKeyEventHandler((ev) => {
              const primary = isMacPlatform() ? (ev.metaKey && !ev.ctrlKey) : (ev.ctrlKey && !ev.metaKey);
              if (ev.altKey && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && /^Digit[1-9]$/.test(ev.code)) {
                return false;
              }
              if (primary && !ev.altKey && !ev.shiftKey && /^Digit[1-9]$/.test(ev.code)) {
                return false;
              }
              if (primary && ev.shiftKey && !ev.altKey && ev.code === 'Digit1') {
                return false;
              }
              if (primary && ev.altKey && !ev.shiftKey && (ev.code === 'Digit1' || ev.code === 'KeyN' || ev.code === 'BracketLeft' || ev.code === 'BracketRight' || /^Digit[2-9]$/.test(ev.code))) {
                return false;
              }
              if (primary && ev.altKey && ev.shiftKey && ev.code === 'KeyN') {
                return false;
              }
              return true;
            });

            term.onData((data) => {
              inputBuf += data;
              if (!inputTimer) {
                inputTimer = setTimeout(flushInput, 12);
              }
            });

            paneRefMap.current.set(appId, {
              focus: () => { try { term.focus(); } catch {} },
              clearLocal: () => { try { term.clear(); } catch {} },
              fit: sendResize,
            });

            const syncTheme = () => {
              if (!disposed && term) {
                term.options.theme = xtermThemeFor(isDarkThemeActive());
              }
            };
            if (typeof MutationObserver !== 'undefined') {
              themeObserver = new MutationObserver(syncTheme);
              themeObserver.observe(document.documentElement, { attributes: true, attributeFilter: ['data-ds-theme-source'] });
              if (document.body) {
                themeObserver.observe(document.body, { attributes: true, attributeFilter: ['data-ds-dark-theme'] });
              }
            }

            if (typeof ResizeObserver !== 'undefined') {
              resizeObserver = new ResizeObserver(() => {
                if (rzTimer) clearTimeout(rzTimer);
                rzTimer = setTimeout(sendResize, 60);
              });
              resizeObserver.observe(el);
            }

            // Connect host PTY SSE stream
            es = new EventSource(`${API}/terminal/stream?appId=${encodeURIComponent(appId)}`, { withCredentials: true });
            es.addEventListener('init', (ev) => {
              if (disposed || !term) return;
              try {
                const msg = JSON.parse(ev.data);
                if (msg.meta) onTermMeta(appId, msg.meta);
                term.reset();
                if (msg.scrollback) term.write(msg.scrollback);
                setTimeout(() => {
                  sendResize();
                  if (activeRef.current) term.focus();
                }, 40);
              } catch { /* ignore */ }
            });
            es.addEventListener('data', (ev) => {
              if (disposed || !term) return;
              try {
                const msg = JSON.parse(ev.data);
                if (msg.text) term.write(msg.text);
              } catch { /* ignore */ }
            });
            es.addEventListener('meta', (ev) => {
              if (disposed) return;
              try {
                onTermMeta(appId, JSON.parse(ev.data));
              } catch { /* ignore */ }
            });
            es.addEventListener('clear', () => {
              if (!disposed && term) term.reset();
            });
          }).catch((err) => {
            if (!disposed) setLoadError(err?.message || '无法加载终端组件');
          });

          return () => {
            disposed = true;
            if (inputTimer) clearTimeout(inputTimer);
            if (rzTimer) clearTimeout(rzTimer);
            paneRefMap.current.delete(appId);
            termRef.current = null;
            fitRef.current = null;
            if (es) { try { es.close(); } catch {} }
            if (resizeObserver) { try { resizeObserver.disconnect(); } catch {} }
            if (themeObserver) { try { themeObserver.disconnect(); } catch {} }
            if (term) { try { term.dispose(); } catch {} }
          };
        }, [appId, onTermMeta, paneRefMap]);

        return h(
          'div',
          {
            className: `dockbar-stage-pane ${active ? 'is-fg' : 'is-bg'}`,
            ref: paneElRef,
          },
          h('div', { ref: hostRef, className: 'dockbar-term-host' }),
          loadError && h(
            'div',
            { className: 'dockbar-stage-error' },
            h('div', { style: { fontSize: '14px', fontWeight: 600 } }, appName),
            h('div', { style: { fontSize: '12.5px', color: 'var(--dockbar-muted)' } }, loadError),
          ),
        );
      });

      function useDockStore(store) {
        const [, setTick] = useState(0);
        useEffect(() => store.subscribe(() => setTick((t) => t + 1)), [store]);
        return store.getState();
      }
      /** Bottom 38px Dock bar mounted in `shell.bottom`. */
      function BotModeButton() {
        const [, bump] = useState(0);
        useEffect(() => {
          const onChange = () => bump((n) => n + 1);
          window.addEventListener("dsbot-surface", onChange);
          return () => window.removeEventListener("dsbot-surface", onChange);
        }, []);
        const api = globalThis.__dsBotSurface;
        if (!api || typeof api.toggle !== "function" || typeof api.label !== "function" || typeof api.title !== "function") return null;
        const mode = api.mode?.() === "agent" ? "agent" : "bot";
        const label = api.label();
        const title = api.title();
        return h(
          "span",
          { style: { display: "contents" } },
          h(
            "button",
            {
              type: "button",
              className: "dockbar-app is-active",
              title,
              "aria-label": title,
              "aria-pressed": mode === "bot" ? "true" : "false",
              onClick: () => api.toggle(),
            },
            h("span", { className: "dockbar-app-label" }, label),
          ),
          h("span", { className: "dockbar-divider" }),
        );
      }

      function DockBar({ store, renderSlot }) {
        const { snapshot, ui } = useDockStore(store);
        const leftItems = getLeftItems(snapshot.config);
        const runtimeActions = snapshot.runtimeActions || [];
        const hasLeftScroll = leftItems.length > 0 || runtimeActions.length > 0;
        const summary = snapshot.summary || {};
        const attention = snapshot.attention || [];
        const visibleAttn = attention.slice(0, 3);
        const overflowCount = Math.max(0, attention.length - visibleAttn.length);

        const [dragState, setDragState] = useState(null); // { group: 'left'|'widgets', id, overId, after }
        const dragMetaRef = useRef(null);
        const appsScrollRef = useRef(null);
        const trayScrollRef = useRef(null);

        useEffect(() => {
          const handleHorizontalWheel = (ev) => {
            const el = ev.currentTarget;
            if (!el || el.scrollWidth <= el.clientWidth) return;
            const scale = ev.deltaMode === 1 ? 32 : (ev.deltaMode === 2 ? 120 : 1);
            const dx = ev.deltaX * scale;
            const dy = ev.deltaY * scale;
            if (Math.abs(dy) > Math.abs(dx) && Math.abs(dy) > 0) {
              el.scrollLeft += dy;
              ev.preventDefault();
            }
          };
          const nodes = [appsScrollRef.current, trayScrollRef.current].filter(Boolean);
          for (const node of nodes) {
            node.addEventListener('wheel', handleHorizontalWheel, { passive: false });
          }
          return () => {
            for (const node of nodes) {
              node.removeEventListener('wheel', handleHorizontalWheel);
            }
          };
        }, [hasLeftScroll]);

        const dragPropsFor = (group, id, onActivate) => ({
          draggable: true,
          onPointerDown: (ev) => {
            if (ev.button !== 0) return;
            dragMetaRef.current = {
              group,
              id,
              x: ev.clientX,
              y: ev.clientY,
              t: Date.now(),
              moved: false,
              dropped: false,
              clicked: false,
            };
          },
          onClick: (ev) => {
            if (dragMetaRef.current && dragMetaRef.current.group === group && dragMetaRef.current.id === id) {
              dragMetaRef.current.clicked = true;
            }
            if (typeof onActivate === 'function') onActivate(ev);
          },
          onDragStart: (ev) => {
            try {
              ev.dataTransfer.effectAllowed = 'move';
              ev.dataTransfer.setData('text/plain', `${group}:${id}`);
            } catch { /* ignore */ }
            setDragState({ group, id, overId: '', after: false });
          },
          onDrag: (ev) => {
            const meta = dragMetaRef.current;
            if (!meta || meta.moved || meta.group !== group || meta.id !== id) return;
            if ((ev.clientX !== 0 || ev.clientY !== 0) && Math.hypot(ev.clientX - meta.x, ev.clientY - meta.y) >= 12) {
              meta.moved = true;
            }
          },
          onDragOver: (ev) => {
            if (!dragState || dragState.group !== group || dragState.id === id) return;
            ev.preventDefault();
            try { ev.dataTransfer.dropEffect = 'move'; } catch { /* ignore */ }
            const rect = ev.currentTarget.getBoundingClientRect();
            const after = (ev.clientX - rect.left) > rect.width / 2;
            if (dragState.overId !== id || dragState.after !== after) {
              setDragState((cur) => (cur ? { ...cur, overId: id, after } : cur));
            }
          },
          onDrop: (ev) => {
            if (!dragState || dragState.group !== group || dragState.id === id) return;
            ev.preventDefault();
            if (dragMetaRef.current) dragMetaRef.current.dropped = true;
            const rect = ev.currentTarget.getBoundingClientRect();
            const after = (ev.clientX - rect.left) > rect.width / 2;
            store.reorderList(group, dragState.id, id, after);
            setDragState(null);
          },
          onDragEnd: (ev) => {
            const meta = dragMetaRef.current;
            dragMetaRef.current = null;
            setDragState(null);
            // Recover clicks swallowed by macOS Force-Touch trackpad 2-6px micro-drags.
            // Chromium often reports (0, 0) on cancelled dragend, so also check `meta.moved`.
            if (meta && meta.group === group && meta.id === id && !meta.dropped && !meta.clicked && !meta.moved && typeof onActivate === 'function') {
              const hasCoords = (ev.clientX !== 0 || ev.clientY !== 0);
              const dist = hasCoords ? Math.hypot(ev.clientX - meta.x, ev.clientY - meta.y) : 0;
              if (dist < 12 && (Date.now() - meta.t) < 450) {
                onActivate(ev);
              }
            }
          },
        });

        const dragClassFor = (group, id) => {
          if (!dragState || dragState.group !== group) return 'dockbar-draggable';
          if (dragState.id === id) return 'dockbar-draggable is-dragging';
          if (dragState.overId === id) return `dockbar-draggable ${dragState.after ? 'is-drag-after' : 'is-drag-before'}`;
          return 'dockbar-draggable';
        };

        return h(
          'div',
          { className: 'dockbar-bar', 'data-dockbar': 'bar', tabIndex: -1, style: { outline: 'none' } },
          // Left: Pinned Workbench + Unified Scrollable Items (Apps, Terminals & Plugin Buttons) + Pinned Add Button
          h(
            'div',
            { className: 'dockbar-left' },
            h(BotModeButton),
            h(
              'button',
              {
                type: 'button',
                className: `dockbar-app ${ui.activeAppId === 'workbench' ? 'is-active' : ''}`,
                title: `工作台 (${ui.shortcuts?.workbench || '⌘1'} 回到工作台 · ${ui.shortcuts?.toggleLast || '⌘⇧1'} 往返切换)`,
                onClick: () => store.selectApp('workbench'),
              },
              h('span', {
                className: 'dockbar-app-icon',
                style: {
                  background: ui.activeAppId === 'workbench' ? 'var(--dockbar-accent)' : 'var(--dockbar-surface-hover)',
                  color: ui.activeAppId === 'workbench' ? '#fff' : 'var(--dockbar-fg)',
                },
              }, 'Λ'),
              h('span', { className: 'dockbar-app-label' }, '工作台'),
              ui.activeAppId !== 'workbench' && h('kbd', { className: 'dockbar-kbd dockbar-app-kbd' }, ui.shortcuts?.workbench || '⌘1'),
              summary.dshRunning > 0 && h('span', { className: 'dockbar-run-pill', title: `${summary.dshRunning} 个会话进行中` }, String(summary.dshRunning)),
              summary.dshAttention > 0 && h('span', { className: 'dockbar-dot is-amber', title: `${summary.dshAttention} 条待关注` }),
            ),
            hasLeftScroll && h('span', { className: 'dockbar-divider' }),
            hasLeftScroll && h(
              'div',
              { className: 'dockbar-apps-scroll', ref: appsScrollRef },
              leftItems.map((entry, idx) => {
                const isDesktop = Boolean(getDesktopBrowserBridge());
                const slotPrefix = isMacPlatform() ? (isDesktop ? '⌘' : '⌘⌥') : (isDesktop ? 'Ctrl+' : 'Ctrl+Alt+');
                const shortcutHint = idx < 8 ? ` · ${slotPrefix}${idx + 2}` : '';
                if (entry.kind === 'action') {
                  const act = entry.item;
                  const isOn = isActionActive(act, ui, snapshot);
                  const isSwitch = isActionSwitchKind(act);
                  const isPopover = act.target?.type === 'panel-popover';
                  const isPanel = isActionPanelKind(act);
                  const stateHint = isSwitch
                    ? (isOn ? `当前：${act.target?.onLabel || '已开启'}（点击关闭）` : `当前：${act.target?.offLabel || '已关闭'}（点击开启）`)
                    : (isPanel ? (isOn ? '已打开（再次点击收起）' : '点击打开面板') : '');
                  return h(
                    'button',
                    {
                      key: entry.ref,
                      type: 'button',
                      'data-dockbar-action-btn': act.id,
                      'aria-pressed': (isSwitch || isPanel) ? (isOn ? 'true' : 'false') : undefined,
                      ...dragPropsFor('left', entry.ref, (ev) => {
                        const rect = ev.currentTarget?.getBoundingClientRect?.();
                        const anchorX = rect ? (rect.left + rect.width / 2) : null;
                        store.triggerAction(act.id, { anchorX });
                      }),
                      className: `dockbar-action-btn ${dragClassFor('left', entry.ref)} ${isOn ? 'is-active' : ''}`,
                      title: `${act.tooltip || act.name}${stateHint ? ` · ${stateHint}` : ''}${shortcutHint} · 拖拽排序 / 右键管理`,
                      onContextMenu: (ev) => {
                        ev.preventDefault();
                        store.setUi({
                          contextMenu: {
                            x: Math.max(8, Math.min(ev.clientX, window.innerWidth - 184)),
                            kind: 'action',
                            action: act,
                            leftRef: entry.ref,
                          },
                          popoverOpen: false,
                        });
                      },
                    },
                    h(IconSvg, { name: act.icon || 'spark', size: 12.5 }),
                    h('span', null, act.name),
                    isSwitch && h('span', { className: 'dockbar-action-switch-dot', 'aria-hidden': 'true' }),
                    isPopover && h('span', { className: 'dockbar-action-caret', 'aria-hidden': 'true' },
                      h('svg', { width: 9, height: 9, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
                        h('path', { d: 'M3 7.5L6 4.5L9 7.5' }),
                      ),
                    ),
                  );
                }
                const app = entry.item;
                const isTerm = app.kind === 'terminal';
                const isLocal = !isTerm && isLocalWebUrl(app.url);
                const appSt = snapshot.appStatus?.[app.id] || null;
                const isActive = ui.activeAppId === app.id;
                const isMounted = ui.mountedAppIds.includes(app.id);
                const tipTarget = isTerm ? (app.cwd || '~') : app.url;
                const appUnread = isLocal
                  ? (snapshot.attention || []).some((a) => (a.source === 'local' || a.source === 'pi') && a.appId === app.id)
                  : false;
                return h(
                  'button',
                  {
                    key: entry.ref,
                    type: 'button',
                    ...dragPropsFor('left', entry.ref, () => store.selectApp(app.id)),
                    className: `dockbar-app ${dragClassFor('left', entry.ref)} ${isActive ? 'is-active' : ''}`,
                    title: `${app.name} (${tipTarget})${shortcutHint} · 拖拽排序 / 右键管理`,
                    onContextMenu: (ev) => {
                      ev.preventDefault();
                      store.setUi({
                        contextMenu: {
                          x: Math.max(8, Math.min(ev.clientX, window.innerWidth - 184)),
                          kind: 'app',
                          app,
                          leftRef: entry.ref,
                        },
                        popoverOpen: false,
                      });
                    },
                  },
                  h(
                    'span',
                    {
                      className: 'dockbar-app-icon',
                      style: {
                        background: isTerm && isActive ? 'var(--dockbar-accent)' : 'var(--dockbar-surface)',
                        color: isTerm && isActive ? '#fff' : 'var(--dockbar-fg)',
                      },
                    },
                    isTerm
                      ? h(IconSvg, { name: 'terminal', size: 11 })
                      : (app.icon
                        ? h('img', {
                          src: app.icon,
                          alt: '',
                          draggable: false,
                          onError: (e) => {
                            e.currentTarget.style.display = 'none';
                            if (e.currentTarget.parentElement) {
                              e.currentTarget.parentElement.textContent = appInitial(app.name);
                            }
                          },
                        })
                        : appInitial(app.name)),
                  ),
                  h('span', { className: 'dockbar-app-label' }, app.name),
                  isLocal && appSt?.online === false && h('span', {
                    className: 'dockbar-dot',
                    style: { background: '#ef4444', opacity: 0.72 },
                    title: `${app.name} 当前离线（点击进入后可一键启动）`,
                  }),
                  isLocal && (appSt?.runningCount || 0) > 0 && h('span', { className: 'dockbar-run-pill', title: `${app.name} 有 ${appSt.runningCount} 个任务进行中` }, String(appSt.runningCount)),
                  isLocal && appUnread && h('span', { className: 'dockbar-dot is-violet', title: `${app.name} 有已完成未查看的会话` }),
                  isTerm && appSt?.busy && h('span', { className: 'dockbar-dot is-green', title: '终端运行中' }),
                  isTerm && appSt?.completed && !appSt?.busy && h('span', { className: 'dockbar-dot is-violet', title: '终端有新回复 / 已完成' }),
                  !isLocal && !isTerm && isMounted && !isActive && h('span', {
                    className: 'dockbar-dot',
                    style: { background: 'var(--dockbar-muted)', opacity: 0.45 },
                    title: '后台保活中',
                  }),
                );
              }),
              runtimeActions.map((act) => {
                const rtPopoverOpen = ui.activePanelPopover?.actionId === act.id;
                const rtOn = Boolean(act.active || rtPopoverOpen);
                const rtSwitch = act.kind === 'toggle';
                const rtPanel = act.kind === 'panel';
                return h(
                  'button',
                  {
                    key: `rt-${act.id}`,
                    type: 'button',
                    'data-dockbar-action-btn': act.id,
                    'aria-pressed': (rtSwitch || rtPanel) ? (rtOn ? 'true' : 'false') : undefined,
                    className: `dockbar-action-btn ${rtOn ? 'is-active' : ''}`,
                    title: act.tooltip || act.name,
                    onClick: (ev) => {
                      const rect = ev.currentTarget?.getBoundingClientRect?.();
                      const anchorX = rect ? (rect.left + rect.width / 2) : null;
                      store.triggerAction(act.id, { anchorX });
                    },
                  },
                  h(IconSvg, { name: act.icon || 'spark', size: 12.5 }),
                  h('span', null, act.name),
                  rtSwitch && h('span', { className: 'dockbar-action-switch-dot', 'aria-hidden': 'true' }),
                  rtPanel && h('span', { className: 'dockbar-action-caret', 'aria-hidden': 'true' },
                    h('svg', { width: 9, height: 9, viewBox: '0 0 12 12', fill: 'none', stroke: 'currentColor', strokeWidth: 1.8, strokeLinecap: 'round', strokeLinejoin: 'round' },
                      h('path', { d: 'M3 7.5L6 4.5L9 7.5' }),
                    ),
                  ),
                  act.badge && h('span', { className: 'dockbar-action-badge' }, act.badge),
                );
              }),
              typeof renderSlot === 'function' && h('span', { className: 'dockbar-tray-slot' }, renderSlot('dockbar.tray')),
            ),
            h(
              'button',
              {
                type: 'button',
                className: 'dockbar-icon-btn',
                title: '添加本地/线上应用、终端、数据显示或插件按钮',
                onClick: () => store.setUi({ modalApp: { mode: 'add', category: 'local-web' }, popoverOpen: false, contextMenu: null }),
              },
              h(IconSvg, { name: 'plus', size: 14 }),
            ),
          ),

          // Center: Left-aligned Live Attention Strip
          h(
            'div',
            { className: 'dockbar-center' },
            visibleAttn.map((item) => h(
              'div',
              {
                key: item.key,
                role: 'button',
                tabIndex: 0,
                className: `dockbar-attn-pill kind-${item.kind}`,
                title: `${item.badge} · ${item.title}${item.subtitle ? ` (${item.subtitle})` : ''}`,
                onClick: () => store.handleAttentionClick(item),
                onKeyDown: (ev) => {
                  if (ev.key === 'Enter' || ev.key === ' ') {
                    ev.preventDefault();
                    store.handleAttentionClick(item);
                  }
                },
              },
              h('span', {
                className: `dockbar-dot ${item.kind === 'pending' ? 'is-amber' : ((item.kind === 'local-completed' || item.kind === 'terminal-completed') ? 'is-violet' : 'is-green')}`,
                style: item.kind === 'completed' ? { background: 'var(--dockbar-accent)', animation: 'none' } : undefined,
              }),
              h('span', { className: 'dockbar-attn-badge' }, item.badge),
              h('span', { className: 'dockbar-attn-title' }, item.title),
              item.kind !== 'pending' && h(
                'button',
                {
                  type: 'button',
                  className: 'dockbar-attn-close',
                  title: '忽略',
                  onClick: (ev) => {
                    ev.stopPropagation();
                    void store.ack({ source: item.source, appId: item.appId, sessionId: item.sessionId });
                  },
                },
                '×',
              ),
            )),
            overflowCount > 0 && h(
              'button',
              {
                type: 'button',
                className: 'dockbar-stage-chip-btn',
                title: `还有 ${overflowCount} 条待关注，点击打开消息中心`,
                onClick: () => store.setUi({ popoverOpen: true }),
              },
              `+${overflowCount}`,
            ),
          ),

          // Right: Data Display Widgets Only + Pinned Notification Bell
          h(
            'div',
            { className: 'dockbar-right' },
            h(
              'div',
              { className: 'dockbar-tray-scroll', ref: trayScrollRef },
              (snapshot.widgets || []).map((w) => {
                const cfgWidget = (snapshot.config?.widgets || []).find((x) => x.id === w.id) || null;
                const canRefresh = w.source === 'http' || w.source === 'command';
                const tipHints = [
                  ...(canRefresh ? ['点击刷新'] : []),
                  ...(cfgWidget ? ['拖拽排序 / 右键管理'] : []),
                ];
                const onWidgetActivate = () => {
                  if (canRefresh) {
                    void apiJson('POST', '/widget/refresh', { id: w.id }).then(() => {
                      store.emitUiCommand({ type: 'toast', text: `${w.name} 已刷新` });
                    }).catch(() => {});
                  }
                };
                return h(
                  'button',
                  {
                    key: w.id,
                    type: 'button',
                    ...(cfgWidget ? dragPropsFor('widgets', cfgWidget.id, onWidgetActivate) : { onClick: onWidgetActivate }),
                    className: `dockbar-widget-pill ${cfgWidget ? dragClassFor('widgets', cfgWidget.id) : ''} tone-${w.tone || 'neutral'}`,
                    title: `${w.detail || `${w.name}: ${w.text}`}${tipHints.length ? ` · ${tipHints.join(' / ')}` : ''}`,
                    onContextMenu: (ev) => {
                      if (!cfgWidget) return;
                      ev.preventDefault();
                      store.setUi({
                        contextMenu: {
                          x: Math.max(8, Math.min(ev.clientX, window.innerWidth - 184)),
                          kind: 'widget',
                          widget: cfgWidget,
                        },
                        popoverOpen: false,
                      });
                    },
                  },
                  h('span', { className: `dockbar-widget-dot tone-${w.tone || 'neutral'}` }),
                  h('span', { className: 'dockbar-widget-text' }, w.text || '--'),
                );
              }),
              snapshot.telemetry && h(
                'span',
                {
                  className: `dockbar-telemetry ${snapshot.telemetry.level === 'warn' ? 'is-warn' : ''}`,
                  title: snapshot.telemetry.detail || snapshot.telemetry.text,
                },
                snapshot.telemetry.text,
              ),
            ),
            ((snapshot.widgets || []).length > 0 || Boolean(snapshot.telemetry)) && h('span', { className: 'dockbar-tray-sep' }),
            h(
              'button',
              {
                type: 'button',
                'data-dockbar-bell': '1',
                className: `dockbar-icon-btn ${ui.popoverOpen ? 'is-active' : ''}`,
                title: snapshot.config?.notifications?.enabled === false
                  ? `消息中心（已静音 · ${ui.shortcuts?.notifications || '⌘⌥N'}）`
                  : `消息中心 (${ui.shortcuts?.notifications || '⌘⌥N'})`,
                onClick: () => store.togglePopover(),
              },
              h(IconSvg, { name: snapshot.config?.notifications?.enabled === false ? 'bellOff' : 'bell', size: 15 }),
              (() => {
                const pendingCount = typeof summary.pendingCount === 'number'
                  ? summary.pendingCount
                  : (snapshot.attention || []).filter((a) => a.kind === 'pending').length;
                const unreadCount = (snapshot.notifications || []).filter((n) => !n.read && n.kind !== 'pending').length;
                const bellTotal = pendingCount + unreadCount;
                return bellTotal > 0 && h(
                  'span',
                  { className: 'dockbar-bell-badge' },
                  String(Math.min(99, bellTotal)),
                );
              })(),
            ),
          ),
        );
      }
      /** Unified 5-Category Add / Edit Modal (isolated component so form typing never re-renders Stage/Webviews). */
      function DockModal({ store, modalApp, snapshot, apps, showToast, onDeleteApp, onDeleteWidget, onDeleteAction, onAppUrlChanged }) {
        // Unified Modal state across all 5 categories:
        // 'local-web' | 'online-web' | 'terminal' | 'widget' | 'action'
        const [modalTab, setModalTab] = useState(() => {
          if (modalApp?.mode === 'edit') {
            if (modalApp.widget) return 'widget';
            if (modalApp.action) return 'action';
            if (modalApp.app) {
              return modalApp.app.kind === 'terminal'
                ? 'terminal'
                : (isLocalWebUrl(modalApp.app.url) ? 'local-web' : 'online-web');
            }
          }
          return modalApp?.category || 'local-web';
        });
        const [formName, setFormName] = useState('');
        const [formUrl, setFormUrl] = useState('');
        const [formRestartCmd, setFormRestartCmd] = useState('');
        const [formCwd, setFormCwd] = useState('~');
        const [formInitCmd, setFormInitCmd] = useState('');
        // Widget fields
        const [formWidgetSource, setFormWidgetSource] = useState('http');
        const [formWidgetCmd, setFormWidgetCmd] = useState('');
        const [formWidgetTpl, setFormWidgetTpl] = useState('');
        const [formWidgetWarn, setFormWidgetWarn] = useState('');
        const [formWidgetInterval, setFormWidgetInterval] = useState('10');
        const [formWidgetVal, setFormWidgetVal] = useState('');
        const [formWidgetTone, setFormWidgetTone] = useState('info');
        // Plugin Action fields
        const [formActionType, setFormActionType] = useState('dsh-nav');
        const [formActionIcon, setFormActionIcon] = useState('spark');
        const [formActionRoute, setFormActionRoute] = useState('plugins');
        const [formActionPanelId, setFormActionPanelId] = useState('');
        const [formActionSectionId, setFormActionSectionId] = useState('');
        const [formActionSectionLabel, setFormActionSectionLabel] = useState('');
        const [formActionSelector, setFormActionSelector] = useState('');
        const [formActionFallbackPanelId, setFormActionFallbackPanelId] = useState('');
        const [formActionTabId, setFormActionTabId] = useState('');
        const [formActionTabLabel, setFormActionTabLabel] = useState('');
        const [formActionBundleName, setFormActionBundleName] = useState('');
        const [formActionPanelMode, setFormActionPanelMode] = useState('web');
        const [formActionPanelWidth, setFormActionPanelWidth] = useState('460');
        const [formActionPanelHeight, setFormActionPanelHeight] = useState('500');
        const [formActionField, setFormActionField] = useState('enabled');
        const [formActionPrompt, setFormActionPrompt] = useState('');
        const [formActionCmd, setFormActionCmd] = useState('');
        const [formActionTargetApp, setFormActionTargetApp] = useState('');
        const [formActionTooltip, setFormActionTooltip] = useState('');
        const [formActionToggleUrl, setFormActionToggleUrl] = useState('');
        const [formErr, setFormErr] = useState('');
        const [saving, setSaving] = useState(false);

        useEffect(() => {
          if (!modalApp) return;
          setFormErr('');
          setSaving(false);

          if (modalApp.mode === 'edit' && modalApp.widget) {
            const w = modalApp.widget;
            setModalTab('widget');
            setFormName(w.name || '');
            setFormWidgetSource(w.source || 'http');
            setFormUrl(w.url || '');
            setFormWidgetCmd(w.command || '');
            setFormCwd(w.cwd || '~');
            setFormWidgetTpl(w.template || '');
            setFormWidgetWarn(w.warnWhen || '');
            setFormWidgetInterval(String(Math.round((w.intervalMs || 10000) / 1000)));
            setFormWidgetVal(w.value || '');
            setFormWidgetTone(w.tone || 'info');
            return;
          }

          if (modalApp.mode === 'edit' && modalApp.action) {
            const a = modalApp.action;
            const t = a.target || {};
            setModalTab('action');
            setFormName(a.name || '');
            setFormActionIcon(a.icon || 'spark');
            setFormActionType(t.type || 'dsh-nav');
            setFormActionRoute(t.route || 'plugins');
            setFormActionPanelId(t.panelId || '');
            setFormActionSectionId(t.sectionId || '');
            setFormActionSectionLabel(t.sectionLabel || '');
            setFormActionSelector(t.selector || '');
            setFormActionFallbackPanelId(t.fallbackPanelId || '');
            setFormActionTabId(t.tabId || '');
            setFormActionTabLabel(t.tabLabel || '');
            setFormActionBundleName(t.bundleName || '');
            setFormActionPanelMode(t.panelMode || 'web');
            setFormActionPanelWidth(String(t.width || (t.panelMode === 'web' ? 460 : 360)));
            setFormActionPanelHeight(String(t.height || (t.panelMode === 'web' ? 500 : 340)));
            setFormUrl(t.url || t.getUrl || '');
            setFormActionField(t.field || 'enabled');
            setFormActionPrompt(t.prompt || '');
            setFormActionCmd(t.command || '');
            setFormCwd(t.cwd || '~');
            setFormActionTargetApp(t.appId || 'workbench');
            setFormActionTooltip(a.tooltip || '');
            setFormActionToggleUrl(t.toggleUrl && t.toggleUrl !== (t.getUrl || t.url) ? t.toggleUrl : '');
            return;
          }

          if (modalApp.mode === 'edit' && modalApp.app) {
            const a = modalApp.app;
            const tab = a.kind === 'terminal'
              ? 'terminal'
              : (isLocalWebUrl(a.url) ? 'local-web' : 'online-web');
            setModalTab(tab);
            setFormName(a.name || '');
            setFormUrl(a.url || '');
            setFormRestartCmd(a.restartCmd || '');
            setFormCwd(a.cwd || '~');
            setFormInitCmd(a.initCmd || '');
            return;
          }

          // Add mode defaults
          setModalTab(modalApp.category || 'local-web');
          setFormName('');
          setFormUrl('');
          setFormRestartCmd('');
          setFormCwd('~');
          setFormInitCmd('');
          setFormWidgetSource('http');
          setFormWidgetCmd('');
          setFormWidgetTpl('');
          setFormWidgetWarn('');
          setFormWidgetInterval('10');
          setFormWidgetVal('');
          setFormWidgetTone('info');
          setFormActionType('dsh-nav');
          setFormActionIcon('spark');
          setFormActionRoute('plugins');
          setFormActionPanelId('');
          setFormActionSectionId('');
          setFormActionSectionLabel('');
          setFormActionSelector('');
          setFormActionFallbackPanelId('');
          setFormActionTabId('');
          setFormActionTabLabel('');
          setFormActionBundleName('');
          setFormActionPanelMode('web');
          setFormActionPanelWidth('460');
          setFormActionPanelHeight('500');
          setFormActionField('enabled');
          setFormActionPrompt('');
          setFormActionCmd('');
          setFormActionTargetApp(apps[0]?.id || 'workbench');
          setFormActionTooltip('');
          setFormActionToggleUrl('');

          // Refresh live plugin discovery catalog whenever Add modal opens
          if (modalApp.mode === 'add') {
            void fetch(`${API}/catalog`, { credentials: 'include' })
              .then((r) => (r.ok ? r.json() : null))
              .then((data) => {
                if (data?.ok && data.catalog) {
                  store.setSnapshot({ catalog: data.catalog });
                }
              })
              .catch(() => {});
          }
        }, [modalApp]);

        async function handleModalSubmit(ev) {
          ev.preventDefault();
          setSaving(true);
          setFormErr('');
          try {
            if (modalTab === 'widget') {
              const curWidgets = [...(snapshot.config?.widgets || [])];
              const intervalSec = Math.max(3, Number(formWidgetInterval) || 10);
              const payload = {
                name: formName.trim() || '指标',
                source: formWidgetSource,
                url: formWidgetSource === 'http' ? formUrl.trim() : undefined,
                command: formWidgetSource === 'command' ? formWidgetCmd.trim() : undefined,
                cwd: formWidgetSource === 'command' ? (formCwd.trim() || '~') : undefined,
                template: formWidgetTpl.trim(),
                warnWhen: formWidgetWarn.trim(),
                intervalMs: intervalSec * 1000,
                value: formWidgetSource === 'manual' ? (formWidgetVal.trim() || '--') : undefined,
                tone: formWidgetTone,
              };
              if (formWidgetSource === 'http' && !payload.url) {
                setFormErr('请输入接口地址（支持相对路径如 /api/status 或完整 URL）');
                setSaving(false);
                return;
              }
              if (formWidgetSource === 'command' && !payload.command) {
                setFormErr('请输入要定时执行的本机命令');
                setSaving(false);
                return;
              }
              if (modalApp.mode === 'edit' && modalApp.widget) {
                const idx = curWidgets.findIndex((w) => w.id === modalApp.widget.id);
                if (idx >= 0) curWidgets[idx] = { ...curWidgets[idx], ...payload };
              } else {
                curWidgets.push({ id: `widget-${Date.now().toString(36)}`, ...payload });
              }
              await store.saveConfig({ widgets: curWidgets });
              store.setUi({ modalApp: null });
              showToast(modalApp.mode === 'edit' ? '指标已更新' : '已添加到右侧指标区', 'info');
              return;
            }

            if (modalTab === 'action') {
              const curActions = [...(snapshot.config?.actions || [])];
              const target = { type: formActionType };
              if (formActionType === 'dsh-nav') {
                const route = formActionRoute || 'plugins';
                target.route = route;
                if (route === 'main-panel') {
                  if (!formActionPanelId.trim()) {
                    setFormErr('请输入主视图面板 ID（如 plugins / custom-panel）');
                    setSaving(false);
                    return;
                  }
                  target.panelId = formActionPanelId.trim();
                } else if (route === 'settings') {
                  if (formActionSectionId.trim()) target.sectionId = formActionSectionId.trim();
                  if (formActionSectionLabel.trim()) target.sectionLabel = formActionSectionLabel.trim();
                } else if (route === 'plugin-bundle') {
                  if (!formActionBundleName.trim()) {
                    setFormErr('请输入目标插件包名（如 dsh-geek-archive）');
                    setSaving(false);
                    return;
                  }
                  target.bundleName = formActionBundleName.trim();
                } else if (route === 'plugin-tab') {
                  const lbl = formActionTabLabel.trim() || formActionTabId.trim();
                  if (!lbl) {
                    setFormErr('请输入目标页签名称或 ID');
                    setSaving(false);
                    return;
                  }
                  target.tabLabel = lbl;
                  target.tabId = formActionTabId.trim() || lbl;
                } else if (route === 'right-tab') {
                  if (!formActionTabId.trim()) {
                    setFormErr('请输入右侧栏页签 ID（如 files / browser / terminal）');
                    setSaving(false);
                    return;
                  }
                  target.tabId = formActionTabId.trim();
                  if (formActionSelector.trim()) target.selector = formActionSelector.trim();
                  if (formActionFallbackPanelId.trim()) target.fallbackPanelId = formActionFallbackPanelId.trim();
                } else if (route === 'slot-toggle') {
                  if (!formActionSelector.trim()) {
                    setFormErr('请输入目标槽位按钮的 CSS 选择器（如 .my-plugin-btn）');
                    setSaving(false);
                    return;
                  }
                  target.selector = formActionSelector.trim();
                }
              } else if (formActionType === 'panel-popover') {
                target.panelMode = formActionPanelMode || 'web';
                if (target.panelMode === 'command') {
                  if (!formActionCmd.trim()) {
                    setFormErr('请输入弹出面板要执行的本机命令');
                    setSaving(false);
                    return;
                  }
                  target.command = formActionCmd.trim();
                  target.cwd = formCwd.trim() || '~';
                } else {
                  const u = formUrl.trim();
                  if (!u) {
                    setFormErr(target.panelMode === 'json' ? '请输入状态接口地址（如 /my-plugin/status）' : '请输入浮窗网页地址（如 http://127.0.0.1:8080/）');
                    setSaving(false);
                    return;
                  }
                  target.url = u;
                }
                const pw = Number(formActionPanelWidth);
                const ph = Number(formActionPanelHeight);
                if (Number.isFinite(pw) && pw >= 280) target.width = Math.round(pw);
                if (Number.isFinite(ph) && ph >= 180) target.height = Math.round(ph);
              } else if (formActionType === 'http-action' || formActionType === 'http-toggle') {
                const u = formUrl.trim();
                if (!u) {
                  setFormErr('请输入插件路由或接口地址（如 /my-plugin/toggle）');
                  setSaving(false);
                  return;
                }
                target.url = u;
                if (formActionType === 'http-toggle') {
                  target.getUrl = u;
                  if (formActionToggleUrl.trim()) target.toggleUrl = formActionToggleUrl.trim();
                  target.field = formActionField.trim() || 'enabled';
                } else {
                  target.method = 'POST';
                }
              } else if (formActionType === 'prompt') {
                if (!formActionPrompt.trim()) {
                  setFormErr('请输入点击按钮后发送的预设指令');
                  setSaving(false);
                  return;
                }
                target.prompt = formActionPrompt.trim();
                target.newSession = true;
              } else if (formActionType === 'open-app') {
                const targetAppId = formActionTargetApp || 'workbench';
                target.appId = targetAppId;
              } else if (formActionType === 'command') {
                if (!formActionCmd.trim()) {
                  setFormErr('请输入要执行的本机命令');
                  setSaving(false);
                  return;
                }
                target.command = formActionCmd.trim();
                target.cwd = formCwd.trim() || '~';
              }
              const payload = {
                name: formName.trim() || '快捷按钮',
                icon: formActionIcon || 'spark',
                ...(formActionTooltip.trim() ? { tooltip: formActionTooltip.trim() } : {}),
                target,
              };
              if (modalApp.mode === 'edit' && modalApp.action) {
                const idx = curActions.findIndex((a) => a.id === modalApp.action.id);
                if (idx >= 0) curActions[idx] = { ...curActions[idx], ...payload };
              } else {
                curActions.push({ id: `act-${Date.now().toString(36)}`, ...payload });
              }
              await store.saveConfig({ actions: curActions });
              store.setUi({ modalApp: null });
              showToast(modalApp.mode === 'edit' ? '插件按钮已更新' : '插件按钮已添加到左侧', 'info');
              return;
            }

            // App tabs: local-web | online-web | terminal
            const isTerm = modalTab === 'terminal';
            const rawUrl = formUrl.trim();
            if (!isTerm && !rawUrl) {
              setFormErr(modalTab === 'local-web'
                ? '请输入本地服务地址（如 http://127.0.0.1:5173）'
                : '请输入线上网页地址（如 https://chat.deepseek.com/）');
              setSaving(false);
              return;
            }
            const curApps = [...apps];
            const preservedKind = modalApp.mode === 'edit' && modalApp.app?.kind === 'piweb' ? 'piweb' : 'web';
            const nextPayload = isTerm
              ? {
                name: formName.trim(),
                kind: 'terminal',
                cwd: formCwd.trim() || '~',
                initCmd: formInitCmd.trim(),
              }
              : {
                name: formName.trim(),
                url: rawUrl,
                kind: preservedKind,
                restartCmd: modalTab === 'local-web' ? formRestartCmd.trim() : '',
              };

            if (modalApp.mode === 'edit' && modalApp.app) {
              const idx = curApps.findIndex((a) => a.id === modalApp.app.id);
              if (idx >= 0) curApps[idx] = { ...curApps[idx], ...nextPayload };
            } else {
              curApps.push({ id: `${isTerm ? 'term' : 'app'}-${Date.now().toString(36)}`, ...nextPayload });
            }
            const prevUrl = modalApp.mode === 'edit' && modalApp.app && !isTerm ? modalApp.app.url : '';
            const saved = await store.saveConfig({ apps: curApps });
            store.setUi({ modalApp: null });
            if (prevUrl && modalApp.app?.id) {
              const savedUrl = saved?.apps?.find((a) => a.id === modalApp.app.id)?.url || rawUrl;
              if (savedUrl && savedUrl !== prevUrl) {
                onAppUrlChanged?.(modalApp.app.id, savedUrl);
              }
            }
            if (modalApp.mode === 'add' && saved?.apps?.length) {
              store.selectApp(saved.apps[saved.apps.length - 1].id);
            }
          } catch (err) {
            setFormErr(err?.message || '保存失败');
          } finally {
            setSaving(false);
          }
        }

        return h(
            'div',
            {
              className: 'dockbar-backdrop',
              'data-dockbar': 'modal',
              'data-shortcut-modal': '1',
              onPointerDown: (ev) => {
                if (ev.target === ev.currentTarget) store.setUi({ modalApp: null });
              },
            },
            h(
              'form',
              {
                className: 'dockbar-modal',
                style: { width: '440px' },
                onSubmit: handleModalSubmit,
              },
              h('h3', null, modalApp.mode === 'edit'
                ? (modalTab === 'widget'
                  ? '编辑数据显示'
                  : (modalTab === 'action' ? '编辑插件按钮' : (modalTab === 'terminal' ? '编辑终端' : '编辑应用')))
                : '添加到底栏'),
              modalApp.mode === 'add' && h(
                'div',
                { className: 'dockbar-seg-tabs', role: 'tablist' },
                MODAL_TABS.map(([tabKey, tabLabel]) => h('button', {
                  key: tabKey,
                  type: 'button',
                  role: 'tab',
                  'aria-selected': modalTab === tabKey,
                  className: `dockbar-seg-tab ${modalTab === tabKey ? 'is-active' : ''}`,
                  onClick: () => {
                    if (tabKey === modalTab) return;
                    setModalTab(tabKey);
                    setFormName('');
                    setFormUrl('');
                    setFormRestartCmd('');
                    setFormCwd('~');
                    setFormInitCmd('');
                    setFormWidgetSource('http');
                    setFormWidgetCmd('');
                    setFormWidgetTpl('');
                    setFormWidgetWarn('');
                    setFormWidgetInterval('10');
                    setFormWidgetVal('');
                    setFormWidgetTone('info');
                    setFormActionType('dsh-nav');
                    setFormActionIcon('spark');
                    setFormActionRoute('plugins');
                    setFormActionPanelId('');
                    setFormActionSectionId('');
                    setFormActionSectionLabel('');
                    setFormActionSelector('');
                    setFormActionFallbackPanelId('');
                    setFormActionTabId('');
                    setFormActionTabLabel('');
                    setFormActionBundleName('');
                    setFormActionPanelMode('web');
                    setFormActionPanelWidth('460');
                    setFormActionPanelHeight('500');
                    setFormActionField('enabled');
                    setFormActionPrompt('');
                    setFormActionCmd('');
                    setFormActionTargetApp(apps[0]?.id || 'workbench');
                    setFormActionTooltip('');
                    setFormActionToggleUrl('');
                    setFormErr('');
                  },
                }, tabLabel)),
              ),
              modalApp.mode === 'add' && modalTab !== 'action' && (() => {
                const base = PRESETS_BY_TAB[modalTab] || [];
                const merged = modalTab === 'widget'
                  ? [...(snapshot.catalog?.suggestedWidgets || []), ...base]
                  : base;
                if (merged.length === 0) return null;
                return h(
                  'div',
                  { className: 'dockbar-presets' },
                  merged.map((p) => h('button', {
                    key: p.key || p.name,
                    type: 'button',
                    className: `dockbar-stage-chip-btn ${p.packageName ? 'dockbar-chip-plugin' : ''}`,
                    title: p.packageName ? `来自已安装插件 ${p.packageName}` : p.name,
                    onClick: () => {
                      setFormErr('');
                      setFormName(p.name || '');
                      if (modalTab === 'local-web' || modalTab === 'online-web') {
                        setFormUrl(p.url || '');
                        setFormRestartCmd(p.restartCmd || '');
                      } else if (modalTab === 'terminal') {
                        setFormCwd(p.cwd || '~');
                        setFormInitCmd(p.initCmd || '');
                      } else if (modalTab === 'widget') {
                        setFormWidgetSource(p.source || 'http');
                        setFormUrl(p.url || '');
                        setFormWidgetCmd(p.command || '');
                        setFormCwd(p.cwd || '~');
                        setFormWidgetTpl(p.template || '');
                        setFormWidgetWarn(p.warnWhen || '');
                        setFormWidgetInterval(String(Math.max(3, Math.round((p.intervalMs || 10000) / 1000))));
                        setFormWidgetVal(p.value || '');
                        setFormWidgetTone(p.tone || 'info');
                      }
                    },
                  }, `+ ${p.name}`)),
                );
              })(),
              modalApp.mode === 'add' && modalTab === 'action' && (() => {
                const hostSuggested = snapshot.catalog?.suggestedActions || [];
                const liveSuggested = store.getState()?.ui?.liveCatalogActions || [];
                const targetSig = (t) => {
                  if (!t || typeof t !== 'object') return '';
                  return [t.type, t.route, t.panelId, t.tabId, t.sectionId, t.bundleName, t.selector, t.url].filter(Boolean).join(':');
                };
                const seenSigs = new Set(hostSuggested.map((a) => targetSig(a.target)).filter(Boolean));
                const mergedSuggested = [...hostSuggested];
                for (const live of liveSuggested) {
                  const sig = targetSig(live.target);
                  if (sig && seenSigs.has(sig)) continue;
                  if (sig) seenSigs.add(sig);
                  mergedSuggested.push(live);
                }
                const pluginActs = mergedSuggested.filter((a) => a.group === 'plugin');
                const workbenchActs = mergedSuggested.filter((a) => a.group !== 'plugin');
                const behaviorTag = (item) => {
                  const b = item.behavior
                    || (item.target?.type === 'http-toggle' ? 'toggle'
                      : (item.target?.type === 'panel-popover' ? 'popover'
                        : (item.target?.type === 'dsh-nav' && item.target?.route !== 'new-session'
                          ? (item.target?.route === 'toggle-sidebar' ? 'toggle' : 'panel')
                          : 'action')));
                  if (b === 'toggle') return { text: '开关', cls: 'is-toggle' };
                  if (b === 'panel') return { text: '面板', cls: 'is-panel' };
                  if (b === 'popover') return { text: '浮窗', cls: 'is-popover' };
                  return null;
                };
                const applySuggested = (item) => {
                  const t = item.target || {};
                  setFormErr('');
                  setFormName(item.name || '');
                  setFormActionIcon(item.icon || 'spark');
                  setFormActionTooltip(item.tooltip || '');
                  setFormActionType(t.type || 'dsh-nav');
                  setFormActionRoute(t.route || 'plugins');
                  setFormActionPanelId(t.panelId || '');
                  setFormActionSectionId(t.sectionId || '');
                  setFormActionSectionLabel(t.sectionLabel || '');
                  setFormActionSelector(t.selector || '');
                  setFormActionFallbackPanelId(t.fallbackPanelId || '');
                  setFormActionTabId(t.tabId || '');
                  setFormActionTabLabel(t.tabLabel || '');
                  setFormActionBundleName(t.bundleName || '');
                  setFormActionPanelMode(t.panelMode || 'web');
                  setFormActionPanelWidth(String(t.width || (t.panelMode === 'web' ? 460 : 360)));
                  setFormActionPanelHeight(String(t.height || (t.panelMode === 'web' ? 500 : 340)));
                  const primaryUrl = t.getUrl || t.url || '';
                  setFormUrl(primaryUrl);
                  setFormActionToggleUrl(t.toggleUrl && t.toggleUrl !== primaryUrl ? t.toggleUrl : '');
                  setFormActionField(t.field || 'enabled');
                  setFormActionPrompt(t.prompt || '');
                  setFormActionCmd(t.command || '');
                  setFormCwd(t.cwd || '~');
                  setFormActionTargetApp(t.appId || apps[0]?.id || 'workbench');
                };
                const renderChip = (item, isPlugin) => {
                  const tag = behaviorTag(item);
                  return h('button', {
                    key: item.key || item.name,
                    type: 'button',
                    className: `dockbar-stage-chip-btn ${isPlugin ? 'dockbar-chip-plugin' : ''}`,
                    title: item.tooltip || item.packageName || item.name,
                    onClick: () => applySuggested(item),
                  },
                    `+ ${item.name}`,
                    tag && h('span', { className: `dockbar-chip-tag ${tag.cls}` }, tag.text),
                  );
                };
                return h(
                  React.Fragment,
                  null,
                  pluginActs.length > 0 && h(
                    'div',
                    { className: 'dockbar-preset-group' },
                    h('div', { className: 'dockbar-preset-label' },
                      h('span', null, `已安装插件 (${pluginActs.length})`),
                      h('span', null, '点击自动填充 · 支持开关/面板收起'),
                    ),
                    h(
                      'div',
                      { className: 'dockbar-presets', style: { marginBottom: 0 } },
                      pluginActs.map((item) => renderChip(item, true)),
                    ),
                  ),
                  workbenchActs.length > 0 && h(
                    'div',
                    { className: 'dockbar-preset-group' },
                    h('div', { className: 'dockbar-preset-label' }, h('span', null, 'DSH 工作台入口')),
                    h(
                      'div',
                      { className: 'dockbar-presets', style: { marginBottom: 0 } },
                      workbenchActs.map((item) => renderChip(item, false)),
                    ),
                  ),
                );
              })(),

              // Common Name Field
              h(
                'div',
                { className: 'dockbar-field' },
                h('label', null, '名称'),
                h('input', {
                  value: formName,
                  onChange: (ev) => setFormName(ev.target.value),
                  placeholder: modalTab === 'terminal'
                    ? '如 终端、Claude、构建日志'
                    : (modalTab === 'widget'
                      ? '如 本机内存、余额、待办数'
                      : (modalTab === 'action' ? '如 插件管理、设置、新建对话' : '留空将自动按地址命名')),
                }),
              ),

              // Tab 1 & 2: Local Web / Online Web
              (modalTab === 'local-web' || modalTab === 'online-web') && h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, modalTab === 'local-web' ? '本地服务地址' : '线上网页地址'),
                  h('input', {
                    value: formUrl,
                    onChange: (ev) => setFormUrl(ev.target.value),
                    placeholder: modalTab === 'local-web' ? 'http://127.0.0.1:5173/' : 'https://chat.deepseek.com/',
                    autoFocus: true,
                  }),
                ),
                modalTab === 'local-web' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '重启命令（可选）'),
                  h('input', {
                    value: formRestartCmd,
                    onChange: (ev) => setFormRestartCmd(ev.target.value),
                    placeholder: '可选：自定义本机服务启动或重启命令',
                  }),
                ),
              ),

              // Tab 3: Terminal
              modalTab === 'terminal' && h(
                React.Fragment,
                null,
                h('div', { className: 'dockbar-hint' }, '跨会话全局常驻终端（与右侧边栏临时会话终端互补），切会话不断，支持持久化目录、自动命令与多 Agent CLI 编排。'),
                h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '工作目录'),
                  h('input', {
                    value: formCwd,
                    onChange: (ev) => setFormCwd(ev.target.value),
                    placeholder: '~ 或项目绝对路径',
                    autoFocus: true,
                  }),
                ),
                h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '启动后自动执行命令（可选）'),
                  h('input', {
                    value: formInitCmd,
                    onChange: (ev) => setFormInitCmd(ev.target.value),
                    placeholder: '留空打开交互 Shell；也可填 claude / codex / pi / npm run dev',
                  }),
                ),
              ),

              // Tab 4: Data Display Widget
              modalTab === 'widget' && h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'dockbar-modal-grid' },
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '数据来源'),
                    h(
                      'select',
                      { value: formWidgetSource, onChange: (ev) => setFormWidgetSource(ev.target.value) },
                      h('option', { value: 'http' }, 'HTTP 接口 (JSON/文本)'),
                      h('option', { value: 'command' }, '本机 Shell 命令'),
                      h('option', { value: 'manual' }, '手动 / 对话动态写入'),
                    ),
                  ),
                  formWidgetSource !== 'manual'
                    ? h(
                      'div',
                      { className: 'dockbar-field' },
                      h('label', null, '刷新周期（秒）'),
                      h('input', {
                        type: 'number',
                        min: 3,
                        value: formWidgetInterval,
                        onChange: (ev) => setFormWidgetInterval(ev.target.value),
                      }),
                    )
                    : h(
                      'div',
                      { className: 'dockbar-field' },
                      h('label', null, '色调'),
                      h(
                        'select',
                        { value: formWidgetTone, onChange: (ev) => setFormWidgetTone(ev.target.value) },
                        h('option', { value: 'neutral' }, '中性'),
                        h('option', { value: 'info' }, '蓝色信息'),
                        h('option', { value: 'ok' }, '绿色正常'),
                        h('option', { value: 'warn' }, '琥珀提醒'),
                        h('option', { value: 'error' }, '红色告警'),
                      ),
                    ),
                ),
                formWidgetSource === 'http' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '接口地址（支持相对路径如 /api/metrics）'),
                  h('input', {
                    value: formUrl,
                    onChange: (ev) => setFormUrl(ev.target.value),
                    placeholder: '/api/status 或 http://127.0.0.1:8080/metrics',
                  }),
                ),
                formWidgetSource === 'command' && h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '本机命令'),
                    h('input', {
                      value: formWidgetCmd,
                      onChange: (ev) => setFormWidgetCmd(ev.target.value),
                      placeholder: '如 uptime | awk \'{print $1}\' 或自定义脚本',
                    }),
                  ),
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '工作目录'),
                    h('input', {
                      value: formCwd,
                      onChange: (ev) => setFormCwd(ev.target.value),
                      placeholder: '~',
                    }),
                  ),
                ),
                formWidgetSource === 'manual' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '显示文本（后续也可让 DSH 对话随时更新）'),
                  h('input', {
                    value: formWidgetVal,
                    onChange: (ev) => setFormWidgetVal(ev.target.value),
                    placeholder: '如 3/5 已完成',
                  }),
                ),
                formWidgetSource !== 'manual' && h(
                  'div',
                  { className: 'dockbar-modal-grid' },
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '显示模板（可选）'),
                    h('input', {
                      value: formWidgetTpl,
                      onChange: (ev) => setFormWidgetTpl(ev.target.value),
                      placeholder: '如 内存 {{memPct}}%',
                    }),
                  ),
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '告警条件（可选）'),
                    h('input', {
                      value: formWidgetWarn,
                      onChange: (ev) => setFormWidgetWarn(ev.target.value),
                      placeholder: '如 memPct >= 85',
                    }),
                  ),
                ),
              ),

              // Tab 5: DSH Plugin Button
              modalTab === 'action' && h(
                React.Fragment,
                null,
                h(
                  'div',
                  { className: 'dockbar-modal-grid' },
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '动作类型'),
                      h(
                        'select',
                        { value: formActionType, onChange: (ev) => setFormActionType(ev.target.value) },
                        h('option', { value: 'dsh-nav' }, '工作台面板 / 界面开关（点开再点收起）'),
                        h('option', { value: 'http-toggle' }, '插件状态开关（ON / OFF 切换）'),
                        h('option', { value: 'panel-popover' }, '底栏弹出浮窗面板（网页 / 接口 / 命令）'),
                        h('option', { value: 'http-action' }, '调用插件 HTTP 路由'),
                        h('option', { value: 'prompt' }, '触发预设对话指令'),
                        h('option', { value: 'open-app' }, '切换到底栏应用'),
                        h('option', { value: 'command' }, '执行本机命令'),
                      ),
                  ),
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '图标'),
                    h(
                      'select',
                      { value: formActionIcon, onChange: (ev) => setFormActionIcon(ev.target.value) },
                      h('option', { value: 'spark' }, '星标'),
                      h('option', { value: 'store' }, '市场/插件'),
                      h('option', { value: 'shield' }, '盾牌'),
                      h('option', { value: 'printer' }, '打印'),
                      h('option', { value: 'bolt' }, '闪电'),
                      h('option', { value: 'command' }, '命令'),
                      h('option', { value: 'sliders' }, '控制'),
                      h('option', { value: 'globe' }, '浏览/网页'),
                      h('option', { value: 'play' }, '运行'),
                      h('option', { value: 'terminal' }, '终端'),
                      h('option', { value: 'plus' }, '新建/加号'),
                      h('option', { value: 'refresh' }, '刷新'),
                      h('option', { value: 'bell' }, '通知'),
                    ),
                  ),
                ),
                formActionType === 'dsh-nav' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '目标面板 / 界面（再次点击自动收起）'),
                  h(
                    'select',
                    { value: formActionRoute, onChange: (ev) => setFormActionRoute(ev.target.value) },
                    h('option', { value: 'main-panel' }, '主视图面板（如好友 / 知识库）'),
                    h('option', { value: 'right-tab' }, '右侧栏页签（展开 / 收起）'),
                    h('option', { value: 'settings' }, '工作台设置 / 指定设置分区'),
                    h('option', { value: 'plugins' }, '插件管理页'),
                    h('option', { value: 'plugin-tab' }, '插件页指定页签'),
                    h('option', { value: 'plugin-bundle' }, '指定插件详情/配置页'),
                    h('option', { value: 'toggle-sidebar' }, '左侧栏开关'),
                    h('option', { value: 'slot-toggle' }, '触发工作台槽位按钮（CSS 选择器）'),
                    h('option', { value: 'new-session' }, '新建对话会话'),
                  ),
                ),
                formActionType === 'dsh-nav' && formActionRoute === 'main-panel' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '主视图面板 ID'),
                  h('input', {
                    value: formActionPanelId,
                    onChange: (ev) => setFormActionPanelId(ev.target.value),
                    placeholder: '如 plugins / custom-panel',
                  }),
                ),
                formActionType === 'dsh-nav' && formActionRoute === 'settings' && h(
                  'div',
                  { className: 'dockbar-modal-grid' },
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '指定设置分区 ID（可选）'),
                    h('input', {
                      value: formActionSectionId,
                      onChange: (ev) => setFormActionSectionId(ev.target.value),
                      placeholder: '留空打开默认设置；如 archive-manager',
                    }),
                  ),
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '分区显示名（可选）'),
                    h('input', {
                      value: formActionSectionLabel,
                      onChange: (ev) => setFormActionSectionLabel(ev.target.value),
                      placeholder: '如 归档管理 / Agent 内核',
                    }),
                  ),
                ),
                formActionType === 'dsh-nav' && formActionRoute === 'plugin-bundle' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '目标插件包名'),
                  h('input', {
                    value: formActionBundleName,
                    onChange: (ev) => setFormActionBundleName(ev.target.value),
                    placeholder: '如 dsh-geek-archive / dsh-geek-sidebar',
                  }),
                ),
                formActionType === 'dsh-nav' && (formActionRoute === 'right-tab' || formActionRoute === 'plugin-tab') && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, formActionRoute === 'plugin-tab' ? '目标页签名称或 ID' : '右侧栏页签 ID'),
                  h('input', {
                    value: formActionRoute === 'plugin-tab' ? (formActionTabLabel || formActionTabId) : formActionTabId,
                    onChange: (ev) => {
                      if (formActionRoute === 'plugin-tab') {
                        setFormActionTabLabel(ev.target.value);
                        setFormActionTabId(ev.target.value);
                      } else {
                        setFormActionTabId(ev.target.value);
                      }
                    },
                    placeholder: formActionRoute === 'plugin-tab' ? '如 发现 / 已安装' : '如 files / terminal / browser',
                  }),
                ),
                formActionType === 'dsh-nav' && formActionRoute === 'slot-toggle' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '槽位按钮 CSS 选择器'),
                  h('input', {
                    value: formActionSelector,
                    onChange: (ev) => setFormActionSelector(ev.target.value),
                    placeholder: '如 .my-plugin-btn / [data-plugin-toggle]',
                  }),
                ),
                formActionType === 'panel-popover' && h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'dockbar-modal-grid' },
                    h(
                      'div',
                      { className: 'dockbar-field' },
                      h('label', null, '浮窗内容类型'),
                      h(
                        'select',
                        { value: formActionPanelMode, onChange: (ev) => setFormActionPanelMode(ev.target.value) },
                        h('option', { value: 'web' }, '网页 / 本地页面浮窗'),
                        h('option', { value: 'json' }, 'HTTP 接口状态卡片'),
                        h('option', { value: 'command' }, '本机命令输出卡片'),
                      ),
                    ),
                    h(
                      'div',
                      { className: 'dockbar-field' },
                      h('label', null, '浮窗尺寸 (宽 × 高 px)'),
                      h(
                        'div',
                        { style: { display: 'grid', gridTemplateColumns: '1fr 1fr', gap: '6px' } },
                        h('input', {
                          type: 'number',
                          min: 280,
                          max: 920,
                          value: formActionPanelWidth,
                          onChange: (ev) => setFormActionPanelWidth(ev.target.value),
                          placeholder: '460',
                        }),
                        h('input', {
                          type: 'number',
                          min: 180,
                          max: 760,
                          value: formActionPanelHeight,
                          onChange: (ev) => setFormActionPanelHeight(ev.target.value),
                          placeholder: '500',
                        }),
                      ),
                    ),
                  ),
                  formActionPanelMode === 'command'
                    ? h(
                      'div',
                      { className: 'dockbar-field' },
                      h('label', null, '本机命令'),
                      h('input', {
                        value: formActionCmd,
                        onChange: (ev) => setFormActionCmd(ev.target.value),
                        placeholder: '如 git status -sb 或 uptime',
                      }),
                    )
                    : h(
                      'div',
                      { className: 'dockbar-field' },
                      h('label', null, formActionPanelMode === 'json' ? '接口路由或 URL' : '浮窗网页地址'),
                      h('input', {
                        value: formUrl,
                        onChange: (ev) => setFormUrl(ev.target.value),
                        placeholder: formActionPanelMode === 'json' ? '如 /my-plugin/status 或 http://127.0.0.1:.../status' : '如 http://127.0.0.1:5173/ 或 https://...',
                      }),
                    ),
                ),
                (formActionType === 'http-toggle' || formActionType === 'http-action') && h(
                  React.Fragment,
                  null,
                  h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '插件路由或接口地址'),
                    h('input', {
                      value: formUrl,
                      onChange: (ev) => setFormUrl(ev.target.value),
                      placeholder: '如 /my-plugin/toggle 或 http://127.0.0.1:...',
                    }),
                  ),
                  formActionType === 'http-toggle' && h(
                    'div',
                    { className: 'dockbar-field' },
                    h('label', null, '布尔状态字段名'),
                    h('input', {
                      value: formActionField,
                      onChange: (ev) => setFormActionField(ev.target.value),
                      placeholder: '默认 enabled',
                    }),
                  ),
                ),
                formActionType === 'prompt' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '点击后填入的对话指令'),
                  h('input', {
                    value: formActionPrompt,
                    onChange: (ev) => setFormActionPrompt(ev.target.value),
                    placeholder: '如 帮我汇总今天的待办事项',
                  }),
                ),
                formActionType === 'open-app' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '目标应用'),
                  h(
                    'select',
                    { value: formActionTargetApp || 'workbench', onChange: (ev) => setFormActionTargetApp(ev.target.value) },
                    h('option', { value: 'workbench' }, '工作台'),
                    apps.map((a) => h('option', { key: a.id, value: a.id }, a.name)),
                  ),
                ),
                formActionType === 'command' && h(
                  'div',
                  { className: 'dockbar-field' },
                  h('label', null, '本机命令'),
                  h('input', {
                    value: formActionCmd,
                    onChange: (ev) => setFormActionCmd(ev.target.value),
                    placeholder: '如 open -a Terminal',
                  }),
                ),
              ),

              formErr && h('div', { style: { color: '#ef4444', fontSize: '12px', marginBottom: '6px' } }, formErr),
              h(
                'div',
                { className: 'dockbar-modal-foot' },
                modalApp.mode === 'edit'
                  ? h('button', {
                    type: 'button',
                    className: 'dockbar-stage-chip-btn',
                    style: { color: '#ef4444' },
                    onClick: () => {
                      if (modalApp.widget) void onDeleteWidget(modalApp.widget);
                      else if (modalApp.action) void onDeleteAction(modalApp.action);
                      else if (modalApp.app) void onDeleteApp(modalApp.app);
                    },
                  }, '删除')
                  : h('span'),
                h(
                  'div',
                  { style: { display: 'flex', gap: '8px' } },
                  h('button', {
                    type: 'button',
                    className: 'dockbar-stage-chip-btn',
                    onClick: () => store.setUi({ modalApp: null }),
                  }, '取消'),
                  h('button', {
                    type: 'submit',
                    disabled: saving,
                    className: 'dockbar-stage-chip-btn is-primary',
                  }, saving ? '保存中…' : '保存'),
                ),
              ),
            ),
        );
      }
      /** Overlay mounted in `shell.overlay`: Keep-alive Multi-App Stage + Notification Popover + App Modal + Context Menu. */
      function formatPopoverValue(val) {
        if (val === null) return 'null';
        if (val === undefined) return '--';
        if (typeof val === 'boolean') return val ? '已开启 (true)' : '已关闭 (false)';
        if (typeof val === 'number' || typeof val === 'string') return String(val);
        try {
          return JSON.stringify(val, null, 2);
        } catch {
          return String(val);
        }
      }

      function DockActionPanelPopover({ panel, onClose }) {
        const [loading, setLoading] = useState(panel.panelMode !== 'web');
        const [error, setError] = useState('');
        const [payload, setPayload] = useState(null);
        const [reloadNonce, setReloadNonce] = useState(0);
        const webElRef = useRef(null);

        const loadData = useCallback(async () => {
          if (panel.panelMode === 'web') return;
          setLoading(true);
          setError('');
          try {
            const res = await fetch(`${API}/action/panel-data`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ actionId: panel.actionId }),
            });
            const data = await res.json().catch(() => ({ ok: false, message: '接口返回异常' }));
            if (!data.ok) {
              setError(data.message || '数据读取失败');
              setPayload(null);
            } else {
              setPayload(data);
            }
          } catch (err) {
            setError(err?.message || '网络请求失败');
            setPayload(null);
          } finally {
            setLoading(false);
          }
        }, [panel.actionId, panel.panelMode]);

        useEffect(() => {
          if (panel.panelMode !== 'web') {
            void loadData();
          }
        }, [panel.actionId, panel.panelMode, loadData]);

        const vw = typeof window !== 'undefined' ? window.innerWidth : 1200;
        const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
        const width = Math.max(280, Math.min(Number(panel.width) || 440, vw - 24));
        const height = Math.max(180, Math.min(Number(panel.height) || 460, vh - 88));
        const anchorX = Number.isFinite(Number(panel.anchorX)) ? Number(panel.anchorX) : Math.round(vw / 2);
        const left = Math.max(12, Math.min(Math.round(anchorX - width / 2), vw - width - 12));
        const isWeb = panel.panelMode === 'web';
        const isDesktop = Boolean(getDesktopBrowserBridge());
        const resolvedWebUrl = isWeb && panel.url
          ? (panel.url.startsWith('/') && typeof window !== 'undefined' ? `${window.location.origin}${panel.url}` : panel.url)
          : '';
        const useWebview = Boolean(isWeb && isDesktop && resolvedWebUrl && !resolvedWebUrl.startsWith(window.location.origin));

        const handleRefresh = () => {
          if (isWeb) {
            const el = webElRef.current;
            if (el && typeof el.reload === 'function') {
              try { el.reload(); return; } catch { /* fallback */ }
            }
            setReloadNonce((n) => n + 1);
          } else {
            void loadData();
          }
        };

        return h(
          'div',
          {
            className: 'dockbar-panel-popover',
            role: 'dialog',
            'aria-label': panel.title || '插件面板',
            style: { width: `${width}px`, height: `${height}px`, left: `${left}px` },
          },
          h(
            'div',
            { className: 'dockbar-panel-popover-head' },
            h('span', { className: 'dockbar-panel-popover-title', title: panel.url || panel.command || panel.title }, panel.title || '插件面板'),
            h(
              'div',
              { className: 'dockbar-panel-popover-actions' },
              h('button', {
                type: 'button',
                className: 'dockbar-stage-btn',
                title: '刷新面板',
                onClick: handleRefresh,
              }, h(IconSvg, { name: 'refresh', size: 12.5 })),
              isWeb && resolvedWebUrl && h('button', {
                type: 'button',
                className: 'dockbar-stage-btn',
                title: '在外部浏览器打开',
                onClick: () => window.open(resolvedWebUrl, '_blank', 'noopener,noreferrer'),
              }, h(IconSvg, { name: 'external', size: 12.5 })),
              h('button', {
                type: 'button',
                className: 'dockbar-stage-btn',
                title: '收起面板 (Esc)',
                onClick: onClose,
              }, '×'),
            ),
          ),
          h(
            'div',
            { className: `dockbar-panel-popover-body ${isWeb ? 'is-web' : ''}` },
            isWeb
              ? (resolvedWebUrl
                ? (useWebview
                  ? h('webview', {
                    key: `${panel.actionId}-${reloadNonce}`,
                    ref: webElRef,
                    src: resolvedWebUrl,
                    className: 'dockbar-panel-popover-frame',
                    allowpopups: 'true',
                  })
                  : h('iframe', {
                    key: `${panel.actionId}-${reloadNonce}`,
                    ref: webElRef,
                    src: resolvedWebUrl,
                    title: panel.title || '插件面板',
                    className: 'dockbar-panel-popover-frame',
                  }))
                : h('div', { className: 'dockbar-panel-empty' }, '未配置浮窗页面地址'))
              : (loading
                ? h('div', { className: 'dockbar-panel-empty' }, '加载中…')
                : (error
                  ? h('div', { className: 'dockbar-panel-empty', style: { color: '#ef4444' } }, error)
                  : (payload?.kind === 'json' && payload.data && typeof payload.data === 'object' && !Array.isArray(payload.data)
                    ? h(
                      'div',
                      { className: 'dockbar-panel-kv' },
                      Object.entries(payload.data).map(([k, v]) => h(
                        'div',
                        { key: k, className: 'dockbar-panel-kv-row' },
                        h('span', { className: 'dockbar-panel-kv-key' }, k),
                        h('span', { className: 'dockbar-panel-kv-val' }, formatPopoverValue(v)),
                      )),
                    )
                    : h('pre', { className: 'dockbar-panel-pre' }, payload?.kind === 'json' ? JSON.stringify(payload.data, null, 2) : (payload?.text || '暂无输出'))))),
          ),
        );
      }

      function DockOverlay({ store }) {
        const { snapshot, ui } = useDockStore(store);
        const apps = snapshot.config?.apps || [];
        const activeApp = apps.find((a) => a.id === ui.activeAppId) || null;
        const mountedApps = apps.filter((a) => ui.mountedAppIds.includes(a.id));

        const paneRefMap = useRef(new Map());
        const [metaById, setMetaById] = useState({});
        const [termMetaById, setTermMetaById] = useState({});
        const [addressText, setAddressText] = useState('');
        const [notifSettingsOpen, setNotifSettingsOpen] = useState(false);
        const [, setRelTick] = useState(0);

        useEffect(() => {
          if (!ui.popoverOpen) return undefined;
          const t = setInterval(() => setRelTick((n) => n + 1), 30000);
          return () => clearInterval(t);
        }, [ui.popoverOpen]);

        const onMetaChange = useCallback((appId, patch) => {
          setMetaById((cur) => {
            const prev = cur[appId] || {};
            let changed = false;
            for (const k of Object.keys(patch)) {
              if (prev[k] !== patch[k]) {
                changed = true;
                break;
              }
            }
            if (!changed) return cur;
            return { ...cur, [appId]: { ...prev, ...patch } };
          });
        }, []);

        const onTermMeta = useCallback((appId, meta) => {
          setTermMetaById((cur) => ({ ...cur, [appId]: meta }));
        }, []);

        const onAckTerminal = useCallback((appId) => {
          void store.ack({ source: 'terminal', sessionId: appId });
        }, [store]);

        const onVisitChange = useCallback((appId, url, title, opts) => {
          store.recordVisit(appId, url, title, opts);
        }, [store]);

        const activeMeta = activeApp && activeApp.kind !== 'terminal'
          ? (metaById[activeApp.id] || { url: activeApp.url, title: activeApp.name })
          : null;
        useEffect(() => {
          if (activeMeta?.url) setAddressText(activeMeta.url);
        }, [activeApp?.id, activeMeta?.url]);

        // Local web service / terminal action & subtle toast state
        const [restartingIds, setRestartingIds] = useState({});
        const [toast, setToast] = useState(null);
        const toastTimerRef = useRef(null);

        const showToast = useCallback((text, tone = 'info') => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
          setToast({ text, tone });
          toastTimerRef.current = setTimeout(() => {
            setToast(null);
            toastTimerRef.current = null;
          }, 3200);
        }, []);

        useEffect(() => () => {
          if (toastTimerRef.current) clearTimeout(toastTimerRef.current);
        }, []);

        // Execute live UI commands from DSH chat (`dockbar` tool over SSE) or plugin buttons
        useEffect(() => store.onUiCommand((cmd) => {
          if (!cmd || !cmd.type) return;
          if (cmd.type === 'toast') {
            showToast(cmd.text || '操作完成', cmd.tone === 'error' ? 'error' : 'info');
            return;
          }
          if (cmd.type === 'switch_app') {
            store.selectApp(cmd.appId || 'workbench');
            return;
          }
          if (cmd.type === 'sleep_app' || cmd.type === 'close_app') {
            if (cmd.appId) store.closeMountedApp(cmd.appId);
            return;
          }
          if (cmd.type === 'reload_app') {
            const targetId = cmd.appId || store.getState().ui.activeAppId;
            if (targetId && targetId !== 'workbench') {
              const pane = paneRefMap.current.get(targetId);
              if (cmd.url && pane?.loadURL) pane.loadURL(cmd.url);
              else if (pane?.reload) pane.reload();
            }
            return;
          }
          if (cmd.type === 'open_url' && cmd.url) {
            const targetId = cmd.appId || store.getState().ui.activeAppId;
            if (targetId && targetId !== 'workbench') {
              store.selectApp(targetId);
              setTimeout(() => paneRefMap.current.get(targetId)?.loadURL?.(cmd.url), 120);
            } else {
              window.open(cmd.url, '_blank', 'noopener,noreferrer');
            }
            return;
          }
          if (cmd.type === 'toggle_panel_popover') {
            store.togglePanelPopover(cmd);
            return;
          }
          if (cmd.type === 'dsh_nav') {
            const wasOnWorkbench = (store.getState().ui.activeAppId || 'workbench') === 'workbench';
            const surfaceNow = store.getState().ui.surface || {};
            const allowToggle = cmd.toggle !== false;
            store.selectApp('workbench');
            const route = String(cmd.route || 'plugins');
            const ctx = store.ctx;
            const getSvc = (k) => (typeof ctx?.get === 'function' ? ctx.get(k) : ctx?.[k]);
            const layout = getSvc('layout');
            const currentPanelId = () => {
              try { return layout?.panelInfo?.getSnapshot?.()?.activePanelId ?? null; } catch { return null; }
            };
            const findVisibleEl = (selector) => {
              if (!selector || typeof document === 'undefined') return null;
              try {
                const list = Array.from(document.querySelectorAll(selector));
                return list.find((el) => el && (el.offsetParent !== null || el.getClientRects().length > 0)) || list[0] || null;
              } catch {
                return null;
              }
            };
            const resolveSettingsSectionLabel = (sectionId, fallbackLabel) => {
              if (fallbackLabel) return String(fallbackLabel).trim();
              if (!sectionId || !ctx?.slots || typeof ctx.slots.entries !== 'function') return String(sectionId || '');
              try {
                const entry = ctx.slots.entries('settings.section').find((e) => e?.options?.id === sectionId);
                const rawLbl = entry?.options?.label;
                if (typeof rawLbl === 'function') return String(rawLbl() || sectionId);
                if (typeof rawLbl === 'string' && rawLbl.trim()) return rawLbl.trim();
              } catch { /* ignore */ }
              return String(sectionId || '');
            };
            const closeSettingsModal = () => {
              const dialog = document.querySelector('[data-shortcut-modal="settings"]');
              if (!dialog) return false;
              const closeSpan = dialog.querySelector('[data-slot="settings.close"]');
              const closeBtn = closeSpan?.closest?.('button')
                || dialog.querySelector('button[aria-label*="close" i], button[aria-label*="关闭"]')
                || dialog.parentElement?.querySelector?.('[aria-hidden="true"]');
              if (closeBtn && typeof closeBtn.click === 'function') {
                closeBtn.click();
                return true;
              }
              return false;
            };
            const selectSettingsSectionInDom = (sectionId, sectionLabel) => {
              const dialog = document.querySelector('[data-shortcut-modal="settings"]');
              if (!dialog) return false;
              const targetLbl = resolveSettingsSectionLabel(sectionId, sectionLabel).toLowerCase();
              if (!targetLbl) return true;
              const navBtns = Array.from(dialog.querySelectorAll('nav button'));
              const match = navBtns.find((btn) => {
                const txt = (btn.textContent || '').trim().toLowerCase();
                return txt && (txt === targetLbl || txt.includes(targetLbl) || targetLbl.includes(txt));
              });
              if (match) {
                match.click();
                store.updateSurface({ settingsSectionId: sectionId || '', settingsSectionLabel: (match.textContent || '').trim() });
                return true;
              }
              return false;
            };

            try {
              if (route === 'main-panel' && cmd.panelId) {
                const pid = String(cmd.panelId);
                if (wasOnWorkbench && allowToggle && currentPanelId() === pid) {
                  layout?.selectPanel?.(null);
                  return;
                }
                if (layout && typeof layout.selectPanel === 'function') {
                  layout.selectPanel(pid);
                  return;
                }
                showToast(`未找到主视图面板：${pid}`, 'info');
              } else if (route === 'plugins') {
                if (wasOnWorkbench && allowToggle && currentPanelId() === 'plugins' && !surfaceNow.pluginBundle) {
                  layout?.selectPanel?.(null);
                  return;
                }
                const nav = getSvc('pluginNavigation');
                if (nav && typeof nav.openList === 'function') {
                  store.updateSurface({ pluginBundle: '', pluginTab: '已安装' });
                  nav.openList();
                  return;
                }
                showToast('已切回工作台，请点击左侧「插件」', 'info');
              } else if (route === 'plugin-bundle' && cmd.bundleName) {
                const bName = String(cmd.bundleName);
                if (wasOnWorkbench && allowToggle && currentPanelId() === 'plugins' && surfaceNow.pluginBundle === bName) {
                  layout?.selectPanel?.(null);
                  store.updateSurface({ pluginBundle: '' });
                  return;
                }
                const nav = getSvc('pluginNavigation');
                if (nav && typeof nav.openBundle === 'function') {
                  store.updateSurface({ pluginBundle: bName });
                  nav.openBundle(bName);
                  return;
                }
                if (nav && typeof nav.openList === 'function') {
                  nav.openList();
                  return;
                }
              } else if (route === 'plugin-tab') {
                const targetLabel = String(cmd.tabLabel || cmd.tabId || '').trim();
                if (wasOnWorkbench && allowToggle && currentPanelId() === 'plugins' && matchLabelLoose(surfaceNow.pluginTab, targetLabel)) {
                  layout?.selectPanel?.(null);
                  return;
                }
                const nav = getSvc('pluginNavigation');
                if (nav && typeof nav.openList === 'function') {
                  store.updateSurface({ pluginBundle: '' });
                  nav.openList();
                }
                if (targetLabel) {
                  const targetLower = targetLabel.toLowerCase();
                  let tries = 0;
                  const tryClickTab = () => {
                    tries += 1;
                    const candidates = Array.from(document.querySelectorAll('[role="tab"], button'));
                    const match = candidates.find((el) => {
                      const txt = (el.textContent || '').trim().toLowerCase();
                      return txt && (txt === targetLower || txt.includes(targetLower));
                    });
                    if (match) {
                      match.click();
                      store.updateSurface({ pluginTab: (match.textContent || '').trim() });
                      return;
                    }
                    if (tries < 12) setTimeout(tryClickTab, 70);
                  };
                  setTimeout(tryClickTab, 60);
                }
                return;
              } else if (route === 'settings') {
                const secId = String(cmd.sectionId || '').trim();
                const secLbl = String(cmd.sectionLabel || '').trim();
                const dialog = document.querySelector('[data-shortcut-modal="settings"]');
                if (dialog) {
                  const sameSection = !secId && !secLbl
                    ? true
                    : (Boolean(secId && surfaceNow.settingsSectionId === secId)
                      || Boolean(secLbl && matchLabelLoose(surfaceNow.settingsSectionLabel, secLbl)));
                  if (wasOnWorkbench && allowToggle && sameSection) {
                    closeSettingsModal();
                    return;
                  }
                  if (secId || secLbl) {
                    selectSettingsSectionInDom(secId, secLbl);
                  }
                  return;
                }
                const trigger = document.querySelector('[data-slot="sidebar.settings"] button, [data-slot="settings.trigger"] button, [data-slot="settings.trigger"]');
                if (trigger && typeof trigger.click === 'function') {
                  trigger.click();
                  if (secId || secLbl) {
                    let tries = 0;
                    const waitSection = () => {
                      tries += 1;
                      if (selectSettingsSectionInDom(secId, secLbl)) return;
                      if (tries < 14) setTimeout(waitSection, 60);
                    };
                    setTimeout(waitSection, 50);
                  }
                  return;
                }
                showToast(`已切回工作台，请按 ${isMacPlatform() ? '⌘,' : 'Ctrl+,'} 打开设置`, 'info');
              } else if (route === 'toggle-sidebar') {
                if (layout && typeof layout.toggleSidebar === 'function') {
                  layout.toggleSidebar();
                  return;
                }
              } else if (route === 'new-session') {
                if (ctx?.uiWorkspace && typeof ctx.uiWorkspace.startSession === 'function') {
                  ctx.uiWorkspace.startSession(undefined, { prompt: '' });
                  return;
                }
              } else if (route === 'right-tab' && cmd.tabId) {
                const tabId = String(cmd.tabId);
                const right = getSvc('sidebarRight');
                const mountedSid = right?.mounted?.getSnapshot?.() || '';
                const isRightActive = Boolean(
                  right?.isExpanded?.()
                  && (right?.active?.()?.kind === tabId || right?.active?.()?.id === tabId),
                );
                if (wasOnWorkbench && allowToggle && isRightActive && typeof right.toggleExpanded === 'function') {
                  right.toggleExpanded();
                  return;
                }
                // If fallback main panel is currently open, toggle it closed
                if (wasOnWorkbench && allowToggle && cmd.fallbackPanelId && currentPanelId() === cmd.fallbackPanelId) {
                  layout?.selectPanel?.(null);
                  return;
                }
                // Try opening native right sidebar tab when a session is mounted
                if (mountedSid && right && typeof right.openTab === 'function') {
                  try {
                    if (currentPanelId() && layout && typeof layout.selectPanel === 'function') {
                      layout.selectPanel(null);
                    }
                    right.openTab(tabId);
                    return;
                  } catch { /* fall through to fallback */ }
                }
                // Fallback 1: click plugin's own header/hero toggle button
                if (cmd.selector) {
                  const btn = findVisibleEl(cmd.selector);
                  if (btn && typeof btn.click === 'function') {
                    btn.click();
                    return;
                  }
                }
                // Fallback 2: open plugin's main panel when rightbar isn't mounted (e.g. on Hero screen)
                if (cmd.fallbackPanelId && layout && typeof layout.selectPanel === 'function') {
                  try {
                    layout.selectPanel(String(cmd.fallbackPanelId));
                    return;
                  } catch { /* ignore */ }
                }
                // Last attempt: direct openTab even if mounted snapshot was empty
                if (right && typeof right.openTab === 'function') {
                  try {
                    if (currentPanelId() && layout && typeof layout.selectPanel === 'function') {
                      layout.selectPanel(null);
                    }
                    right.openTab(tabId);
                    return;
                  } catch { /* ignore */ }
                }
                showToast('右侧栏暂不可用（请先进入对话会话）', 'info');
              } else if (route === 'slot-toggle' && cmd.selector) {
                const btn = findVisibleEl(cmd.selector);
                if (btn && typeof btn.click === 'function') {
                  btn.click();
                  return;
                }
                showToast('当前视图未挂载该插件按钮，请先进入工作台对话页', 'info');
              }
            } catch (err) {
              console.warn('[dsh-dockbar] dsh_nav failed:', err);
            }
            return;
          }
          if (cmd.type === 'send_prompt' && cmd.prompt) {
            store.selectApp('workbench');
            const ctx = store.ctx;
            try {
              if (ctx?.uiWorkspace && typeof ctx.uiWorkspace.startSession === 'function') {
                ctx.uiWorkspace.startSession(undefined, {
                  prompt: String(cmd.prompt),
                  whenDraftExists: 'append',
                });
                showToast('已向对话填入快捷指令', 'info');
              } else {
                showToast('当前环境不支持自动发起对话', 'error');
              }
            } catch (err) {
              console.warn('[dsh-dockbar] send_prompt failed:', err);
            }
          }
        }), [showToast, store]);

        const handleTerminalAction = useCallback(async (targetApp, action) => {
          if (!targetApp) return;
          store.setUi({ contextMenu: null });
          try {
            if (action === 'clear') {
              paneRefMap.current.get(targetApp.id)?.clearLocal?.();
            }
            const res = await fetch(`${API}/terminal/action`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ appId: targetApp.id, action }),
            });
            const data = await res.json().catch(() => ({ ok: false }));
            if (!data.ok) {
              showToast(data.message || '终端操作失败', 'error');
            } else if (action === 'restart') {
              showToast(`${targetApp.name} 已重启`, 'info');
              setTimeout(() => paneRefMap.current.get(targetApp.id)?.focus?.(), 150);
            } else if (action === 'interrupt') {
              showToast('已发送 Ctrl+C 中断信号', 'info');
            }
          } catch (err) {
            showToast(`终端操作失败：${err?.message || '网络异常'}`, 'error');
          }
        }, [showToast, store]);

        const handleRestartLocalApp = useCallback(async (targetApp) => {
          if (!targetApp || restartingIds[targetApp.id]) return;
          if (targetApp.kind === 'terminal') {
            await handleTerminalAction(targetApp, 'restart');
            return;
          }
          setRestartingIds((cur) => ({ ...cur, [targetApp.id]: true }));
          store.setUi({ contextMenu: null });
          try {
            const res = await fetch(`${API}/restart`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ appId: targetApp.id }),
            });
            const data = await res.json().catch(() => ({ ok: false, message: '服务重启返回异常' }));
            if (data.ok) {
              showToast(data.message || `${targetApp.name} 已重启就绪`, 'info');
              const preservedUrl = metaById[targetApp.id]?.url
                || store.getState().snapshot?.visitState?.[targetApp.id]?.lastUrl
                || data.url
                || targetApp.url;
              setTimeout(() => {
                const pane = paneRefMap.current.get(targetApp.id);
                if (pane && typeof pane.loadURL === 'function') pane.loadURL(preservedUrl);
                else if (pane && typeof pane.reload === 'function') pane.reload();
              }, 220);
            } else {
              showToast(data.message || '重启失败', 'error');
              if (data.code === 'missing-cmd') {
                store.setUi({ modalApp: { mode: 'edit', app: targetApp } });
              }
            }
          } catch (err) {
            showToast(`重启失败：${err?.message || '网络异常'}`, 'error');
          } finally {
            setRestartingIds((cur) => {
              const next = { ...cur };
              delete next[targetApp.id];
              return next;
            });
          }
        }, [handleTerminalAction, metaById, restartingIds, showToast, store]);

        // Dismiss popover / action panel / context menu on outside click, window blur (including <webview> focus), or Escape
        useEffect(() => {
          const onKey = (ev) => {
            if (ev.key === 'Escape') {
              if (ui.modalApp || ui.popoverOpen || ui.activePanelPopover || ui.contextMenu) {
                store.setUi({ modalApp: null, popoverOpen: false, activePanelPopover: null, contextMenu: null });
              }
            }
          };
          const onBlur = () => {
            if (!ui.popoverOpen && !ui.contextMenu && !ui.activePanelPopover) return;
            const activeEl = typeof document !== 'undefined' ? document.activeElement : null;
            const focusInsidePanelPopover = Boolean(
              ui.activePanelPopover
              && activeEl
              && typeof activeEl.closest === 'function'
              && activeEl.closest('.dockbar-panel-popover'),
            );
            const patch = {};
            if (ui.popoverOpen) patch.popoverOpen = false;
            if (ui.contextMenu) patch.contextMenu = null;
            if (ui.activePanelPopover && !focusInsidePanelPopover) patch.activePanelPopover = null;
            if (Object.keys(patch).length > 0) store.setUi(patch);
          };
          const onDocPointerDown = (ev) => {
            const target = ev.target;
            if (ui.contextMenu && !(target && target.closest && target.closest('.dockbar-ctxmenu'))) {
              store.setUi({ contextMenu: null });
            }
            if (ui.popoverOpen) {
              const insidePopover = target && target.closest && target.closest('.dockbar-popover');
              const onBell = target && target.closest && target.closest('[data-dockbar-bell]');
              if (!insidePopover && !onBell) {
                store.setUi({ popoverOpen: false });
              }
            }
            if (ui.activePanelPopover) {
              const insidePanel = target && target.closest && target.closest('.dockbar-panel-popover');
              const onActBtn = target && target.closest && target.closest('[data-dockbar-action-btn]');
              if (!insidePanel && !onActBtn) {
                store.setUi({ activePanelPopover: null });
              }
            }
          };
          window.addEventListener('keydown', onKey);
          window.addEventListener('blur', onBlur);
          window.addEventListener('pointerdown', onDocPointerDown, true);
          return () => {
            window.removeEventListener('keydown', onKey);
            window.removeEventListener('blur', onBlur);
            window.removeEventListener('pointerdown', onDocPointerDown, true);
          };
        }, [ui.modalApp, ui.popoverOpen, ui.activePanelPopover, ui.contextMenu, store]);

        async function handleDeleteApp(targetApp) {
          const nextApps = apps.filter((a) => a.id !== targetApp.id);
          await store.saveConfig({ apps: nextApps });
          store.closeMountedApp(targetApp.id);
          setMetaById((cur) => { if (!(targetApp.id in cur)) return cur; const n = { ...cur }; delete n[targetApp.id]; return n; });
          setTermMetaById((cur) => { if (!(targetApp.id in cur)) return cur; const n = { ...cur }; delete n[targetApp.id]; return n; });
          store.setUi({ modalApp: null, contextMenu: null });
        }

        async function handleDeleteWidget(targetWidget) {
          const nextWidgets = (snapshot.config?.widgets || []).filter((w) => w.id !== targetWidget.id);
          await store.saveConfig({ widgets: nextWidgets });
          store.setUi({ modalApp: null, contextMenu: null });
        }

        async function handleDeleteAction(targetAction) {
          const nextActions = (snapshot.config?.actions || []).filter((a) => a.id !== targetAction.id);
          await store.saveConfig({ actions: nextActions });
          store.setUi({ modalApp: null, contextMenu: null });
        }

        const prefs = snapshot.config?.notifications || {};
        const isDesktopWebview = Boolean(getDesktopBrowserBridge());
        const activeIsTerminal = activeApp?.kind === 'terminal';
        const activeAppStatus = activeApp ? (snapshot.appStatus?.[activeApp.id] || null) : null;
        const activeTermMeta = activeApp && activeIsTerminal ? (termMetaById[activeApp.id] || activeAppStatus || null) : null;
        const activeIsLocal = activeApp && !activeIsTerminal ? isLocalWebUrl(activeApp.url) : false;
        const activeIsOfflineLocal = activeIsLocal && activeAppStatus?.online === false;
        const activeIsRestarting = activeApp ? Boolean(restartingIds[activeApp.id]) : false;

        const stageRootRef = useRef(null);
        const isStageActive = Boolean(activeApp);

        useLayoutEffect(() => {
          syncInert(stageRootRef.current, !isStageActive);
        }, [isStageActive]);

        // Neutralize underlying #root -webkit-app-region:drag while web app stage is open
        // and pulse macOS Electron's data-window-drag-recall workaround (electron#32341).
        useEffect(() => {
          if (typeof document === 'undefined' || !document.documentElement) return undefined;
          if (isStageActive) {
            document.documentElement.dataset.dockbarStageActive = '1';
          } else {
            delete document.documentElement.dataset.dockbarStageActive;
          }
          pulseWindowDragRecall();
          return () => {
            if (document.documentElement) delete document.documentElement.dataset.dockbarStageActive;
            pulseWindowDragRecall();
          };
        }, [isStageActive]);

        const overlayContent = h(
          React.Fragment,
          null,
          // 1. Keep-Alive Multi-App Stage
          h(
            'div',
            {
              className: `dockbar-stage-root ${activeApp ? '' : 'is-hidden'}`,
              'data-dockbar': 'stage',
              ref: stageRootRef,
            },
            activeApp && (activeIsTerminal
              ? h(
                'div',
                { className: 'dockbar-stage-bar', 'data-window-drag': '1' },
                // Left: Terminal status badge
                h(
                  'div',
                  { className: 'dockbar-stage-left', 'data-window-drag-exclude': '1' },
                  h(
                    'span',
                    { className: 'dockbar-term-status' },
                    h('span', {
                      className: `dockbar-dot ${activeTermMeta?.busy ? 'is-green' : (activeTermMeta?.status === 'exited' || activeTermMeta?.status === 'error' ? '' : 'is-green')}`,
                      style: activeTermMeta?.busy
                        ? undefined
                        : (activeTermMeta?.status === 'exited' || activeTermMeta?.status === 'error'
                          ? { background: '#ef4444', animation: 'none' }
                          : { animation: 'none', opacity: 0.75 }),
                    }),
                    h('span', null, activeTermMeta?.busy
                      ? '运行中'
                      : (activeTermMeta?.status === 'exited'
                        ? '已退出'
                        : (activeTermMeta?.activity === 'awaiting-input' ? '待继续输入' : '终端就绪'))),
                  ),
                ),
                // Center: CWD + initCmd pill
                h(
                  'div',
                  { className: 'dockbar-stage-url-form', 'data-window-drag-exclude': '1' },
                  h(
                    'span',
                    { className: 'dockbar-term-pill', title: activeApp.cwd || '~' },
                    h(IconSvg, { name: 'terminal', size: 12 }),
                    h('span', null, activeApp.cwd || '~'),
                    activeApp.initCmd && h('span', { style: { opacity: 0.65 } }, `· ${activeApp.initCmd}`),
                  ),
                ),
                // Right: Terminal action capsule (^C / Clear / Restart / Settings)
                h(
                  'div',
                  { className: 'dockbar-stage-right', 'data-window-drag-exclude': '1' },
                  h(
                    'div',
                    { className: 'dockbar-stage-action-group' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn',
                        title: '发送中断信号 (Ctrl+C)',
                        onClick: () => void handleTerminalAction(activeApp, 'interrupt'),
                      },
                      h(IconSvg, { name: 'stop', size: 12 }),
                      h('span', null, '中断'),
                    ),
                    h('span', { className: 'dockbar-stage-action-sep' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn',
                        title: '重启终端会话',
                        onClick: () => void handleTerminalAction(activeApp, 'restart'),
                      },
                      h(IconSvg, { name: 'restart', size: 13 }),
                      h('span', null, '重启'),
                    ),
                    h('span', { className: 'dockbar-stage-action-sep' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '清屏',
                        onClick: () => void handleTerminalAction(activeApp, 'clear'),
                      },
                      h(IconSvg, { name: 'clear', size: 13 }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '终端设置',
                        onClick: () => store.setUi({ modalApp: { mode: 'edit', app: activeApp } }),
                      },
                      h(IconSvg, { name: 'settings', size: 13 }),
                    ),
                  ),
                ),
              )
              : h(
                'div',
                { className: 'dockbar-stage-bar', 'data-window-drag': '1' },
                // Left: crisp navigation controls
                h(
                  'div',
                  { className: 'dockbar-stage-left', 'data-window-drag-exclude': '1' },
                  isDesktopWebview && h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      disabled: !activeMeta?.canGoBack,
                      title: '后退',
                      onClick: () => paneRefMap.current.get(activeApp.id)?.goBack(),
                    },
                    h(IconSvg, { name: 'back', size: 15 }),
                  ),
                  isDesktopWebview && h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      disabled: !activeMeta?.canGoForward,
                      title: '前进',
                      onClick: () => paneRefMap.current.get(activeApp.id)?.goForward(),
                    },
                    h(IconSvg, { name: 'forward', size: 15 }),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      title: '刷新页面',
                      onClick: () => paneRefMap.current.get(activeApp.id)?.reload(),
                    },
                    h(IconSvg, { name: 'refresh', size: 13.5, className: activeMeta?.loading ? 'dockbar-spin' : '' }),
                  ),
                  h(
                    'button',
                    {
                      type: 'button',
                      className: 'dockbar-stage-nav-btn',
                      title: `回到应用主页 (${activeApp.url})`,
                      onClick: () => {
                        store.resetVisit(activeApp.id);
                        paneRefMap.current.get(activeApp.id)?.loadURL(activeApp.url);
                      },
                    },
                    h(IconSvg, { name: 'home', size: 13.5 }),
                  ),
                ),

                // Center: calm centered Arc-style address pill
                h(
                  'form',
                  {
                    className: 'dockbar-stage-url-form',
                    'data-window-drag-exclude': '1',
                    onSubmit: (ev) => {
                      ev.preventDefault();
                      const raw = addressText.trim();
                      if (!raw) return;
                      const isLoopback = /^(localhost|127\.0\.0\.1|\[::1\]|\d+\.\d+\.\d+\.\d+)(:\d+)?(\/|$)/i.test(raw);
                      const nextUrl = /^https?:\/\//i.test(raw) ? raw : `${isLoopback ? 'http' : 'https'}://${raw}`;
                      paneRefMap.current.get(activeApp.id)?.loadURL(nextUrl);
                      if (document.activeElement && typeof document.activeElement.blur === 'function') {
                        document.activeElement.blur();
                      }
                    },
                  },
                  h(
                    'div',
                    { className: 'dockbar-stage-url-wrap' },
                    h('span', {
                      className: `dockbar-stage-url-dot ${activeIsOfflineLocal ? 'is-offline' : (activeIsLocal ? 'is-local' : '')}`,
                      title: activeIsOfflineLocal ? '本地服务当前离线' : (activeIsLocal ? '本地 Web 服务在线' : '线上网页应用'),
                    }),
                    h('input', {
                      className: 'dockbar-stage-url-input',
                      value: addressText,
                      onChange: (ev) => setAddressText(ev.target.value),
                      onFocus: (ev) => ev.currentTarget.select(),
                      'aria-label': '应用地址',
                    }),
                  ),
                ),

                // Right: unified segmented action capsule (local -> Start/Restart; remote -> Sleep)
                h(
                  'div',
                  { className: 'dockbar-stage-right', 'data-window-drag-exclude': '1' },
                  h(
                    'div',
                    { className: 'dockbar-stage-action-group' },
                    activeIsLocal
                      ? h(
                        'button',
                        {
                          type: 'button',
                          className: 'dockbar-stage-action-btn',
                          disabled: activeIsRestarting,
                          title: activeIsOfflineLocal ? '启动本地 Web 服务' : (activeApp.restartCmd ? `重启本地服务 (${activeApp.restartCmd})` : '重启本地 Web 服务'),
                          onClick: () => void handleRestartLocalApp(activeApp),
                        },
                        h(IconSvg, { name: 'restart', size: 13, className: activeIsRestarting ? 'dockbar-spin' : '' }),
                        h('span', null, activeIsRestarting ? '启动中…' : (activeIsOfflineLocal ? '启动服务' : '重启服务')),
                      )
                      : h(
                        'button',
                        {
                          type: 'button',
                          className: 'dockbar-stage-action-btn',
                          title: '释放该网页占用的内存',
                          onClick: () => {
                            store.closeMountedApp(activeApp.id);
                            showToast(`${activeApp.name} 页面已释放`, 'info');
                          },
                        },
                        h(IconSvg, { name: 'sleep', size: 13 }),
                        h('span', null, '释放'),
                      ),
                    h('span', { className: 'dockbar-stage-action-sep' }),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '在外部浏览器打开',
                        onClick: () => window.open(activeMeta?.url || activeApp.url, '_blank', 'noopener,noreferrer'),
                      },
                      h(IconSvg, { name: 'external', size: 13 }),
                    ),
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-stage-action-btn is-icon-only',
                        title: '应用设置',
                        onClick: () => store.setUi({ modalApp: { mode: 'edit', app: activeApp } }),
                      },
                      h(IconSvg, { name: 'settings', size: 13 }),
                    ),
                  ),
                ),
                (activeMeta?.loading || activeIsRestarting) && h('div', { className: 'dockbar-stage-progress' }),
              )),
            h(
              'div',
              { className: 'dockbar-stage-body', 'data-window-drag-exclude': '1' },
              mountedApps.map((app) => (app.kind === 'terminal'
                ? h(TerminalStagePane, {
                  key: app.id,
                  appId: app.id,
                  appName: app.name,
                  active: activeApp?.id === app.id,
                  onAckTerminal,
                  onTermMeta,
                  paneRefMap,
                })
                : h(AppStagePane, {
                  key: app.id,
                  appId: app.id,
                  appName: app.name,
                  appUrl: app.url,
                  initialUrl: snapshot.visitState?.[app.id]?.lastUrl || app.url,
                  active: activeApp?.id === app.id,
                  onMetaChange,
                  onVisitChange,
                  paneRefMap,
                }))),
            ),
          ),

          // 2. Transparent outside-click mask (also catches clicks over <webview> / <iframe>)
          (ui.popoverOpen || ui.contextMenu || ui.activePanelPopover) && h('div', {
            className: 'dockbar-dismiss-mask',
            onPointerDown: (ev) => {
              ev.stopPropagation();
              store.setUi({ popoverOpen: false, contextMenu: null, activePanelPopover: null });
            },
          }),

          // 3. Focused Notification Center (only Pending + Unread shown together) & Collapsible Settings Popover
          ui.popoverOpen && (() => {
            const pendingItems = (snapshot.attention || []).filter((a) => a.kind === 'pending');
            const unreadNotifs = (snapshot.notifications || []).filter((n) => !n.read && n.kind !== 'pending');
            const totalActive = pendingItems.length + unreadNotifs.length;
            const muted = prefs.enabled === false;
            const srcMeta = (n) => {
              if (n.source === 'dsh') return { cls: 'src-dsh', label: '工作台' };
              if (n.source === 'terminal') {
                const a = apps.find((x) => x.id === n.appId);
                return { cls: 'src-terminal', label: a ? `终端 · ${a.name}` : '终端' };
              }
              if (n.source === 'local' || n.source === 'pi') {
                const a = apps.find((x) => x.id === n.appId);
                return { cls: 'src-local', label: a ? a.name : '本地应用' };
              }
              return { cls: 'src-other', label: '系统通知' };
            };
            const openNotification = (n) => {
              if (n.source === 'dsh' && n.sessionId) {
                store.openDshSession(n.sessionId);
                void store.ack({ notificationId: n.id, source: 'dsh', sessionId: n.sessionId });
              } else if (n.source === 'local' || n.source === 'pi') {
                store.handleAttentionClick({
                  source: 'local',
                  appId: n.appId || 'workbench',
                  sessionId: n.sessionId,
                  title: n.body || n.title,
                });
                void store.ack({ notificationId: n.id, source: 'local', appId: n.appId, sessionId: n.sessionId });
              } else if (n.source === 'terminal') {
                store.selectApp(n.appId || 'workbench');
                void store.ack({ source: 'terminal', appId: n.appId, sessionId: n.sessionId, notificationId: n.id });
              } else {
                void store.ack({ notificationId: n.id });
              }
              store.setUi({ popoverOpen: false });
            };

            return h(
              'div',
              { className: 'dockbar-popover', onPointerDown: (ev) => ev.stopPropagation(), onClick: (ev) => ev.stopPropagation() },
              h(
                'div',
                { className: 'dockbar-pop-head' },
                h(
                  'div',
                  { className: 'dockbar-pop-title-wrap' },
                  h('span', { className: 'dockbar-pop-title' }, '消息中心'),
                  totalActive > 0 && h(
                    'span',
                    { className: 'dockbar-pop-count' },
                    String(totalActive),
                  ),
                ),
                h(
                  'div',
                  { className: 'dockbar-pop-head-actions' },
                  h('button', {
                    type: 'button',
                    className: `dockbar-pop-icon-btn ${muted ? 'is-muted' : ''}`,
                    title: muted ? '已静音（点击恢复推送）' : '点击开启免打扰静音',
                    onClick: () => void store.saveConfig({ notifications: { enabled: muted } }),
                  }, h(IconSvg, { name: muted ? 'bellOff' : 'bell', size: 13 })),
                  unreadNotifs.length > 0 && h('button', {
                    type: 'button',
                    className: 'dockbar-stage-chip-btn',
                    title: '全部标记为已读',
                    onClick: () => void store.ack({ all: true }),
                  }, '全部已读'),
                  h('button', {
                    type: 'button',
                    className: `dockbar-pop-icon-btn ${notifSettingsOpen ? 'is-active' : ''}`,
                    title: '通知偏好设置',
                    onClick: () => setNotifSettingsOpen((v) => !v),
                  }, h(IconSvg, { name: 'settings', size: 13 })),
                ),
              ),
              h(
                'div',
                { className: 'dockbar-pop-list' },
                pendingItems.length > 0 && h('div', { className: 'dockbar-pop-section-label' }, h('span', null, `待处理 · ${pendingItems.length}`)),
                pendingItems.map((item) => h(
                  'button',
                  {
                    key: item.key,
                    type: 'button',
                    className: 'dockbar-pending-card',
                    onClick: () => {
                      store.handleAttentionClick(item);
                      store.setUi({ popoverOpen: false });
                    },
                  },
                  h(
                    'div',
                    { style: { minWidth: 0, flex: '1 1 auto' } },
                    h('div', { style: { fontSize: '12px', fontWeight: 600, overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' } }, item.title),
                    h(
                      'div',
                      { style: { fontSize: '11px', color: 'var(--dockbar-muted)', marginTop: '2px' } },
                      (item.subtitle && item.subtitle !== item.title)
                        ? `${item.subtitle} · ${item.badge || '等待确认'}`
                        : `工作台 · ${item.badge || '等待确认'}`,
                    ),
                  ),
                  h('span', { className: 'dockbar-pending-cta' }, '去处理 →'),
                )),
                unreadNotifs.length > 0 && pendingItems.length > 0 && h(
                  'div',
                  { className: 'dockbar-pop-section-label', style: { marginTop: '4px' } },
                  h('span', null, `未读 · ${unreadNotifs.length}`),
                ),
                unreadNotifs.map((n) => {
                  const meta = srcMeta(n);
                  return h(
                    'div',
                    { key: n.id, className: 'dockbar-notif-item is-unread' },
                    h(
                      'button',
                      {
                        type: 'button',
                        className: 'dockbar-notif-row',
                        onClick: () => openNotification(n),
                      },
                      h(
                        'div',
                        { className: 'dockbar-notif-meta' },
                        h('span', { className: `dockbar-notif-src-dot ${meta.cls}` }),
                        h('span', { style: { fontWeight: 500 } }, meta.label),
                        h('span', null, '·'),
                        h('span', { title: formatTimeShort(n.ts) }, formatTimeRelative(n.ts)),
                        h('span', { className: 'dockbar-notif-unread-dot', style: { marginLeft: 'auto', marginRight: '18px' } }),
                      ),
                      h('div', {
                        style: {
                          fontSize: '12px',
                          fontWeight: 600,
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                          paddingRight: '18px',
                        },
                      }, n.title),
                      n.body && h('div', {
                        style: {
                          fontSize: '11.5px',
                          color: 'var(--dockbar-muted)',
                          overflow: 'hidden',
                          textOverflow: 'ellipsis',
                          whiteSpace: 'nowrap',
                        },
                      }, n.body),
                    ),
                    h('button', {
                      type: 'button',
                      className: 'dockbar-notif-dismiss',
                      title: '标记已读并移除',
                      onClick: (ev) => {
                        ev.stopPropagation();
                        void store.ack({ notificationId: n.id, dismiss: true });
                      },
                    }, h(IconSvg, { name: 'x', size: 11 })),
                  );
                }),
                totalActive === 0 && h(
                  'div',
                  { className: 'dockbar-pop-empty' },
                  h(IconSvg, { name: 'check', size: 18 }),
                  h('span', null, '暂无待处理或未读消息'),
                ),
              ),
              notifSettingsOpen && h(
                'div',
                { className: 'dockbar-pop-settings' },
                [
                  ['enabled', '桌面系统通知推送'],
                  ['backgroundOnly', '仅后台 / 非当前视图时弹窗'],
                  ['showLocalSessions', '监听本地 Web 应用会话状态'],
                  ['showSystemMem', '底栏显示本机内存与存储'],
                ].map(([key, label]) => h(
                  'div',
                  { key, className: 'dockbar-toggle-row' },
                  h('span', null, label),
                  h('button', {
                    type: 'button',
                    role: 'switch',
                    'aria-checked': Boolean(prefs[key]),
                    className: `dockbar-switch ${prefs[key] ? 'is-on' : ''}`,
                    onClick: () => void store.saveConfig({ notifications: { [key]: !prefs[key] } }),
                  }),
                )),
                h(
                  'div',
                  { style: { display: 'flex', justifyContent: 'space-between', alignItems: 'center', marginTop: '2px' } },
                  h('span', { style: { fontSize: '11px', color: 'var(--dockbar-muted)' } }, isDesktopWebview ? '桌面端保活舞台' : '浏览器模式'),
                  h('button', {
                    type: 'button',
                    className: 'dockbar-stage-chip-btn',
                    onClick: () => store.maybeShowSystemNotification({
                      id: `test-${Date.now()}`,
                      title: '工作台 · 测试通知',
                      body: '系统通知通路正常，后台任务完成时会自动提醒。',
                    }, true),
                  }, '发送测试通知'),
                ),
              ),
              h(
                'div',
                { className: 'dockbar-pop-foot' },
                h(
                  'span',
                  { style: { display: 'inline-flex', alignItems: 'center', gap: '6px', flexWrap: 'wrap' } },
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, ui.shortcuts?.workbench || '⌘1'), '工作台'),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, ui.shortcuts?.toggleLast || '⌘⇧1'), '往返'),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, `${ui.shortcuts?.prevApp || '⌘⌥['}/${ui.shortcuts?.nextApp?.slice(-1) || ']'}`), '切换'),
                  h('span', { style: { display: 'inline-flex', alignItems: 'center', gap: '3px' } }, h('kbd', { className: 'dockbar-kbd' }, ui.shortcuts?.notifications || '⌘⌥N'), '消息'),
                ),
                h('span', null, muted ? '已静音' : '可在设置中改键'),
              ),
            );
          })(),

          // 4. Unified Right-click Context Menu (app | widget | action), anchored above Dockbar so it never clips
          ui.contextMenu && (() => {
            const wList = snapshot.config?.widgets || [];
            const leftRefs = getLeftItems(snapshot.config).map((e) => e.ref);
            const wIdx = ui.contextMenu.widget ? wList.findIndex((x) => x.id === ui.contextMenu.widget.id) : -1;
            const actionRef = ui.contextMenu.action ? (ui.contextMenu.leftRef || `action:${ui.contextMenu.action.id}`) : '';
            const appRef = ui.contextMenu.app ? (ui.contextMenu.leftRef || `app:${ui.contextMenu.app.id}`) : '';
            const aIdx = actionRef ? leftRefs.indexOf(actionRef) : -1;
            const appIdx = appRef ? leftRefs.indexOf(appRef) : -1;
            return h(
              'div',
              {
                className: 'dockbar-ctxmenu',
                style: { left: `${ui.contextMenu.x}px`, bottom: `${DOCK_HEIGHT + 8}px` },
                onPointerDown: (ev) => ev.stopPropagation(),
                onClick: (ev) => ev.stopPropagation(),
              },
              ui.contextMenu.kind === 'widget' && ui.contextMenu.widget && h(
                React.Fragment,
                null,
                ui.contextMenu.widget.source !== 'manual' && h('button', {
                  type: 'button',
                  onClick: () => {
                    const w = ui.contextMenu.widget;
                    store.setUi({ contextMenu: null });
                    void apiJson('POST', '/widget/refresh', { id: w.id }).then(() => showToast(`${w.name} 已刷新`, 'info'));
                  },
                }, '立即刷新'),
                h('button', {
                  type: 'button',
                  onClick: () => {
                    const w = ui.contextMenu.widget;
                    store.setUi({ modalApp: { mode: 'edit', widget: w }, contextMenu: null });
                  },
                }, '编辑指标'),
                wList.length > 1 && h('button', {
                  type: 'button',
                  disabled: wIdx <= 0,
                  onClick: () => {
                    store.moveListItem('widgets', ui.contextMenu.widget.id, -1);
                    store.setUi({ contextMenu: null });
                  },
                }, '← 向左移动'),
                wList.length > 1 && h('button', {
                  type: 'button',
                  disabled: wIdx < 0 || wIdx >= wList.length - 1,
                  onClick: () => {
                    store.moveListItem('widgets', ui.contextMenu.widget.id, 1);
                    store.setUi({ contextMenu: null });
                  },
                }, '向右移动 →'),
                h('div', { className: 'dockbar-ctxmenu-sep' }),
                h('button', {
                  type: 'button',
                  className: 'is-danger',
                  onClick: () => void handleDeleteWidget(ui.contextMenu.widget),
                }, '移除指标'),
              ),
              ui.contextMenu.kind === 'action' && ui.contextMenu.action && h(
                React.Fragment,
                null,
                h('button', {
                  type: 'button',
                  onClick: () => {
                    const a = ui.contextMenu.action;
                    store.setUi({ modalApp: { mode: 'edit', action: a }, contextMenu: null });
                  },
                }, '编辑按钮'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: aIdx <= 0,
                  onClick: () => {
                    store.moveListItem('left', actionRef, -1);
                    store.setUi({ contextMenu: null });
                  },
                }, '← 向左移动'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: aIdx < 0 || aIdx >= leftRefs.length - 1,
                  onClick: () => {
                    store.moveListItem('left', actionRef, 1);
                    store.setUi({ contextMenu: null });
                  },
                }, '向右移动 →'),
                h('div', { className: 'dockbar-ctxmenu-sep' }),
                h('button', {
                  type: 'button',
                  className: 'is-danger',
                  onClick: () => void handleDeleteAction(ui.contextMenu.action),
                }, '移除按钮'),
              ),
              (!ui.contextMenu.kind || ui.contextMenu.kind === 'app') && ui.contextMenu.app && h(
                React.Fragment,
                null,
                h('button', {
                  type: 'button',
                  onClick: () => {
                    const target = ui.contextMenu.app;
                    store.setUi({ modalApp: { mode: 'edit', app: target }, contextMenu: null });
                  },
                }, ui.contextMenu.app.kind === 'terminal' ? '编辑终端' : '编辑应用'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: appIdx <= 0,
                  onClick: () => {
                    store.moveListItem('left', appRef, -1);
                    store.setUi({ contextMenu: null });
                  },
                }, '← 向左移动'),
                leftRefs.length > 1 && h('button', {
                  type: 'button',
                  disabled: appIdx < 0 || appIdx >= leftRefs.length - 1,
                  onClick: () => {
                    store.moveListItem('left', appRef, 1);
                    store.setUi({ contextMenu: null });
                  },
                }, '向右移动 →'),
                ui.contextMenu.app.kind !== 'terminal' && h('button', {
                  type: 'button',
                  onClick: () => {
                    const target = ui.contextMenu.app;
                    store.selectApp(target.id);
                    setTimeout(() => paneRefMap.current.get(target.id)?.reload?.(), 80);
                  },
                }, '刷新页面'),
                ui.contextMenu.app.kind === 'terminal'
                  ? h('button', {
                    type: 'button',
                    onClick: () => void handleTerminalAction(ui.contextMenu.app, 'restart'),
                  }, '重启终端')
                  : (isLocalWebUrl(ui.contextMenu.app.url)
                    ? h('button', {
                      type: 'button',
                      disabled: Boolean(restartingIds[ui.contextMenu.app.id]),
                      onClick: () => void handleRestartLocalApp(ui.contextMenu.app),
                    }, restartingIds[ui.contextMenu.app.id] ? '正在重启服务…' : '重启本地服务')
                    : (ui.mountedAppIds.includes(ui.contextMenu.app.id) && h('button', {
                      type: 'button',
                      onClick: () => {
                        const target = ui.contextMenu.app;
                        store.closeMountedApp(target.id);
                        showToast(`${target.name} 页面已释放`, 'info');
                      },
                    }, '释放页面'))),
                ui.contextMenu.app.kind !== 'terminal' && h('button', {
                  type: 'button',
                  onClick: () => {
                    const target = ui.contextMenu.app;
                    window.open(target.url, '_blank', 'noopener,noreferrer');
                    store.setUi({ contextMenu: null });
                  },
                }, '在外部浏览器打开 ↗'),
                h('div', { className: 'dockbar-ctxmenu-sep' }),
                h('button', {
                  type: 'button',
                  className: 'is-danger',
                  onClick: () => void handleDeleteApp(ui.contextMenu.app),
                }, '从底栏移除'),
              ),
            );
          })(),

          // 4b. Floating Action Panel Popover (anchored above bottom bar button)
          ui.activePanelPopover && h(DockActionPanelPopover, {
            key: ui.activePanelPopover.actionId,
            panel: ui.activePanelPopover,
            onClose: () => store.setUi({ activePanelPopover: null }),
          }),

          // 5. Unified 5-Category Add / Edit Modal (isolated from Stage renders)
          ui.modalApp && h(DockModal, {
            store,
            modalApp: ui.modalApp,
            snapshot,
            apps,
            showToast,
            onDeleteApp: handleDeleteApp,
            onDeleteWidget: handleDeleteWidget,
            onDeleteAction: handleDeleteAction,
            onAppUrlChanged: (appId, newUrl) => paneRefMap.current.get(appId)?.loadURL?.(newUrl),
          }),

          // 6. Subtle floating toast
          toast && h(
            'div',
            { className: `dockbar-toast ${toast.tone === 'error' ? 'is-error' : ''}`, role: 'status' },
            h('span', null, toast.text),
          ),
        );

        if (createPortal && typeof document !== 'undefined' && document.body) {
          return createPortal(overlayContent, document.body);
        }
        return overlayContent;
      }
      /** Sync DSH sessions.list + uiSession.sessionStatus to host /__dockbar__/api/sync. */
      function startSessionSync(ctx, store) {
        const sessions = ctx.sessions;
        const uiSession = ctx.uiSession;
        if (!sessions || !sessions.list) return () => {};

        const clientId = store?.clientId || `c-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`;
        const seen = new Map();
        const prevSelected = new Set();
        let lastViewportSig = '';
        let flushTimer = null;
        let disposed = false;

        function currentViewport() {
          const visible = isWindowActivelyVisible();
          const st = store ? store.getState() : null;
          const activeAppId = st?.ui?.activeAppId || 'workbench';
          let activeUrl = '';
          if (activeAppId !== 'workbench') {
            activeUrl = st?.snapshot?.visitState?.[activeAppId]?.lastUrl
              || (st?.snapshot?.config?.apps || []).find((a) => a.id === activeAppId)?.url
              || '';
          }
          return { visible, activeAppId, activeUrl };
        }

        function isViewingWorkbench() {
          const vp = currentViewport();
          return vp.visible && vp.activeAppId === 'workbench';
        }

        function currentSessionId(snap) {
          const byId = snap && snap.byId;
          if (!byId) return '';
          for (const id of Object.keys(byId)) {
            const row = byId[id];
            if (row && row.retainedBy && row.retainedBy.mainView > 0) return id;
          }
          return '';
        }

        function pendingKindFor(id, row, pendingSnap) {
          const ui = pendingSnap && typeof pendingSnap.get === 'function' ? pendingSnap.get(id) : null;
          const kind = ui && ui.pendingInteraction && ui.pendingInteraction.kind;
          if (kind === 'approval' || kind === 'plan-review' || kind === 'question') return kind;
          if (row && (row.pendingInteraction === 'approval' || row.pendingInteraction === 'plan-review' || row.pendingInteraction === 'question')) {
            return row.pendingInteraction;
          }
          return '';
        }

        function runningFor(id, pendingSnap) {
          const ui = pendingSnap && typeof pendingSnap.get === 'function' ? pendingSnap.get(id) : null;
          if (ui && typeof ui.running === 'boolean') return ui.running;
          return undefined;
        }

        function flush(forceCurrent = false) {
          if (disposed) return;
          const snap = sessions.list.getSnapshot();
          const byId = (snap && snap.byId) || {};
          const viewing = isViewingWorkbench();
          const activeMainId = currentSessionId(snap);
          const current = viewing ? activeMainId : '';
          const pendingSnap = uiSession && uiSession.sessionStatus && typeof uiSession.sessionStatus.getSnapshot === 'function'
            ? uiSession.sessionStatus.getSnapshot()
            : null;

          const items = [];
          const nextSelected = new Set();
          for (const id of Object.keys(byId)) {
            const row = byId[id];
            if (!row || row.parentId !== undefined || row.origin === 'subagent') {
              seen.delete(id);
              continue;
            }
            const isSelected = id === current;
            if (isSelected) nextSelected.add(id);
            const running = runningFor(id, pendingSnap);

            const fields = {
              title: typeof row.title === 'string' ? row.title : '',
              displayTitle: typeof row.displayTitle === 'string' ? row.displayTitle : '',
              cwd: typeof row.cwd === 'string' ? row.cwd : '',
              pendingInteraction: pendingKindFor(id, row, pendingSnap),
              ...(running !== undefined ? { running } : {}),
              ...(isSelected ? { selected: true } : (prevSelected.has(id) ? { selected: false } : {})),
            };
            const sig = JSON.stringify(fields);
            if (!(forceCurrent && isSelected) && seen.get(id) === sig) continue;
            seen.set(id, sig);
            items.push({ sessionId: id, fields });
          }

          prevSelected.clear();
          for (const id of nextSelected) prevSelected.add(id);

          const viewport = currentViewport();
          const vpSig = JSON.stringify(viewport);
          const vpChanged = vpSig !== lastViewportSig;
          if (vpChanged) lastViewportSig = vpSig;

          if (items.length > 0 || vpChanged || forceCurrent) {
            fetch(`${API}/sync`, {
              method: 'POST',
              credentials: 'include',
              headers: { 'content-type': 'application/json' },
              body: JSON.stringify({ clientId, items, viewport }),
            }).catch(() => {
              // Retry on next snapshot
              for (const item of items) seen.delete(item.sessionId);
              lastViewportSig = '';
            });
          }
        }

        function scheduleFlush(forceCurrent = false) {
          if (disposed) return;
          if (forceCurrent) {
            if (flushTimer) {
              clearTimeout(flushTimer);
              flushTimer = null;
            }
            flush(true);
            return;
          }
          if (flushTimer) return;
          flushTimer = setTimeout(() => {
            flushTimer = null;
            flush(false);
          }, 60);
        }

        const unsubList = typeof sessions.list.subscribe === 'function' ? sessions.list.subscribe(() => scheduleFlush(false)) : null;
        const unsubStatus = uiSession && uiSession.sessionStatus && typeof uiSession.sessionStatus.subscribe === 'function'
          ? uiSession.sessionStatus.subscribe(() => scheduleFlush(false))
          : null;

        // Re-evaluate selected state whenever user switches Dock apps or window focus changes
        let lastActiveApp = store ? store.getState().ui.activeAppId : 'workbench';
        let postSwitchTimer = null;
        const unsubStore = store ? store.subscribe(() => {
          const nextApp = store.getState().ui.activeAppId;
          if (nextApp !== lastActiveApp) {
            lastActiveApp = nextApp;
            scheduleFlush(nextApp === 'workbench');
            if (nextApp === 'workbench') {
              if (postSwitchTimer) clearTimeout(postSwitchTimer);
              postSwitchTimer = setTimeout(() => {
                postSwitchTimer = null;
                scheduleFlush(true);
              }, 90);
            }
          }
        }) : null;

        const onFocus = () => scheduleFlush(true);
        const onBlur = () => scheduleFlush(false);
        const onVisChange = () => scheduleFlush(!document.hidden);

        const clearSelected = () => {
          const items = [...prevSelected].map((id) => ({ sessionId: id, fields: { selected: false } }));
          prevSelected.clear();
          const viewport = { visible: false, activeAppId: 'workbench', activeUrl: '' };
          try {
            if (navigator.sendBeacon) {
              navigator.sendBeacon(`${API}/sync`, new Blob([JSON.stringify({ clientId, items, viewport })], { type: 'application/json' }));
            }
          } catch { /* ignore */ }
        };
        window.addEventListener('focus', onFocus);
        window.addEventListener('blur', onBlur);
        window.addEventListener('pagehide', clearSelected);
        if (typeof document !== 'undefined' && typeof document.addEventListener === 'function') {
          document.addEventListener('visibilitychange', onVisChange);
        }

        scheduleFlush(false);

        return () => {
          disposed = true;
          if (flushTimer) clearTimeout(flushTimer);
          if (postSwitchTimer) clearTimeout(postSwitchTimer);
          window.removeEventListener('focus', onFocus);
          window.removeEventListener('blur', onBlur);
          window.removeEventListener('pagehide', clearSelected);
          if (typeof document !== 'undefined' && typeof document.removeEventListener === 'function') {
            document.removeEventListener('visibilitychange', onVisChange);
          }
          clearSelected();
          if (typeof unsubList === 'function') unsubList();
          if (typeof unsubStatus === 'function') unsubStatus();
          if (typeof unsubStore === 'function') unsubStore();
        };
      }

      /** Connect SSE /__dockbar__/api/events with resilient reconnect & HTTP polling fallback. */
      function startEventStream(store) {
        let disposed = false;
        let es = null;
        let sseConnected = false;
        let reconnectTimer = null;
        let pollTimer = null;
        const knownNotifIds = new Set();
        let initialLoaded = false;

        async function fetchState(emitNewNotifs = false) {
          try {
            const data = await apiJson('GET', '/state');
            if (disposed || !data || !data.ok) return;
            const list = Array.isArray(data.notifications) ? data.notifications : [];
            if (!initialLoaded) {
              for (const n of list) { if (n && n.id) knownNotifIds.add(n.id); }
              initialLoaded = true;
            } else if (emitNewNotifs) {
              for (const n of list) {
                if (n && n.id && !knownNotifIds.has(n.id)) {
                  knownNotifIds.add(n.id);
                  if (!n.read) store.maybeShowSystemNotification(n, false);
                }
              }
            }
            store.setSnapshot(data);
          } catch {
            // Host might still be starting
          }
        }

        function startFallbackPoll() {
          if (disposed || pollTimer) return;
          pollTimer = setInterval(() => {
            if (!disposed && !sseConnected) void fetchState(true);
          }, 2500);
        }

        function stopFallbackPoll() {
          if (pollTimer) {
            clearInterval(pollTimer);
            pollTimer = null;
          }
        }

        function connect() {
          if (disposed || typeof EventSource === 'undefined') {
            startFallbackPoll();
            return;
          }
          try {
            es = new EventSource(`${API}/events`, { withCredentials: true });
            es.onopen = () => {
              sseConnected = true;
              stopFallbackPoll();
            };
            es.addEventListener('state', (ev) => {
              if (disposed) return;
              sseConnected = true;
              stopFallbackPoll();
              try {
                const snap = JSON.parse(ev.data);
                if (!initialLoaded && Array.isArray(snap?.notifications)) {
                  for (const n of snap.notifications) { if (n && n.id) knownNotifIds.add(n.id); }
                  initialLoaded = true;
                }
                store.setSnapshot(snap);
              } catch { /* ignore */ }
            });
            es.addEventListener('notification', (ev) => {
              if (disposed) return;
              try {
                const n = JSON.parse(ev.data);
                if (n && n.id) knownNotifIds.add(n.id);
                store.maybeShowSystemNotification(n, false);
              } catch { /* ignore */ }
            });
            es.addEventListener('ui-command', (ev) => {
              if (disposed) return;
              try {
                const cmd = JSON.parse(ev.data);
                store.emitUiCommand(cmd);
              } catch { /* ignore */ }
            });
            es.onerror = () => {
              sseConnected = false;
              if (es) {
                try { es.close(); } catch {}
                es = null;
              }
              startFallbackPoll();
              if (!disposed && !reconnectTimer) {
                reconnectTimer = setTimeout(() => {
                  reconnectTimer = null;
                  connect();
                }, 6000);
              }
            };
          } catch {
            startFallbackPoll();
          }
        }

        void fetchState(false);
        connect();

        return () => {
          disposed = true;
          stopFallbackPoll();
          if (reconnectTimer) clearTimeout(reconnectTimer);
          if (es) {
            try { es.close(); } catch {}
            es = null;
          }
        };
      }

      function startSurfaceObserver(ctx, store) {
        const cleanups = [];
        const getSvc = (k) => (typeof ctx?.get === 'function' ? ctx.get(k) : ctx?.[k]);

        const resolveEntryLabel = (raw, fallback) => {
          try {
            const v = typeof raw === 'function' ? raw() : raw;
            if (typeof v === 'string' && v.trim()) return v.trim();
          } catch { /* ignore */ }
          return String(fallback || '').trim();
        };

        const syncLiveCatalog = () => {
          const actions = [];
          const seen = new Set();
          const add = (entry) => {
            if (!entry || seen.has(entry.key)) return;
            seen.add(entry.key);
            actions.push(entry);
          };

          // 1. Live right-sidebar tabs registered by ANY plugin (excluding core guide/files/browser/terminal already in NATIVE_WORKBENCH_ACTIONS)
          const coreTabs = new Set(['guide', 'files', 'browser', 'terminal']);
          const sbrTabs = getSvc('sidebarRightTabs');
          if (sbrTabs && typeof sbrTabs.entries === 'function') {
            try {
              for (const def of (sbrTabs.entries() || [])) {
                const kind = String(def?.kind || def?.id || '').trim();
                if (!kind || coreTabs.has(kind)) continue;
                const label = resolveEntryLabel(def?.title, kind).slice(0, 24);
                add({
                  key: `live:right-tab:${kind}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'spark',
                  tooltip: `打开或收起右侧「${label}」面板`,
                  target: { type: 'dsh-nav', route: 'right-tab', tabId: kind },
                });
              }
            } catch { /* ignore */ }
          }

          // 2. Live main panels registered via sidebar.panellist / main
          if (ctx?.slots && typeof ctx.slots.entries === 'function') {
            try {
              const panelLabels = new Map();
              for (const e of (ctx.slots.entries('sidebar.panellist') || [])) {
                const id = String(e?.options?.id || '').trim();
                if (!id || id === 'plugins') continue;
                panelLabels.set(id, resolveEntryLabel(e?.options?.label, id));
              }
              for (const e of (ctx.slots.entries('main') || [])) {
                const key = String(e?.options?.key || '').trim();
                if (!key || key === 'plugins') continue;
                const label = (panelLabels.get(key) || key).slice(0, 24);
                add({
                  key: `live:main:${key}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'spark',
                  tooltip: `打开或收起「${label}」主面板`,
                  target: { type: 'dsh-nav', route: 'main-panel', panelId: key },
                });
              }
            } catch { /* ignore */ }

            // 3. Live settings sections registered by plugins (excluding core 'general')
            try {
              const coreSec = new Set(['general', 'account', 'models', 'shortcuts', 'appearance']);
              for (const e of (ctx.slots.entries('settings.section') || [])) {
                const id = String(e?.options?.id || '').trim();
                if (!id || coreSec.has(id)) continue;
                const label = resolveEntryLabel(e?.options?.label, id).slice(0, 24);
                add({
                  key: `live:settings:${id}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'sliders',
                  tooltip: `打开或关闭设置 → ${label}`,
                  target: { type: 'dsh-nav', route: 'settings', sectionId: id, sectionLabel: label },
                });
              }
            } catch { /* ignore */ }

            // 4. Live plugins.tab entries registered by plugins
            try {
              for (const e of (ctx.slots.entries('plugins.tab') || [])) {
                const id = String(e?.options?.id || '').trim();
                if (!id || id === 'installed' || id === 'discover') continue;
                const label = resolveEntryLabel(e?.options?.label, id).slice(0, 24);
                add({
                  key: `live:plugins-tab:${id}`,
                  group: 'plugin',
                  behavior: 'panel',
                  name: label,
                  icon: 'store',
                  tooltip: `打开或收起插件页「${label}」页签`,
                  target: { type: 'dsh-nav', route: 'plugin-tab', tabId: id, tabLabel: label },
                });
              }
            } catch { /* ignore */ }
          }

          store.setUi({ liveCatalogActions: actions });
        };

        const syncSurface = () => {
          const patch = {};
          const layout = getSvc('layout');
          try {
            const activePanelId = layout?.panelInfo?.getSnapshot?.()?.activePanelId ?? null;
            patch.activePanelId = activePanelId;
            if (activePanelId !== 'plugins') {
              patch.pluginBundle = '';
              patch.pluginTab = '';
            }
          } catch { /* ignore */ }

          const right = getSvc('sidebarRight');
          try {
            const expanded = Boolean(right?.isExpanded?.());
            const activeTab = expanded ? right?.active?.() : null;
            patch.rightExpanded = expanded;
            patch.rightTabKind = String(activeTab?.kind || '');
            patch.rightTabId = String(activeTab?.id || '');
          } catch { /* ignore */ }

          if (typeof document !== 'undefined' && typeof document.querySelector === 'function') {
            // Settings modal + active section
            const settingsDlg = document.querySelector('[data-shortcut-modal="settings"]');
            patch.settingsOpen = Boolean(settingsDlg);
            if (settingsDlg) {
              const activeNav = settingsDlg.querySelector('nav button[aria-current], nav button[aria-selected="true"], nav button[data-active="true"]');
              const lbl = activeNav ? (activeNav.textContent || '').trim() : '';
              if (lbl) patch.settingsSectionLabel = lbl;
            } else {
              patch.settingsSectionId = '';
              patch.settingsSectionLabel = '';
            }

            // Active Plugins tab when on plugins panel
            if (patch.activePanelId === 'plugins') {
              const selTab = document.querySelector('[role="tab"][aria-selected="true"]');
              if (selTab) patch.pluginTab = (selTab.textContent || '').trim();
            }

            // Left sidebar expanded state
            const sidebarEl = document.querySelector('[data-slot="sidebar"]');
            if (sidebarEl) {
              const rect = sidebarEl.getBoundingClientRect();
              patch.sidebarOpen = rect.width > 40;
            }

            // Track open state of any configured `slot-toggle` or `right-tab` fallback selectors
            const cfgActs = store.getState()?.snapshot?.config?.actions || [];
            const selectors = new Set();
            for (const a of cfgActs) {
              if (a?.target?.selector) selectors.add(a.target.selector);
            }
            if (selectors.size > 0) {
              const slotOpenMap = {};
              for (const sel of selectors) {
                try {
                  const el = document.querySelector(sel);
                  slotOpenMap[sel] = Boolean(
                    el && (el.getAttribute('data-open') === 'true' || el.getAttribute('aria-pressed') === 'true'),
                  );
                } catch {
                  slotOpenMap[sel] = false;
                }
              }
              patch.slotOpenMap = slotOpenMap;
            }
          }

          store.updateSurface(patch);
        };

        let disposed = false;
        // Subscribe to layout & sidebarRight services (available now or asynchronously via ctx.inject)
        const bindLayout = (layoutSvc, scope) => {
          if (disposed) return;
          if (layoutSvc?.panelInfo && typeof layoutSvc.panelInfo.subscribe === 'function') {
            const unsub = layoutSvc.panelInfo.subscribe(syncSurface);
            if (typeof unsub === 'function') {
              if (typeof scope?.effect === 'function') scope.effect(() => unsub);
              else cleanups.push(unsub);
            }
          }
        };
        const bindSidebarRight = (sbrSvc, tabsSvc, scope) => {
          if (disposed) return;
          const reg = (unsub) => {
            if (typeof unsub !== 'function') return;
            if (typeof scope?.effect === 'function') scope.effect(() => unsub);
            else cleanups.push(unsub);
          };
          if (sbrSvc?.mounted && typeof sbrSvc.mounted.subscribe === 'function') {
            reg(sbrSvc.mounted.subscribe(syncSurface));
          }
          if (sbrSvc?.openTabs && typeof sbrSvc.openTabs.subscribe === 'function') {
            reg(sbrSvc.openTabs.subscribe(syncSurface));
          }
          if (tabsSvc && typeof tabsSvc.subscribe === 'function') {
            reg(tabsSvc.subscribe(() => {
              syncLiveCatalog();
              syncSurface();
            }));
          }
        };

        if (typeof ctx?.inject === 'function') {
          ctx.inject(['layout'], (c) => {
            if (disposed) return;
            bindLayout(c.layout, c);
            syncSurface();
          });
          ctx.inject(['sidebarRight', 'sidebarRightTabs'], (c) => {
            if (disposed) return;
            bindSidebarRight(c.sidebarRight, c.sidebarRightTabs, c);
            syncLiveCatalog();
            syncSurface();
          });
        } else {
          bindLayout(getSvc('layout'));
          bindSidebarRight(getSvc('sidebarRight'), getSvc('sidebarRightTabs'));
        }

        // Debounced DOM observer for Settings modal / Plugins tabs / Slot buttons / Rightbar expand transitions.
        // Ignores high-frequency mutations inside conversation streaming scroll areas, xterm, and dockbar itself
        // so AI token streaming never forces 60fps layout reflows.
        let syncTimer = null;
        const scheduleSync = () => {
          if (disposed || syncTimer) return;
          syncTimer = setTimeout(() => {
            syncTimer = null;
            if (!disposed) syncSurface();
          }, 140);
        };
        const isIgnoredMutationTarget = (node) => {
          const el = node && node.nodeType === 1 ? node : node?.parentElement;
          if (!el || typeof el.closest !== 'function') return false;
          return Boolean(el.closest('[data-conversation-scroll], .xterm, [data-dockbar]'));
        };
        if (typeof MutationObserver !== 'undefined' && typeof document !== 'undefined' && document.body) {
          const mo = new MutationObserver((records) => {
            if (disposed) return;
            for (const rec of records) {
              if (!isIgnoredMutationTarget(rec.target)) {
                scheduleSync();
                return;
              }
            }
          });
          mo.observe(document.body, {
            childList: true,
            subtree: true,
            attributes: true,
            attributeFilter: ['data-open', 'aria-pressed', 'aria-selected', 'aria-current', 'data-active', 'data-shortcut-modal', 'inert'],
          });
          cleanups.push(() => mo.disconnect());
        }

        const catTimer = setTimeout(() => {
          if (disposed) return;
          syncLiveCatalog();
          syncSurface();
        }, 800);
        cleanups.push(() => clearTimeout(catTimer));
        cleanups.push(() => {
          disposed = true;
          if (syncTimer) {
            clearTimeout(syncTimer);
            syncTimer = null;
          }
        });

        syncLiveCatalog();
        syncSurface();

        return () => {
          for (const fn of cleanups) {
            try { fn(); } catch { /* ignore */ }
          }
        };
      }

      function apply(ctx) {
        injectStyles();
        const store = createDockStore(ctx);

        const DockBarEntry = (slotProps) => h(DockBar, { store, renderSlot: slotProps?.renderSlot });
        const DockOverlayEntry = () => h(DockOverlay, { store });

        const disposers = [];

        if (ctx.slots && typeof ctx.slots.inject === 'function' && typeof ctx.slots.register === 'function') {
          disposers.push(ctx.slots.inject('shell.bottom', () => ctx.slots.register({
            name: 'shell.bottom',
            children: {
              'dockbar.tray': { kind: 'list', scope: 'root' },
            },
          }, DockBarEntry)));
          disposers.push(ctx.slots.inject('shell.overlay', () => ctx.slots.register({
            name: 'shell.overlay',
            id: 'dockbar.stage',
          }, DockOverlayEntry)));
        }

        const stopSync = startSessionSync(ctx, store);
        const stopEvents = startEventStream(store);
        const stopSurface = startSurfaceObserver(ctx, store);

        // Register native DSH shortcuts (intercepted globally even inside <webview> and xterm,
        // and user-customizable via DSH Settings -> Shortcuts).
        if (typeof ctx.inject === 'function') {
          ctx.inject(['shortcuts'], (scCtx) => {
            const shortcuts = scCtx?.shortcuts;
            if (!shortcuts || typeof shortcuts.register !== 'function') return;
            const registerCmd = (cmd) => {
              try {
                if (typeof scCtx.effect === 'function') {
                  scCtx.effect(() => shortcuts.register(cmd), `dsh-dockbar:${cmd.id}`);
                } else {
                  disposers.push(shortcuts.register(cmd));
                }
              } catch (err) {
                console.warn(`[dsh-dockbar] shortcut register ${cmd.id} failed:`, err);
              }
            };

            registerCmd({
              id: 'dockbar.workbench',
              label: () => '底栏：回到工作台',
              aliases: ['dockbar', 'workbench', 'home', '回到工作台', '返回工作台'],
              defaults: {
                'desktop:macos': { code: 'Digit1', modifiers: ['primary'] },
                'desktop:windows': { code: 'Digit1', modifiers: ['primary'] },
                'desktop:linux': { code: 'Digit1', modifiers: ['primary'] },
                'web:macos': { code: 'Digit1', modifiers: ['primary', 'alt'] },
                'web:windows': { code: 'Digit1', modifiers: ['primary', 'alt'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.selectApp('workbench') }),
            });

            registerCmd({
              id: 'dockbar.toggleLast',
              label: () => '底栏：工作台与最近应用切换',
              aliases: ['dockbar', 'toggle', 'switch', '往返切换'],
              defaults: {
                'desktop:macos': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'desktop:windows': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'desktop:linux': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'web:macos': { code: 'Digit1', modifiers: ['primary', 'shift'] },
                'web:windows': { code: 'Digit1', modifiers: ['primary', 'shift'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.toggleWorkbench() }),
            });

            registerCmd({
              id: 'dockbar.prevApp',
              label: () => '底栏：切换到上一个应用',
              aliases: ['dockbar', 'prev', 'previous', '上一个应用'],
              defaults: {
                'desktop:macos': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'web:macos': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
                'web:windows': { code: 'BracketLeft', modifiers: ['primary', 'alt'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.stepApp(-1) }),
            });

            registerCmd({
              id: 'dockbar.nextApp',
              label: () => '底栏：切换到下一个应用',
              aliases: ['dockbar', 'next', '下一个应用'],
              defaults: {
                'desktop:macos': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'web:macos': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
                'web:windows': { code: 'BracketRight', modifiers: ['primary', 'alt'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.stepApp(1) }),
            });

            registerCmd({
              id: 'dockbar.notifications',
              label: () => '底栏：打开/关闭消息中心',
              aliases: ['dockbar', 'notifications', 'messages', '消息中心'],
              defaults: {
                'desktop:macos': { code: 'KeyN', modifiers: ['primary', 'alt'] },
                'desktop:windows': { code: 'KeyN', modifiers: ['primary', 'alt'] },
                'desktop:linux': { code: 'KeyN', modifiers: ['primary', 'alt'] },
                'web:macos': { code: 'KeyN', modifiers: ['primary', 'alt', 'shift'] },
                'web:windows': { code: 'KeyN', modifiers: ['primary', 'alt', 'shift'] },
              },
              regions: ['page', 'editable', 'terminal'],
              modals: [],
              resolve: () => ({ status: 'handled', run: () => store.togglePopover() }),
            });

            // Register stable Cmd/Ctrl+2..9 slot commands ONCE at startup so config updates never
            // churn shortcut revisions in Electron's main-process before-input-event bridge.
            for (let i = 0; i < 8; i += 1) {
              const digit = i + 2;
              const code = `Digit${digit}`;
              registerCmd({
                id: `dockbar.slot${digit}`,
                label: () => {
                  const entry = getLeftItems(store.getState().snapshot.config)[i];
                  if (!entry) return `底栏：触发/切换到第 ${digit} 项`;
                  return entry.kind === 'action'
                    ? `底栏：触发 ${entry.item.name}`
                    : `底栏：切换到 ${entry.item.name}`;
                },
                aliases: ['dockbar', `slot ${digit}`, `第 ${digit} 项`],
                defaults: {
                  'desktop:macos': { code, modifiers: ['primary'] },
                  'desktop:windows': { code, modifiers: ['primary'] },
                  'desktop:linux': { code, modifiers: ['primary'] },
                  'web:macos': { code, modifiers: ['primary', 'alt'] },
                  'web:windows': { code, modifiers: ['primary', 'alt'] },
                },
                regions: ['page', 'editable', 'terminal'],
                modals: [],
                resolve: () => {
                  const entry = getLeftItems(store.getState().snapshot.config)[i];
                  if (!entry) return { status: 'pass' };
                  return { status: 'handled', run: () => store.activateLeftItem(i) };
                },
              });
            }

            // Sync active shortcut keycap labels so UI tooltips reflect user customizations
            const syncLabels = () => {
              try {
                const entries = shortcuts.catalog?.getSnapshot?.() || [];
                const base = defaultShortcutLabels();
                const map = {
                  'dockbar.workbench': 'workbench',
                  'dockbar.toggleLast': 'toggleLast',
                  'dockbar.prevApp': 'prevApp',
                  'dockbar.nextApp': 'nextApp',
                  'dockbar.notifications': 'notifications',
                };
                for (const item of entries) {
                  const key = map[item?.id];
                  if (key && Array.isArray(item.keys) && item.keys.length > 0) {
                    base[key] = item.keys.join('');
                  }
                }
                store.setUi({ shortcuts: base });
              } catch { /* ignore */ }
            };
            syncLabels();
            if (shortcuts.catalog && typeof shortcuts.catalog.subscribe === 'function') {
              const unsub = shortcuts.catalog.subscribe(syncLabels);
              if (typeof scCtx.effect === 'function') scCtx.effect(() => unsub, 'dsh-dockbar:shortcut-labels');
              else disposers.push(unsub);
            }
          });
        }

        // Fallback & multi-app switcher shortcuts:
        //  - Alt+1..9 (all platforms) & Cmd/Ctrl+1..9 (Desktop) -> Workbench / App #2..9
        //  - Cmd/Ctrl+Shift+1 -> Toggle Workbench <-> Last App (fallback if ctx.shortcuts unavailable)
        //  - Cmd/Ctrl+Alt+[ / ] -> Prev / Next App (fallback)
        //  - Cmd/Ctrl+Alt+N -> Toggle Message Center (fallback)
        const onKeyDown = (ev) => {
          if (ev.defaultPrevented) return;
          if (store.getState().ui.modalApp) return;
          const mac = isMacPlatform();
          const primary = mac ? (ev.metaKey && !ev.ctrlKey) : (ev.ctrlKey && !ev.metaKey);
          const desktop = Boolean(getDesktopBrowserBridge());
          const leftItems = getLeftItems(store.getState().snapshot.config);

          if (ev.altKey && !ev.metaKey && !ev.ctrlKey && !ev.shiftKey && /^Digit[1-9]$/.test(ev.code)) {
            const idx = Number(ev.code.slice(5)) - 1;
            if (idx === 0) {
              ev.preventDefault();
              store.selectApp('workbench');
            } else if (leftItems[idx - 1]) {
              ev.preventDefault();
              store.activateLeftItem(idx - 1);
            }
            return;
          }
          if (desktop && primary && !ev.altKey && !ev.shiftKey && /^Digit[1-9]$/.test(ev.code)) {
            const idx = Number(ev.code.slice(5)) - 1;
            if (idx === 0) {
              ev.preventDefault();
              store.selectApp('workbench');
            } else if (leftItems[idx - 1]) {
              ev.preventDefault();
              store.activateLeftItem(idx - 1);
            }
            return;
          }
          if (primary && ev.shiftKey && !ev.altKey && ev.code === 'Digit1') {
            ev.preventDefault();
            store.toggleWorkbench();
            return;
          }
          if (primary && ev.altKey && !ev.shiftKey && ev.code === 'BracketLeft') {
            ev.preventDefault();
            store.stepApp(-1);
            return;
          }
          if (primary && ev.altKey && !ev.shiftKey && ev.code === 'BracketRight') {
            ev.preventDefault();
            store.stepApp(1);
            return;
          }
          if (primary && ev.altKey && (desktop ? !ev.shiftKey : ev.shiftKey) && ev.code === 'KeyN') {
            ev.preventDefault();
            store.togglePopover();
          }
        };
        window.addEventListener('keydown', onKeyDown);

        const cleanup = () => {
          window.removeEventListener('keydown', onKeyDown);
          stopSync();
          stopEvents();
          stopSurface();
          for (const d of disposers) {
            if (typeof d === 'function') {
              try { d(); } catch { /* ignore */ }
            }
          }
        };

        if (typeof ctx.effect === 'function') {
          ctx.effect(() => cleanup);
        }
      }

      return {
        name: 'dsh-dockbar',
        inject: ['slots', 'sessions', 'uiSession', 'uiWorkspace'],
        apply,
      };
    },
  });
})();
