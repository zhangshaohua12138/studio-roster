# 值班排班表

工作室的独立小工具：填人员池和周期，按累计班次公平轮转自动排班；节假日可跳过或加倍，
支持手动换班、班次统计、导出 Excel 与打印月历式排班表。

- 官网入口：<https://studio.jevious.top/>
- 在线使用：<https://zhangshaohua12138.github.io/studio-roster/>

## 功能

- **人员池**：姓名、电话、可值班的星期（7 个开关）、「本次不参与排班」排除勾选，可随时增删。
- **公平轮转**：本周期累计班次最少的人优先；同分时上次值班离得最久的人优先；再同分时避开前一天已值班的人（减少连班）。
- **周期设置**：起止日期、每天需要几人、周末是否加人及加几人（0/1/2）。
- **节假日 / 调休**：`2027-01-01,休` 当天不排；`2027-01-04,加倍` 当天人数翻倍，自动跳过或叠加。
- **月历网格**：周一至周日 7 列，周期外的空白格灰显，节假日斜纹标注，缺人当天直接标「缺 N 人」。
- **手动换班**：点一个人再点另一个人，两人当天的班互换，统计与摘要立即更新，刷新后保留。
- **统计**：每人总班次、周末班次，CSS 柱状条（橙色总量 + 绿色周末占比），按班次从多到少排列。
- **导出**：Excel（HTML table 伪装 `.xls`，含排班表 + 统计表两张）；打印为 A4 纵向月历式排班表。
- **持久化**：设置、人员池、排班结果都存在浏览器（`studio-roster-*`）或服务器，刷新不丢；可「清空全部」。
- **离线**：`manifest.json` + `sw.js`，装成桌面/主屏应用后断网可用。

## 场景

- 办公室 / 窗口 / 值班室按月排班，要求公平、能上墙打印、能给上级报一份表。
- 有人临时请假，需要手动换班并让统计立刻反映。
- 春节、国庆期间窗口关闭或加倍值守，需要按天特殊处理。

## 数据层（本地 / 服务器双模式）

页面不直接读写 `localStorage`，统一走 `assets/store-roster.js` 暴露的 `window.RosterStore`
（底层是 `assets/store-base.js` 的 `StudioStore`），所有方法返回 Promise：

| 方法 | 说明 |
|---|---|
| `get(key, fallback)` | 读状态，如 `get('state')`、`get('schedule')` |
| `set(key, value)` | 写状态，如 `set('schedule', {...})` |
| `list(collection)` | 读集合 |
| `push(collection, item)` | 写入一条（自动补 `id`），每次生成排班记进 `history` |
| `remove(collection, id)` | 删除一条 |
| `clear(collection?)` | 清空集合或本工具全部数据 |

用 `window.STUDIO_STORE_MODE` 切换后端：

- `'local'`（默认）：`localStorage`，键名前缀 `studio-roster-`。
- `'remote'`：`fetch(`${window.STUDIO_API || '/api'}/roster/...`)`，REST 约定
  `GET /roster/items?collection=history`、`POST /roster/items`、`DELETE /roster/items/<id>`、
  `GET /roster/state?key=schedule`、`PUT /roster/state`。远程失败自动回退本地并保留镜像，
  页头小字显示「已连接 / 本地模式」。

多人共用一张排班表时，把 `STUDIO_STORE_MODE` 设为 `'remote'` 并指向单位内网接口即可；
接口不可用不会白屏，自动退回本机存储。

## 技术

| 项 | 说明 |
|---|---|
| 依赖 | 无。原生 HTML/CSS/JS，无框架、无 CDN、无外部字体 |
| 共享样式 | `assets/style.css`、`assets/tool.css`（只读复用） |
| 页面样式 | `assets/tool-roster.css` |
| 逻辑 | `assets/tool-roster.js` |
| 数据层 | `assets/store-base.js` + `assets/store-roster.js` |
| 存储 | `localStorage`，前缀 `studio-roster-`；或 REST |
| 导出 | HTML table + `.xls`（Excel 直接打开）；打印用 `@page A4 portrait` |

## 本地运行

```bash
cd studio-roster
python -m http.server 8000
```

打开 <http://localhost:8000/>。直接双击 `index.html` 也能排班，只是 Service Worker 不生效。

## 部署

GitHub Pages：`main` 分支根目录，推送即更新。静态资源带 `?v=20261214d` 版本号，
改动后同步更新 `index.html` 的版本号与 `sw.js` 的 `CACHE` 名，避免旧缓存。

## 更新日志

### 2026-12-14
- 重写为完整版：人员池（星期偏好 / 排除）、公平轮转、起止日期、周末加人。
- 新增节假日 / 调休：按天「休」或「加倍」，自动跳过或叠加人数。
- 新增月历式网格与手动换班（点两人互换，统计实时更新）。
- 新增班次统计（总量 + 周末，CSS 柱状条）与缺人提示。
- 导出改为 HTML table `.xls`（排班表 + 统计表）；打印改为 A4 纵向月历式。
- 数据层改造：新增 `store-base.js` / `store-roster.js`，支持本地 / 服务器双模式与自动回退。
- 新增 `manifest.json`、`sw.js` 离线支持、页内使用说明、手机端适配。

### 2026-12-04
- 首版：填人员与周数自动排班，导出 CSV、打印 A4。
