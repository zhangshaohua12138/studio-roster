#!/usr/bin/env node
/**
 * 值班排班后端 —— Node 原生 http，零第三方依赖。
 *
 * 环境变量：
 *   PORT        监听端口，默认 8103
 *   HOST        监听地址，默认 127.0.0.1（只给本机反代；直连测试可设 0.0.0.0）
 *   ACCESS_KEY  管理密钥（服务端校验，前端包里没有）。未设置时随机生成并打印到日志，
 *               正式部署必须注入固定值，否则每次重启密钥都会变。
 *   DATA_FILE   JSON 数据文件，默认 <项目根>/data/db.json
 *   BASE_PATH   部署子路径，如 /roster。反代若已剥掉前缀可不设；设了则两种都兼容。
 *   SESSION_DAYS 登录会话有效天数，默认 7
 *
 * 部署形态：本进程同时托管前端 dist/ 静态文件与 /api 接口，
 * 反代把 https://<域名>/roster/ 转到 http://127.0.0.1:8103/ 即可。
 */
import http from 'node:http'
import fs from 'node:fs'
import path from 'node:path'
import crypto from 'node:crypto'
import { fileURLToPath } from 'node:url'

const __dirname = path.dirname(fileURLToPath(import.meta.url))
const ROOT = path.resolve(__dirname, '..')
const DIST = path.join(ROOT, 'dist')

const PORT = Number(process.env.PORT || 8103)
const HOST = process.env.HOST || '127.0.0.1'
const BASE_PATH = (process.env.BASE_PATH || '').replace(/\/+$/, '')
const DATA_FILE = process.env.DATA_FILE
  ? path.resolve(process.env.DATA_FILE)
  : path.join(ROOT, 'data', 'db.json')
const SESSION_MS = Math.max(1, Number(process.env.SESSION_DAYS || 7)) * 24 * 3600 * 1000

let ACCESS_KEY = process.env.ACCESS_KEY || ''
if (!ACCESS_KEY) {
  ACCESS_KEY = crypto.randomBytes(12).toString('base64url')
  console.warn('[roster] 警告：未设置 ACCESS_KEY，已随机生成本次运行的密钥（重启即变）：')
  console.warn(`[roster]   ACCESS_KEY=${ACCESS_KEY}`)
  console.warn('[roster] 正式部署请通过环境变量注入固定密钥。')
}

/* ------------------------------------------------------------------ 数据层 */

function emptyDb() {
  return { version: 1, plans: [] }
}

function loadDb() {
  if (!fs.existsSync(DATA_FILE)) return emptyDb()
  try {
    const parsed = JSON.parse(fs.readFileSync(DATA_FILE, 'utf8'))
    if (!parsed || !Array.isArray(parsed.plans)) throw new Error('数据结构不对')
    return parsed
  } catch (err) {
    // 主文件损坏：先留证，再依次尝试备份轮转文件
    const stamp = new Date().toISOString().replace(/[:.]/g, '-')
    const corrupt = `${DATA_FILE}.corrupt-${stamp}`
    try { fs.renameSync(DATA_FILE, corrupt) } catch { /* ignore */ }
    console.error(`[roster] 数据文件损坏（${err.message}），已改名保留：${corrupt}`)
    for (let i = 1; i <= 5; i++) {
      const bak = `${DATA_FILE}.bak.${i}`
      if (!fs.existsSync(bak)) continue
      try {
        const parsed = JSON.parse(fs.readFileSync(bak, 'utf8'))
        if (parsed && Array.isArray(parsed.plans)) {
          console.error(`[roster] 已从备份恢复：${bak}`)
          return parsed
        }
      } catch { /* 继续试下一份 */ }
    }
    console.error('[roster] 无可用备份，以空数据启动。')
    return emptyDb()
  }
}

const db = loadDb()

let lastBackupAt = 0
function rotateBackups() {
  // 备份轮转最多每 10 秒一次，避免签到高峰时频繁拷贝；原子写本身每次都做。
  const now = Date.now()
  if (now - lastBackupAt < 10_000) return
  if (!fs.existsSync(DATA_FILE)) return
  lastBackupAt = now
  try {
    for (let i = 5; i >= 2; i--) {
      const src = `${DATA_FILE}.bak.${i - 1}`
      if (fs.existsSync(src)) fs.renameSync(src, `${DATA_FILE}.bak.${i}`)
    }
    fs.copyFileSync(DATA_FILE, `${DATA_FILE}.bak.1`)
  } catch (err) {
    console.error('[roster] 备份轮转失败：', err.message)
  }
}

