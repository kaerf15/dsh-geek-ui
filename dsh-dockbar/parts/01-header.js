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
