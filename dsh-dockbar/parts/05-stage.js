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