function saveDb() {
  fs.mkdirSync(path.dirname(DATA_FILE), { recursive: true })
  rotateBackups()
  const tmp = `${DATA_FILE}.tmp-${process.pid}`
  const payload = JSON.stringify(db, null, 2)
  const fd = fs.openSync(tmp, 'w')
  try {
    fs.writeSync(fd, payload)
    fs.fsyncSync(fd)
  } finally {
    fs.closeSync(fd)
  }
  fs.renameSync(tmp, DATA_FILE) // 同目录 rename 是原子替换
}

// 从备份恢复后主文件不存在：立即落盘一份，避免下次启动再走恢复流程
if (!fs.existsSync(DATA_FILE) && db.plans.length) {
  try { saveDb() } catch (err) { console.error('[roster] 恢复落盘失败：', err.message) }
}

/* ------------------------------------------------------------------ 工具 */

const nowIso = () => new Date().toISOString()
const uid = () => crypto.randomBytes(9).toString('base64url')
const shareToken = () => crypto.randomBytes(18).toString('base64url') // 144bit，不可猜

function sha256(s) {
  return crypto.createHash('sha256').update(String(s)).digest()
}
function safeEqual(a, b) {
  return crypto.timingSafeEqual(sha256(a), sha256(b))
}
function cleanStr(v, max) {
  if (typeof v !== 'string') return ''
  return v.replace(/[\u0000-\u001f\u007f]/g, '').trim().slice(0, max)
}
function normalizePhone(v) {
  return String(v || '').replace(/[\s\-()]/g, '').replace(/^\+86/, '')
}
function validPhone(phone) {
  return /^1[3-9]\d{9}$/.test(phone) || /^\+?\d{6,15}$/.test(phone)
}
function fmtTime(iso) {
  if (!iso) return ''
  const d = new Date(iso)
  if (Number.isNaN(d.getTime())) return String(iso)
  const p = (n) => String(n).padStart(2, '0')
  return `${d.getFullYear()}-${p(d.getMonth() + 1)}-${p(d.getDate())} ${p(d.getHours())}:${p(d.getMinutes())}:${p(d.getSeconds())}`
}

/* ------------------------------------------------------------------ 会话 */

const sessions = new Map() // sha256(token) hex -> expiresAt
function createSession() {
  const token = crypto.randomBytes(32).toString('base64url')
  sessions.set(sha256(token).toString('hex'), Date.now() + SESSION_MS)
  return token
}
function checkSession(req) {
  const auth = req.headers.authorization || ''
  const m = auth.match(/^Bearer\s+(.+)$/i)
  if (!m) return false
  const key = sha256(m[1].trim()).toString('hex')
  const exp = sessions.get(key)
  if (!exp) return false
  if (exp < Date.now()) {
    sessions.delete(key)
    return false
  }
  return true
}
function dropSession(req) {
  const m = (req.headers.authorization || '').match(/^Bearer\s+(.+)$/i)
  if (m) sessions.delete(sha256(m[1].trim()).toString('hex'))
}

/* ------------------------------------------------------------------ 限流 */

const buckets = new Map() // key -> {count, resetAt}
function rateLimit(key, limit, windowMs) {
  const now = Date.now()
  let b = buckets.get(key)
  if (!b || b.resetAt <= now) {
    b = { count: 0, resetAt: now + windowMs }
    buckets.set(key, b)
  }
  b.count += 1
  if (buckets.size > 5000) {
    for (const [k, v] of buckets) if (v.resetAt <= now) buckets.delete(k)
  }
  return b.count <= limit
}
function clientIp(req) {
  // 只在本机反代场景下信任 X-Forwarded-For 的第一段；直连时该头可伪造，
  // 但限流是防刷的软措施，且管理接口另有密钥校验，可接受。
  const xff = req.headers['x-forwarded-for']
  if (typeof xff === 'string' && xff) return xff.split(',')[0].trim()
  return req.socket.remoteAddress || 'unknown'
}

/* ------------------------------------------------------------------ HTTP 基础 */

