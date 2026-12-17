<script setup>
import { computed, onMounted, ref } from 'vue'
import { Search } from '@element-plus/icons-vue'
import { api, fmtDateCN } from '../api.js'
import ScheduleGrid from '../components/ScheduleGrid.vue'

const props = defineProps({ token: { type: String, required: true } })
const loading = ref(true)
const error = ref('')
const plan = ref(null)
const keyword = ref('')

async function reload() {
  loading.value = true; error.value = ''
  try { plan.value = (await api.publicPlan(props.token)).plan; if (plan.value?.name) document.title = `${plan.value.name} · 值班排班` }
  catch (e) { error.value = e.message }
  finally { loading.value = false }
}
onMounted(reload)

const names = computed(() => {
  if (!plan.value) return []
  const set = new Set()
  for (const day of plan.value.days) {
    for (const list of Object.values(day.assignments || {})) list.forEach((p) => set.add(p.name))
  }
  return [...set].sort((a, b) => a.localeCompare(b, 'zh'))
})
const myDays = computed(() => {
  const name = keyword.value.trim()
  if (!name || !plan.value) return []
  const out = []
  for (const day of plan.value.days) {
    for (const shift of plan.value.shifts) {
      if ((day.assignments?.[shift.id] || []).some((p) => p.name === name)) {
        out.push({ date: day.date, shift: shift.name, time: shift.time })
      }
    }
  }
  return out
})
const todayDuty = computed(() => {
  if (!plan.value) return []
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const day = plan.value.days.find((d) => d.date === today)
  if (!day || day.off) return []
  return plan.value.shifts.flatMap((s) => (day.assignments?.[s.id] || []).map((p) => ({ shift: s.name, ...p })))
})
</script>

<template>
  <div class="share-page">
    <div v-loading="loading" class="share-inner">
      <el-result v-if="error" icon="warning" title="排班链接打不开" :sub-title="error"><template #extra><el-button type="primary" size="large" @click="reload">重新加载</el-button></template></el-result>
      <template v-else-if="plan">
        <header class="share-head">
          <p class="eyebrow">工作室 · 值班排班</p>
          <h1>{{ plan.name }}</h1>
          <p class="muted">
            {{ fmtDateCN(plan.startDate) }} 至 {{ fmtDateCN(plan.endDate) }}
            <template v-if="plan.note">· {{ plan.note }}</template>
          </p>
          <div v-if="todayDuty.length" class="today-card">
            <span class="today-label">今天值班</span>
            <span v-for="(t, i) in todayDuty" :key="i" class="today-person">
              {{ plan.shifts.length > 1 ? `${t.shift} ` : '' }}{{ t.name }}
              <a v-if="t.phone" :href="`tel:${t.phone}`">{{ t.phone }}</a>
            </span>
          </div>
        </header>

        <div class="search-card">
          <el-select
            v-model="keyword" filterable clearable placeholder="选你的名字，看你哪几天值班"
            :prefix-icon="Search" style="width: 100%" size="large"
          >
            <el-option v-for="name in names" :key="name" :label="name" :value="name" />
          </el-select>
          <div v-if="keyword" class="my-days">
            <p v-if="!myDays.length" class="muted small">{{ keyword }} 在这个周期没有排班。</p>
            <template v-else>
              <p class="my-title">{{ keyword }} 共 {{ myDays.length }} 个班次：</p>
              <div class="my-list">
                <span v-for="(d, i) in myDays" :key="i" class="my-chip">
                  {{ fmtDateCN(d.date) }}{{ plan.shifts.length > 1 ? ` · ${d.shift}` : '' }}{{ d.time ? ` ${d.time}` : '' }}
                </span>
              </div>
            </template>
          </div>
        </div>

        <div class="sheet-card">
          <ScheduleGrid :plan="plan" :highlight-name="keyword" />
        </div>
        <p class="foot muted small">排班如有调整以管理员最新通知为准 · 工作室</p>
      </template>
    </div>
  </div>
</template>

<style scoped>
.share-page {
  min-height: 100vh; min-height: 100dvh;
  padding: calc(22px + env(safe-area-inset-top)) 14px calc(44px + env(safe-area-inset-bottom));
  background:
    radial-gradient(820px 420px at 88% -8%, rgba(147, 197, 253, 0.5), transparent 60%),
    linear-gradient(165deg, #eaf3ff 0%, #f6faff 52%, #e9f2ff 100%);
}
.share-inner { max-width: 980px; margin: 0 auto; }
.share-head { text-align: center; margin-bottom: 18px; }
.eyebrow { color: #2f7bff; font-weight: 700; letter-spacing: 0.14em; font-size: 12.5px; margin: 0 0 8px; }
.share-head h1 { margin: 0 0 8px; font-size: clamp(22px, 5vw, 30px); }
.share-head p { margin: 0; }
.today-card {
  display: inline-flex; flex-wrap: wrap; gap: 8px 16px; align-items: center; justify-content: center;
  margin-top: 16px; background: #fff; border: 1px solid #cfe2fd; border-radius: 999px; padding: 9px 20px;
  box-shadow: 0 10px 26px -14px rgba(47, 123, 255, 0.4);
}
.today-label { font-weight: 800; color: #2f7bff; }
.today-card { font-size: 16px; line-height: 1.7; }
.today-person a { color: #1663d9; font-weight: 700; text-decoration: none; margin-left: 5px; padding: 6px 2px; }
.search-card, .sheet-card {
  background: rgba(255, 255, 255, 0.95); border: 1px solid rgba(190, 215, 248, 0.6);
  border-radius: 18px; padding: 18px; margin-bottom: 16px;
  box-shadow: 0 10px 30px -14px rgba(47, 123, 255, 0.22);
}
.my-days { margin-top: 14px; }
.my-title { margin: 0 0 8px; font-size: 15.5px; font-weight: 700; }
.my-list { display: flex; flex-wrap: wrap; gap: 7px; }
.my-chip { background: #ffe7f0; color: #a4133c; border: 1px solid #f5b8cf; border-radius: 999px; padding: 6px 14px; font-size: 14.5px; }
.foot { text-align: center; font-size: 13.5px; line-height: 1.7; }
@media (max-width: 640px) {
  .sheet-card { padding: 12px 8px; }
  .share-page :deep(.cell) { min-height: 72px; padding: 5px 3px; }
  .share-page :deep(.cell-date) { font-size: 14px; }
  .share-page :deep(.chip) { font-size: 12.5px; padding: 2px 5px; word-break: break-all; }
  .share-page :deep(.shift-name) { font-size: 11.5px; }
}
</style>
