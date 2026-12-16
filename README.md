# 值班排班（studio-roster）

独立项目：Vue 3 + Element Plus 管理端 + 分享只读页 + Node 零依赖后端。
线上：https://studio.jevious.top/roster/ （官网只放入口链接）

## 功能
- 多个排班计划（按月/任意周期），复制计划
- 人员名单：电话、可值班星期、停用、批量导入
- 班次设置：全天 / 白班夜班 / 自定义多班次，每班人数、周末加人
- 自动公平轮排：累计班次少者优先、避开连班、尊重可值星期、周末班次单独均衡
- 节假日：`日期,休` 不排班，`日期,加倍` 人数翻倍
- 手动调整：点两个人互换班次；点某一天单独改安排
- 班次统计（总班次/周末班次）、导出 CSV（Excel 可开，含统计）、打印月历排班表
- 分享只读链接 + 二维码：值班人员免登录看排班、搜自己名字、看今天谁值班；可换新链接作废旧的

## 运行
```bash
npm install
npm run build
ACCESS_KEY=<管理密钥> PORT=8103 node server/index.js
```
环境变量：`PORT`(8103) `HOST`(127.0.0.1) `ACCESS_KEY`(必填，服务端校验) `DATA_FILE` `BASE_PATH`(/roster) `SESSION_DAYS`(7)

## 部署（官网服务器）
- 程序 `/opt/studio-roster`，systemd 服务 `studio-roster`，监听 127.0.0.1:8103
- 数据 `/var/lib/studio-roster/db.json`（原子写 + 5 份轮转备份）
- 密钥 `/etc/studio-roster.env`（600）
- nginx `location ^~ /roster/` 反代（必须带 ^~，否则静态正则抢 JS/CSS 致白屏）