function sendJson(res, status, obj) {
  const body = JSON.stringify(obj)
  res.writeHead(status, {
    'Content-Type': 'application/json; charset=utf-8',
    'Content-Length': Buffer.byteLength(body),
    'Cache-Control': 'no-store',
  })
  res.end(body)
}
function sendError(res, status, code, message, extra = {}) {
  sendJson(res, status, { ok: false, code, message, ...extra })
}

const MAX_BODY = 2 * 1024 * 1024
function readBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = []
    let size = 0
    req.on('data', (c) => {
      size += c.length
      if (size > MAX_BODY) {
        reject(Object.assign(new Error('请求体过大'), { status: 413 }))
        req.destroy()
        return
      }
      chunks.push(c)
    })
    req.on('end', () => {
      const text = Buffer.concat(chunks).toString('utf8')
      if (!text) return resolve({})
      try {
        resolve(JSON.parse(text))
      } catch {
        reject(Object.assign(new Error('JSON 格式不正确'), { status: 400 }))
      }
    })
    req.on('error', reject)
  })
}

function securityHeaders(res) {
  res.setHeader('X-Content-Type-Options', 'nosniff')
  res.setHeader('X-Frame-Options', 'SAMEORIGIN')
  res.setHeader('Referrer-Policy', 'same-origin')
  res.setHeader(
    'Content-Security-Policy',
    "default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data: blob:; connect-src 'self'; font-src 'self' data:; base-uri 'self'; form-action 'self'",
  )
}

/* ------------------------------------------------------------------ 领域逻辑
 * 排班计划 plan：
 *   { id, token(分享只读), name, startDate, endDate, perDay(每班人数), weekendExtra,
 *     holidaysText(一行一条：日期,休 / 日期,加倍), note,
 *     shifts:[{id,name,time}], people:[{id,name,phone,off,days:[周日..周六 0/1]}],
 *     days:[{date, off, double, assignments:{shiftId:[personId]}}], createdAt, updatedAt }
 */

const DATE_RE = /^\d{4}-\d{2}-\d{2}$/
function parseDate(s) {
  if (!DATE_RE.test(s || '')) return null
  const [y, m, d] = s.split('-').map(Number)
  const dt = new Date(y, m - 1, d)
  return dt.getFullYear() === y && dt.getMonth() === m - 1 && dt.getDate() === d ? dt : null
}
function fmtDate(dt) {
  const p = (n) => String(n).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}
function addDays(dt, n) { return new Date(dt.getFullYear(), dt.getMonth(), dt.getDate() + n) }
const WD_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']

function holidayMap(plan) {
  const map = {}
  String(plan.holidaysText || '').split(/\r?\n/).forEach((line) => {
    const m = line.trim().match(/^(\d{4}-\d{2}-\d{2})\s*[,，\s]\s*(休|加倍|off|double)/i)
    if (m) map[m[1]] = /休|off/i.test(m[2]) ? 'off' : 'double'
  })
  return map
}

function planStats(plan) {
  const counts = {}
  plan.people.forEach((p) => { counts[p.id] = { total: 0, weekend: 0 } })
  let slots = 0
  for (const day of plan.days || []) {
    const wd = parseDate(day.date)?.getDay()
    for (const ids of Object.values(day.assignments || {})) {
      for (const pid of ids) {
        slots += 1
        if (counts[pid]) {
          counts[pid].total += 1
          if (wd === 0 || wd === 6) counts[pid].weekend += 1
        }
      }
    }
  }
  return {
    peopleCount: plan.people.filter((p) => !p.off).length,
    dayCount: (plan.days || []).length,
    slots,
    counts,
  }
}

function publicPlan(plan, { full = true } = {}) {
  const base = {
    id: plan.id,
    token: plan.token,
    name: plan.name,
    startDate: plan.startDate,
    endDate: plan.endDate,
    perDay: plan.perDay,
    weekendExtra: plan.weekendExtra,
    holidaysText: plan.holidaysText,
    note: plan.note,
    shifts: plan.shifts,
    createdAt: plan.createdAt,
    updatedAt: plan.updatedAt,
    stats: planStats(plan),
  }
  if (full) {
    base.people = plan.people
    base.days = plan.days
  }
  return base
}

