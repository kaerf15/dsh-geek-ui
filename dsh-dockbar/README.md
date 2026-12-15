# dsh-dockbar

DSH 底栏：打开 Web 应用、切换常驻终端、查看指标或执行插件动作。点「+」添加条目，拖拽排序；铃铛汇总工作台、应用和终端通知。

- 本地 Web 应用可探测状态；桌面端优先用 WebView，Web 端用 iframe。
- 常驻终端独立于单次对话，可从底栏查看或接管。
- 指标可读取 HTTP、本机命令，或由对话和外部插件推送。在 DSH「设置 → 快捷键」查看或调整快捷键。

`dockbar` 管理条目及界面；`dockbar_terminal` 创建、读写和等待终端。其他插件可通过 `ctx.dockbar`、`dockbar.tray`，或在 `package.json` 声明 `dsh.dockbar.actions` / `widgets` 接入。

配置和应用访问状态在 `$DSH_HOME/dockbar/`（未设置时用 `~/.dsh`）；Host 路由前缀为 `/__dockbar__/`。改动 `parts/` 后运行 `npm run build && npm test`，同步生成的 `lib/client.js`。
