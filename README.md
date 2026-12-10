# DSH 会话导航

把 Paseo「会话导航」移植到 DeepSeek Harness。适配 DSH `0.2.1-rc.5` 的 Web profile。插件使用 DSH 的 Cordis 宿主服务、右侧栏扩展位和输入区命令。

## 安装

在本项目目录执行以下命令。

```powershell
npm ci
npm run build
npm pack
dsh plugin --profile web add C:/Users/phx10/code/dsh-session-tree/dsh-session-tree-1.0.0.tgz
dsh web
```

本地开发时，可在构建后用 `dsh plugin --profile web add link:C:/Users/phx10/code/dsh-session-tree` 直接链接目录。修改后重新运行 `npm run build`，重启 Web profile，刷新页面。

## 使用

- 在会话输入区点击「会话导航」，或通过命令 `/session-tree`、右侧栏的添加页打开面板。搜索名称或会话 ID，定位当前会话、查看来源和祖先、选择或打开目标会话。长按拖柄可调整同级顺序、移动子树或设为根会话。
- 收藏其他 workspace，可单独查看或横向分栏。各栏保有独立的搜索、所选会话和临时消息。未登记的 DSH 会话按目录归组。自动分叉关系取自 DSH 的持久化来源字段，父代理关系单独显示。
- 展开最新回复可阅读和标记已读。复制导出逐轮提取最终回复；超过六对问答时，可选择原样复制，或调整保留对数和较早问答上限后压缩。压缩调用来源会话的模型与思考档位，使用独立、无工具的模型请求，可停止并重试。
- 草稿箱支持多条长文本、保存快捷键、前后缀、逐条开关、发送后归档、批量归档、恢复及按当前列表确认清空。发送失败或结果未确认时保留内容。
- 「分叉消息」将可见用户和助手文本写成 `chat-history.txt` 附件，在同一 workspace 建立新会话。新会话沿用来源的 agent preset、模型与思考档位，并记录可查询的父会话 ID。

插件数据写入 `$DSH_HOME/session-tree`。草稿使用版本检查；删除清理以 DSH 持久化记录为准。模型压缩任务随宿主生命周期结束。Web 集成测试使用临时 DSH home 和本地模型桩。

## 验证

```powershell
npm run typecheck
npm test
npm run test:runtime
```

端到端测试会本地构建并打包，通过真实 DSH CLI 安装插件，启动隔离 Web profile，再用浏览器验证。Windows 默认使用已安装的 Edge；其他平台可先执行 `npx playwright install chromium`。若 DSH 的 Node 入口不在默认位置，可设置 `DSH_BIN` 指向它。