/** 分享只读视图：不带电话等管理信息之外的字段（电话保留，方便值班联系）。 */
function sharePlan(plan) {
  const byId = Object.fromEntries(plan.people.map((p) => [p.id, p]))
  return {
    name: plan.name,
    startDate: plan.startDate,
    endDate: plan.endDate,
    note: plan.note,
    shifts: plan.shifts,
    updatedAt: plan.updatedAt,
    days: (plan.days || []).map((day) => ({
      date: day.date,
      off: day.off,
      double: day.double,
      assignments: Object.fromEntries(
        Object.entries(day.assignments || {}).map(([sid, ids]) => [
          sid,
          ids.map((pid) => byId[pid] ? { name: byId[pid].name, phone: byId[pid].phone } : { name: '（已删除）', phone: '' }),
        ]),
      ),
    })),
  }
}

function findPlan(id) { return db.plans.find((p) => p.id === id) }
function findPlanByToken(token) { return db.plans.find((p) => p.token === token) }

function cleanShifts(v, base) {
  const src = Array.isArray(v) ? v : base
  if (!Array.isArray(src) || !src.length) return [{ id: uid(), name: '全天', time: '' }]
  return src.slice(0, 6).map((s) => ({
    id: cleanStr(s?.id, 40) || uid(),
    name: cleanStr(s?.name, 20) || '班次',
    time: cleanStr(s?.time, 40),
  }))
}

function parsePlanInput(body, base = {}) {
  const name = cleanStr(body.name ?? base.name, 80)
  if (!name) return { error: '计划名称不能为空' }
  const startDate = cleanStr(body.startDate ?? base.startDate ?? '', 10)
  const endDate = cleanStr(body.endDate ?? base.endDate ?? '', 10)
  if (!parseDate(startDate) || !parseDate(endDate)) return { error: '起止日期不正确' }
  const span = (parseDate(endDate) - parseDate(startDate)) / 86400000
  if (span < 0) return { error: '结束日期不能早于开始日期' }
  if (span > 366) return { error: '排班周期最长一年' }
  const perDay = Math.min(20, Math.max(1, Number(body.perDay ?? base.perDay ?? 1) || 1))
  const weekendExtra = Math.min(10, Math.max(0, Number(body.weekendExtra ?? base.weekendExtra ?? 0) || 0))
  return {
    value: {
      name,
      startDate,
      endDate,
      perDay,
      weekendExtra,
      holidaysText: String(body.holidaysText ?? base.holidaysText ?? '').replace(/[^\n\r\u0020-\uFFFF]/g, '').trim().slice(0, 4000),
      note: cleanStr(body.note ?? base.note ?? '', 500),
      shifts: cleanShifts(body.shifts, base.shifts),
    },
  }
}

function cleanPerson(body, base = {}) {
  const name = cleanStr(body.name ?? base.name, 40)
  if (!name) return { error: '姓名不能为空' }
  let days = Array.isArray(body.days) ? body.days : base.days
  if (!Array.isArray(days) || days.length !== 7) days = [1, 1, 1, 1, 1, 1, 1]
  return {
    value: {
      name,
      phone: normalizePhone(body.phone ?? base.phone ?? ''),
      off: Boolean(body.off ?? base.off ?? false),
      days: days.map((v) => (v ? 1 : 0)),
    },
  }
}

/** 公平轮排：按累计班次少者优先、避开连班（能避则避）、尊重可值星期；
 *  周末加人、节假日休/加倍。返回 days 数组。 */
