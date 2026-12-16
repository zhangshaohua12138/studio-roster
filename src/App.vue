<script setup>
import { computed, onBeforeUnmount, onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import LoginView from './views/LoginView.vue'
import ShareView from './views/ShareView.vue'
import PlansView from './views/PlansView.vue'
import ScheduleView from './views/ScheduleView.vue'
import PeopleView from './views/PeopleView.vue'
import SettingsView from './views/SettingsView.vue'
import ShareAdminView from './views/ShareAdminView.vue'
import AdminLayout from './layout/AdminLayout.vue'
import { api, getToken, setToken } from './api.js'

/* hash 路由：#/s/:token 分享只读页（公开）；#/plans 计划列表；
   #/plan/:id/schedule|people|settings|share 管理端子页。 */
function parseHash() {
  const parts = window.location.hash.replace(/^#\/?/, '').split('/').filter(Boolean)
  if (parts[0] === 's' && parts[1]) return { name: 'share-public', token: decodeURIComponent(parts[1]) }
  if (parts[0] === 'plan' && parts[1]) {
    const page = ['schedule', 'people', 'settings', 'share'].includes(parts[2]) ? parts[2] : 'schedule'
    return { name: page, planId: decodeURIComponent(parts[1]) }
  }
  return { name: 'plans' }
}
const route = ref(parseHash())
const authed = ref(Boolean(getToken()))
const currentPlanName = ref('')
const TITLES = { plans: '排班计划', schedule: '排班表', people: '人员名单', settings: '排班设置', share: '分享查看' }
const title = computed(() => TITLES[route.value.name] || '值班排班')

function navigate(page, planId = route.value.planId) {
  const hash = page === 'plans' || !planId ? '#/plans' : `#/plan/${encodeURIComponent(planId)}/${page}`
  if (window.location.hash !== hash) window.location.hash = hash
  else route.value = parseHash()
}
function onHashChange() {
  route.value = parseHash()
  if (route.value.name === 'plans') currentPlanName.value = ''
}
async function verifySession() {
  if (!getToken()) { authed.value = false; return }
  try {
    await api.me()
    authed.value = true
    if (route.value.planId && !currentPlanName.value) {
      const data = await api.listPlans()
      const found = data.plans.find((p) => p.id === route.value.planId)
      if (found) currentPlanName.value = found.name
    }
  } catch { authed.value = false }
}
function onLogin() { authed.value = true; if (route.value.name === 'share-public') navigate('plans') }
async function onLogout() {
  try { await api.logout() } catch { /* ignore */ }
  setToken(''); authed.value = false
  ElMessage.success('已退出登录')
}
function onUnauthorized() { setToken(''); authed.value = false; ElMessage.warning('登录已过期，请重新输入密钥') }
function openPlan(plan, page = 'schedule') { currentPlanName.value = plan.name; navigate(page, plan.id) }

onMounted(() => {
  const m = window.location.pathname.match(/\/s\/([^/]+)\/?$/)
  if (m && !window.location.hash) window.location.hash = `#/s/${m[1]}`
  window.addEventListener('hashchange', onHashChange)
  if (route.value.name !== 'share-public') verifySession()
})
onBeforeUnmount(() => window.removeEventListener('hashchange', onHashChange))
</script>

<template>
  <ShareView v-if="route.name === 'share-public'" :key="route.token" :token="route.token" />
  <LoginView v-else-if="!authed" @login="onLogin" />
  <AdminLayout
    v-else
    :active="route.name"
    :title="title"
    :plan-id="route.planId || ''"
    :plan-name="currentPlanName"
    @navigate="(page) => navigate(page)"
    @logout="onLogout"
  >
    <PlansView v-if="route.name === 'plans'" @open-plan="openPlan" @unauthorized="onUnauthorized" />
    <ScheduleView
      v-else-if="route.name === 'schedule'" :key="route.planId" :plan-id="route.planId"
      @unauthorized="onUnauthorized" @plan-updated="(p) => (currentPlanName = p.name)"
      @navigate="(page) => navigate(page)"
    />
    <PeopleView
      v-else-if="route.name === 'people'" :key="route.planId" :plan-id="route.planId"
      @unauthorized="onUnauthorized" @plan-updated="(p) => (currentPlanName = p.name)"
      @navigate="(page) => navigate(page)"
    />
    <SettingsView
      v-else-if="route.name === 'settings'" :key="route.planId" :plan-id="route.planId"
      @unauthorized="onUnauthorized" @plan-updated="(p) => (currentPlanName = p.name)"
      @navigate="(page) => navigate(page)"
    />
    <ShareAdminView
      v-else-if="route.name === 'share'" :key="route.planId" :plan-id="route.planId"
      @unauthorized="onUnauthorized" @plan-updated="(p) => (currentPlanName = p.name)"
    />
  </AdminLayout>
</template>
