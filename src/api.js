/* 接口封装：相对路径，部署在 /roster/ 等任意子路径都能用。密钥只在登录时发服务端校验。 */
const TOKEN_KEY = 'studio-roster-session'
export function getToken() { try { return localStorage.getItem(TOKEN_KEY) || '' } catch { return '' } }
export function setToken(t) {
  try { if (t) localStorage.setItem(TOKEN_KEY, t); else localStorage.removeItem(TOKEN_KEY) } catch { /* ignore */ }
}
function apiUrl(path) { return new URL(`api/${path.replace(/^\/+/, '')}`, window.location.href).toString() }
export function appBaseUrl() {
  const url = new URL(window.location.href)
  url.hash = ''; url.search = ''
  url.pathname = url.pathname.replace(/index\.html$/, '')
  if (!url.pathname.endsWith('/')) url.pathname += '/'
  return url.toString()
}
export function shareUrl(token) { return `${appBaseUrl()}#/s/${token}` }

export class ApiError extends Error {
  constructor(status, data) { super(data?.message || `请求失败（${status}）`); this.status = status; this.code = data?.code || '' }
}
async function request(path, { method = 'GET', body, auth = true } = {}) {
  const headers = {}
  if (body !== undefined) headers['Content-Type'] = 'application/json'
  if (auth && getToken()) headers.Authorization = `Bearer ${getToken()}`
  let res
  try { res = await fetch(apiUrl(path), { method, headers, body: body !== undefined ? JSON.stringify(body) : undefined }) }
  catch { throw new ApiError(0, { message: '网络连接失败，请检查网络后重试。' }) }
  const data = await res.json().catch(() => ({}))
  if (!res.ok) { if (res.status === 401 && auth) setToken(''); throw new ApiError(res.status, data) }
  return data
}
const enc = encodeURIComponent
export const api = {
  login: (key) => request('admin/login', { method: 'POST', body: { key }, auth: false }),
  logout: () => request('admin/logout', { method: 'POST', body: {} }),
  me: () => request('admin/me'),
  listPlans: () => request('admin/plans'),
  createPlan: (payload) => request('admin/plans', { method: 'POST', body: payload }),
  getPlan: (id) => request(`admin/plans/${enc(id)}`),
  updatePlan: (id, payload) => request(`admin/plans/${enc(id)}`, { method: 'PUT', body: payload }),
  deletePlan: (id) => request(`admin/plans/${enc(id)}`, { method: 'DELETE' }),
  duplicatePlan: (id, payload) => request(`admin/plans/${enc(id)}/duplicate`, { method: 'POST', body: payload || {} }),
  regenerateToken: (id) => request(`admin/plans/${enc(id)}/regenerate-token`, { method: 'POST', body: {} }),
  generate: (id) => request(`admin/plans/${enc(id)}/generate`, { method: 'POST', body: {} }),
  saveDays: (id, days) => request(`admin/plans/${enc(id)}/days`, { method: 'PUT', body: { days } }),
  addPerson: (id, payload) => request(`admin/plans/${enc(id)}/people`, { method: 'POST', body: payload }),
  updatePerson: (id, pid, payload) => request(`admin/plans/${enc(id)}/people/${enc(pid)}`, { method: 'PUT', body: payload }),
  deletePerson: (id, pid) => request(`admin/plans/${enc(id)}/people/${enc(pid)}`, { method: 'DELETE' }),
  importPeople: (id, text) => request(`admin/plans/${enc(id)}/people/import`, { method: 'POST', body: { text } }),
  publicPlan: (token) => request(`public/plans/${enc(token)}`, { auth: false }),
  async exportCsv(id) {
    const res = await fetch(apiUrl(`admin/plans/${enc(id)}/export.csv`), {
      headers: getToken() ? { Authorization: `Bearer ${getToken()}` } : {},
    })
    if (!res.ok) { const d = await res.json().catch(() => ({})); throw new ApiError(res.status, d) }
    const blob = await res.blob()
    const m = (res.headers.get('Content-Disposition') || '').match(/filename\*=UTF-8''([^;]+)/)
    const url = URL.createObjectURL(blob)
    const a = document.createElement('a')
    a.href = url; a.download = m ? decodeURIComponent(m[1]) : '值班排班表.csv'
    document.body.appendChild(a); a.click(); a.remove()
    setTimeout(() => URL.revokeObjectURL(url), 1000)
  },
}
export const WD_LABELS = ['一', '二', '三', '四', '五', '六', '日'] // 周一..周日
export function fmtDateCN(s) {
  if (!s) return '—'
  const [y, m, d] = s.split('-').map(Number)
  const wd = ['日', '一', '二', '三', '四', '五', '六'][new Date(y, m - 1, d).getDay()]
  return `${y}年${m}月${d}日（周${wd}）`
}