function generateSchedule(plan) {
  const start = parseDate(plan.startDate)
  const end = parseDate(plan.endDate)
  const holidays = holidayMap(plan)
  const pool = plan.people.filter((p) => !p.off && p.name.trim())
  const counts = {}
  const weekendCounts = {}
  const lastIdx = {}
  pool.forEach((p) => { counts[p.id] = 0; weekendCounts[p.id] = 0; lastIdx[p.id] = -999 })
  const days = []
  let idx = 0
  for (let dt = start; dt <= end; dt = addDays(dt, 1), idx++) {
    const date = fmtDate(dt)
    const wd = dt.getDay()
    const isWeekend = wd === 0 || wd === 6
    const hol = holidays[date]
    if (hol === 'off') {
      days.push({ date, off: true, double: false, assignments: {} })
      continue
    }
    let need = plan.perDay + (isWeekend ? plan.weekendExtra : 0)
    if (hol === 'double') need *= 2
    const assignments = {}
    const usedToday = new Set()
    for (const shift of plan.shifts) {
      let cand = pool.filter((p) => p.days[wd] && !usedToday.has(p.id))
      // 人手不够时放宽：允许同日多班，再放宽星期限制
      if (cand.length < need) cand = pool.filter((p) => p.days[wd])
      if (cand.length < need) cand = [...pool]
      const fresh = cand.filter((p) => lastIdx[p.id] !== idx - 1)
      const usable = fresh.length >= need ? fresh : cand
      const sorted = [...usable].sort((a, b) =>
        counts[a.id] - counts[b.id] ||
        (isWeekend ? weekendCounts[a.id] - weekendCounts[b.id] : 0) ||
        lastIdx[a.id] - lastIdx[b.id] ||
        a.name.localeCompare(b.name, 'zh'))
      const picked = sorted.slice(0, need)
      assignments[shift.id] = picked.map((p) => p.id)
      for (const p of picked) {
        counts[p.id] += 1
        if (isWeekend) weekendCounts[p.id] += 1
        lastIdx[p.id] = idx
        usedToday.add(p.id)
      }
    }
    days.push({ date, off: false, double: hol === 'double', assignments })
  }
  return days
}

