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
