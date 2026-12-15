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