function csvEscape(v) {
  const s = String(v ?? '')
  return /[",\r\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s
}

/* ------------------------------------------------------------------ 路由 */

async function handleApi(req, res, pathname, query) {
  const method = req.method
  const ip = clientIp(req)

  if (pathname === '/api/health') {
    return sendJson(res, 200, { ok: true, service: 'studio-roster', time: nowIso() })
  }

  /* ---- 分享只读 ---- */
  const pubMatch = pathname.match(/^\/api\/public\/plans\/([^/]+)$/)
  if (pubMatch) {
    if (method !== 'GET') return sendError(res, 405, 'METHOD_NOT_ALLOWED', '方法不允许')
    const plan = findPlanByToken(decodeURIComponent(pubMatch[1]))
    if (!plan) return sendError(res, 404, 'PLAN_NOT_FOUND', '排班链接不存在或已失效，请向管理员确认最新链接。')
    return sendJson(res, 200, { ok: true, plan: sharePlan(plan) })
  }

  /* ---- 管理端 ---- */
  if (pathname === '/api/admin/login' && method === 'POST') {
    if (!rateLimit(`login:${ip}`, 10, 5 * 60_000)) {
      return sendError(res, 429, 'RATE_LIMITED', '登录尝试太频繁，请 5 分钟后再试。')
    }
    const body = await readBody(req)
    const key = typeof body.key === 'string' ? body.key : ''
    if (!key || !safeEqual(key, ACCESS_KEY)) {
      return sendError(res, 401, 'INVALID_KEY', '密钥不正确，请重新输入。')
    }
    return sendJson(res, 200, { ok: true, token: createSession(), expiresInDays: SESSION_MS / 86400000 })
  }

  if (pathname.startsWith('/api/admin/')) {
    if (!rateLimit(`admin:${ip}`, 600, 60_000)) {
      return sendError(res, 429, 'RATE_LIMITED', '请求太频繁，请稍后再试。')
    }
    if (!checkSession(req)) {
      return sendError(res, 401, 'UNAUTHORIZED', '登录已过期，请重新输入密钥。')
    }
    if (pathname === '/api/admin/logout' && method === 'POST') {
      dropSession(req)
      return sendJson(res, 200, { ok: true })
    }
    if (pathname === '/api/admin/me' && method === 'GET') {
      return sendJson(res, 200, { ok: true })
    }

    if (pathname === '/api/admin/plans' && method === 'GET') {
      const list = [...db.plans]
        .sort((a, b) => b.updatedAt.localeCompare(a.updatedAt))
        .map((p) => publicPlan(p, { full: false }))
      return sendJson(res, 200, { ok: true, plans: list })
    }
    if (pathname === '/api/admin/plans' && method === 'POST') {
      const body = await readBody(req)
      const { value, error } = parsePlanInput(body)
      if (error) return sendError(res, 400, 'INVALID_INPUT', error)
      const plan = {
        id: uid(),
        token: shareToken(),
        ...value,
        people: Array.isArray(body.people)
          ? body.people.map((p) => cleanPerson(p).value).filter(Boolean).map((p) => ({ id: uid(), ...p }))
          : [],
        days: [],
        createdAt: nowIso(),
        updatedAt: nowIso(),
      }
      if (plan.people.length) plan.days = generateSchedule(plan)
      db.plans.push(plan)
      saveDb()
      return sendJson(res, 201, { ok: true, plan: publicPlan(plan) })
    }

    const planMatch = pathname.match(/^\/api\/admin\/plans\/([^/]+)(?:\/(.+))?$/)
    if (planMatch) {
      const plan = findPlan(decodeURIComponent(planMatch[1]))
      if (!plan) return sendError(res, 404, 'PLAN_NOT_FOUND', '排班计划不存在。')
      const sub = planMatch[2] || ''
      const touch = () => { plan.updatedAt = nowIso(); saveDb() }

      if (!sub && method === 'GET') {
        return sendJson(res, 200, { ok: true, plan: publicPlan(plan) })
      }
      if (!sub && (method === 'PUT' || method === 'PATCH')) {
        const body = await readBody(req)
        const { value, error } = parsePlanInput(body, plan)
        if (error) return sendError(res, 400, 'INVALID_INPUT', error)
        Object.assign(plan, value)
        touch()
        return sendJson(res, 200, { ok: true, plan: publicPlan(plan) })
      }
      if (!sub && method === 'DELETE') {
        db.plans = db.plans.filter((p) => p.id !== plan.id)
        saveDb()
        return sendJson(res, 200, { ok: true })
      }
      if (sub === 'duplicate' && method === 'POST') {
        const body = await readBody(req)
        const copy = JSON.parse(JSON.stringify(plan))
        copy.id = uid()
        copy.token = shareToken()
        copy.name = cleanStr(body.name, 80) || `${plan.name}（副本）`
        if (parseDate(body.startDate) && parseDate(body.endDate)) {
          copy.startDate = body.startDate
          copy.endDate = body.endDate
          copy.days = generateSchedule(copy)
        }
        copy.createdAt = nowIso()
        copy.updatedAt = nowIso()
        db.plans.push(copy)
        saveDb()
        return sendJson(res, 201, { ok: true, plan: publicPlan(copy) })
      }
      if (sub === 'regenerate-token' && method === 'POST') {
        plan.token = shareToken()
        touch()
        return sendJson(res, 200, { ok: true, plan: publicPlan(plan, { full: false }) })
      }
      if (sub === 'generate' && method === 'POST') {
        if (!plan.people.some((p) => !p.off)) {
          return sendError(res, 400, 'NO_PEOPLE', '人员名单是空的，先添加值班人员再生成排班。')
        }
        plan.days = generateSchedule(plan)
        touch()
        return sendJson(res, 200, { ok: true, plan: publicPlan(plan) })
      }
      if (sub === 'days' && method === 'PUT') {
        // 手动调整：整体保存 days（换班/改某天），做结构清洗
        const body = await readBody(req)
        if (!Array.isArray(body.days)) return sendError(res, 400, 'INVALID_INPUT', '排班数据不正确')
        const peopleIds = new Set(plan.people.map((p) => p.id))
        const shiftIds = new Set(plan.shifts.map((s) => s.id))
        plan.days = body.days
          .filter((d) => parseDate(d?.date))
          .slice(0, 400)
          .map((d) => ({
            date: d.date,
            off: Boolean(d.off),
            double: Boolean(d.double),
            assignments: Object.fromEntries(
              Object.entries(d.assignments || {})
                .filter(([sid]) => shiftIds.has(sid))
                .map(([sid, ids]) => [sid, (Array.isArray(ids) ? ids : []).filter((pid) => peopleIds.has(pid)).slice(0, 30)]),
            ),
          }))
          .sort((a, b) => a.date.localeCompare(b.date))
        touch()
        return sendJson(res, 200, { ok: true, plan: publicPlan(plan) })
      }

      /* ---- 人员 ---- */
      if (sub === 'people' && method === 'POST') {
        const body = await readBody(req)
        const { value, error } = cleanPerson(body)
        if (error) return sendError(res, 400, 'INVALID_INPUT', error)
        const person = { id: uid(), ...value }
        plan.people.push(person)
        touch()
        return sendJson(res, 201, { ok: true, person, plan: publicPlan(plan) })
      }
      if (sub === 'people/import' && method === 'POST') {
        const body = await readBody(req)
        const lines = String(body.text || '').split(/\r?\n/).map((l) => l.trim()).filter(Boolean)
        let added = 0
        let skipped = 0
        for (const line of lines) {
          if (/^(姓名|名字|name)/i.test(line) && /手机|电话|phone/i.test(line)) continue
          const parts = line.split(/[\t,，;；]|\s{2,}/).map((s) => s.trim()).filter(Boolean)
          let phone = ''
          const rest = []
          for (const part of parts) {
            const np = normalizePhone(part)
            if (!phone && /^\d{6,15}$/.test(np)) phone = np
            else rest.push(part)
          }
          const name = cleanStr(rest[0] || '', 40)
          if (!name) { skipped += 1; continue }
          if (plan.people.some((p) => p.name === name && (p.phone || '') === phone)) { skipped += 1; continue }
          plan.people.push({ id: uid(), name, phone, off: false, days: [1, 1, 1, 1, 1, 1, 1] })
          added += 1
        }
        touch()
        return sendJson(res, 200, { ok: true, added, skipped, plan: publicPlan(plan) })
      }
      const personMatch = sub.match(/^people\/([^/]+)$/)
      if (personMatch && (method === 'PUT' || method === 'PATCH')) {
        const person = plan.people.find((p) => p.id === decodeURIComponent(personMatch[1]))
        if (!person) return sendError(res, 404, 'NOT_FOUND', '人员不存在。')
        const body = await readBody(req)
        const { value, error } = cleanPerson(body, person)
        if (error) return sendError(res, 400, 'INVALID_INPUT', error)
        Object.assign(person, value)
        touch()
        return sendJson(res, 200, { ok: true, person, plan: publicPlan(plan) })
      }
      if (personMatch && method === 'DELETE') {
        const pid = decodeURIComponent(personMatch[1])
        const before = plan.people.length
        plan.people = plan.people.filter((p) => p.id !== pid)
        if (plan.people.length === before) return sendError(res, 404, 'NOT_FOUND', '人员不存在。')
        for (const day of plan.days) {
          for (const sid of Object.keys(day.assignments || {})) {
            day.assignments[sid] = day.assignments[sid].filter((x) => x !== pid)
          }
        }
        touch()
        return sendJson(res, 200, { ok: true, plan: publicPlan(plan) })
      }

      if (sub === 'export.csv' && method === 'GET') {
        const byId = Object.fromEntries(plan.people.map((p) => [p.id, p]))
        const rows = [['日期', '星期', '班次', '值班人员', '电话', '备注']]
        for (const day of plan.days || []) {
          const wd = WD_CN[parseDate(day.date)?.getDay() ?? 0]
          if (day.off) {
            rows.push([day.date, wd, '', '（节假日，不排班）', '', ''])
            continue
          }
          for (const shift of plan.shifts) {
            const ids = day.assignments?.[shift.id] || []
            if (!ids.length) {
              rows.push([day.date, wd, shift.name + (shift.time ? `（${shift.time}）` : ''), '（未安排）', '', day.double ? '加倍' : ''])
            }
            for (const pid of ids) {
              const p = byId[pid]
              rows.push([day.date, wd, shift.name + (shift.time ? `（${shift.time}）` : ''), p?.name || '', p?.phone || '', day.double ? '加倍' : ''])
            }
          }
        }
        // 班次统计附在表尾
        const stats = planStats(plan)
        rows.push([], ['班次统计', '', '', '总班次', '周末班次', ''])
        ;[...plan.people]
          .sort((a, b) => (stats.counts[b.id]?.total || 0) - (stats.counts[a.id]?.total || 0))
          .forEach((p) => rows.push([p.name, '', '', stats.counts[p.id]?.total || 0, stats.counts[p.id]?.weekend || 0, p.off ? '已停用' : '']))
        const csv = '\uFEFF' + rows.map((r) => r.map(csvEscape).join(',')).join('\r\n') + '\r\n'
        const filename = `${plan.name.replace(/[\\/:*?"<>|]/g, '_')}-值班排班表.csv`
        res.writeHead(200, {
          'Content-Type': 'text/csv; charset=utf-8',
          'Content-Disposition': `attachment; filename*=UTF-8''${encodeURIComponent(filename)}`,
          'Cache-Control': 'no-store',
        })
        return res.end(csv)
      }
    }
    return sendError(res, 404, 'NOT_FOUND', '接口不存在。')
  }

  return sendError(res, 404, 'NOT_FOUND', '接口不存在。')
}

/* ------------------------------------------------------------------ 静态文件 */

const MIME = {
  '.html': 'text/html; charset=utf-8',
  '.js': 'text/javascript; charset=utf-8',
  '.css': 'text/css; charset=utf-8',
  '.json': 'application/json; charset=utf-8',
  '.svg': 'image/svg+xml',
  '.png': 'image/png',
  '.jpg': 'image/jpeg',
  '.jpeg': 'image/jpeg',
  '.ico': 'image/x-icon',
  '.woff': 'font/woff',
  '.woff2': 'font/woff2',
  '.map': 'application/json; charset=utf-8',
  '.txt': 'text/plain; charset=utf-8',
}

function serveStatic(req, res, pathname) {
  // 分享查看短链 /s/:token → 转 hash 路由（相对跳转，兼容任意子路径部署）
  const signMatch = pathname.match(/^\/s\/([^/]+)\/?$/)
  if (signMatch) {
    res.writeHead(302, { Location: `../#/s/${signMatch[1]}` })
    return res.end()
  }
  let rel = pathname === '/' ? 'index.html' : pathname.replace(/^\/+/, '')
  try { rel = decodeURIComponent(rel) } catch { /* keep raw */ }
  const filePath = path.normalize(path.join(DIST, rel))
  if (!filePath.startsWith(DIST)) {
    res.writeHead(403); return res.end('Forbidden')
  }
  fs.stat(filePath, (err, stat) => {
    if (!err && stat.isFile()) {
      const ext = path.extname(filePath).toLowerCase()
      const isAsset = rel.startsWith('assets/')
      res.writeHead(200, {
        'Content-Type': MIME[ext] || 'application/octet-stream',
        'Cache-Control': isAsset
          ? 'public, max-age=31536000, immutable'
          : 'no-cache',
      })
      if (req.method === 'HEAD') return res.end()
      return fs.createReadStream(filePath).pipe(res)
    }
    // SPA 回退：非文件路径一律回 index.html（前端 hash 路由接管）
    const indexPath = path.join(DIST, 'index.html')
    if (fs.existsSync(indexPath)) {
      res.writeHead(200, { 'Content-Type': MIME['.html'], 'Cache-Control': 'no-cache' })
      if (req.method === 'HEAD') return res.end()
      return fs.createReadStream(indexPath).pipe(res)
    }
    res.writeHead(503, { 'Content-Type': 'text/plain; charset=utf-8' })
    res.end('前端尚未构建：请先在项目目录执行 npm install && npm run build')
  })
}

/* ------------------------------------------------------------------ 启动 */

const server = http.createServer(async (req, res) => {
  securityHeaders(res)
  try {
    const url = new URL(req.url || '/', 'http://localhost')
    let pathname = url.pathname
    // BASE_PATH 兼容：反代没剥前缀时在这里剥掉
    if (BASE_PATH && (pathname === BASE_PATH || pathname.startsWith(BASE_PATH + '/'))) {
      pathname = pathname.slice(BASE_PATH.length) || '/'
    }
    if (pathname.startsWith('/api/')) {
      await handleApi(req, res, pathname, url.searchParams)
    } else if (req.method === 'GET' || req.method === 'HEAD') {
      serveStatic(req, res, pathname)
    } else {
      sendError(res, 405, 'METHOD_NOT_ALLOWED', '方法不允许')
    }
  } catch (err) {
    console.error('[roster] 请求处理出错：', err)
    if (!res.headersSent) {
      sendError(res, err.status || 500, 'SERVER_ERROR', err.status ? err.message : '服务器内部错误，请稍后再试。')
    } else {
      res.end()
    }
  }
})

server.listen(PORT, HOST, () => {
  console.log(`[roster] 值班排班服务已启动 http://${HOST}:${PORT}/`)
  console.log(`[roster] 数据文件：${DATA_FILE}（排班计划 ${db.plans.length} 个）`)
  if (BASE_PATH) console.log(`[roster] BASE_PATH=${BASE_PATH}`)
})
