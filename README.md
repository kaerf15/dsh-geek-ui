# DSH Geek UI

扩展 DeepSeek Harness 的工作界面。各包的版本和已验证宿主见自己的包清单。

| 插件 | 用途 |
|---|---|
| [会话管理](dsh-session-manager/README.md) | 标题、状态、归档及回滚重编 |
| [底栏](dsh-dockbar/README.md) | Web 应用、常驻终端、插件动作和通知 |

从目标 DSH 的插件管理页安装，或在 Web profile 中执行：

```sh
dsh plugin --profile web add dsh-session-manager
dsh plugin --profile web add dsh-dockbar
```

更新宿主后，用目标界面验证插件槽和点击区域。在各包目录执行 `npm run build && npm test`。许可见 [MIT](LICENSE)。
