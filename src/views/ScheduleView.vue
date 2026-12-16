<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Calendar, DataAnalysis, Download, Printer, Refresh, UserFilled } from '@element-plus/icons-vue'
import { api, fmtDateCN } from '../api.js'
import ScheduleGrid from '../components/ScheduleGrid.vue'

const props = defineProps({ planId: { type: String, required: true } })
const emit = defineEmits(['unauthorized', 'plan-updated', 'navigate'])
const loading = ref(false)
const plan = ref(null)
const selected = ref(null)
const dayDialog = ref(false)
const editingDay = ref(null)

async function load() {
  loading.value = true
  try {
    plan.value = (await api.getPlan(props.planId)).plan
    emit('plan-updated', plan.value)
  } catch (e) { if (e.status === 401) emit('unauthorized'); else ElMessage.error(e.message) }
  finally { loading.value = false }
}
onMounted(load)

const statsRows = computed(() => {
  if (!plan.value) return []
  const counts = plan.value.stats.counts
  return [...plan.value.people]
    .map((p) => ({ ...p, total: counts[p.id]?.total || 0, weekend: counts[p.id]?.weekend || 0 }))
    .sort((a, b) => b.total - a.total || a.name.localeCompare(b.name, 'zh'))
})
const maxTotal = computed(() => Math.max(1, ...statsRows.value.map((r) => r.total)))
const todayDuty = computed(() => {
  if (!plan.value) return []
  const now = new Date()
  const today = `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}-${String(now.getDate()).padStart(2, '0')}`
  const day = plan.value.days.find((d) => d.date === today)
  if (!day || day.off) return []
  const byId = Object.fromEntries(plan.value.people.map((p) => [p.id, p]))
  return plan.value.shifts.flatMap((s) => (day.assignments?.[s.id] || []).map((pid) => ({
    shift: s.name, name: byId[pid]?.name || '', phone: byId[pid]?.phone || '',
  })))
})

async function generate() {
  if (plan.value.days.length) {
    try {
      await ElMessageBox.confirm('重新生成会覆盖当前排班（含手动调整），确定吗？', '重新生成排班', { type: 'warning' })
    } catch { return }
  }
  try {
    plan.value = (await api.generate(props.planId)).plan
    selected.value = null
    ElMessage.success('排班已生成')
  } catch (e) { ElMessage.error(e.message) }
}

async function saveDays(days, msg) {
  try {
    plan.value = (await api.saveDays(props.planId, days)).plan
    if (msg) ElMessage.success(msg)
  } catch (e) { ElMessage.error(e.message); load() }
}

/* 点两个人互换班次 */
async function onPersonClick({ date, shiftId, personId }) {
  if (!selected.value) {
    selected.value = { date, shiftId, personId }
    ElMessage.info('已选中，再点另一个人即可互换班次（点空白处取消）')
    return
  }
  const a = selected.value
  selected.value = null
  if (a.date === date && a.shiftId === shiftId && a.personId === personId) return
  const days = JSON.parse(JSON.stringify(plan.value.days))
  const dayA = days.find((d) => d.date === a.date)
  const dayB = days.find((d) => d.date === date)
  const listA = dayA.assignments[a.shiftId]
  const listB = dayB.assignments[shiftId]
  const iA = listA.indexOf(a.personId)
  const iB = listB.indexOf(personId)
  if (iA < 0 || iB < 0) return
  listA[iA] = personId
  listB[iB] = a.personId
  await saveDays(days, '已互换班次')
}

function onDayClick(cell) {
  if (selected.value) { selected.value = null; return }
  const day = plan.value.days.find((d) => d.date === cell.date)
  editingDay.value = {
    date: cell.date,
    off: Boolean(day?.off),
    double: Boolean(day?.double),
    assignments: Object.fromEntries(plan.value.shifts.map((s) => [s.id, [...(day?.assignments?.[s.id] || [])]])),
  }
  dayDialog.value = true
}
async function saveDay() {
  const days = JSON.parse(JSON.stringify(plan.value.days))
  const idx = days.findIndex((d) => d.date === editingDay.value.date)
  const entry = {
    date: editingDay.value.date,
    off: editingDay.value.off,
    double: editingDay.value.double,
    assignments: editingDay.value.off ? {} : editingDay.value.assignments,
  }
  if (idx >= 0) days[idx] = entry; else days.push(entry)
  dayDialog.value = false
  await saveDays(days, '已保存当天安排')
}

async function exportCsv() {
  try { await api.exportCsv(props.planId); ElMessage.success('已导出，Excel 可直接打开') }
  catch (e) { ElMessage.error(e.message) }
}
function printSheet() { window.print() }
</script>

<template>
  <div v-loading="loading">
    <template v-if="plan">
      <div class="stat-grid no-print">
        <div class="stat-card">
          <span class="stat-icon blue"><el-icon><Calendar /></el-icon></span>
          <div><div class="stat-value">{{ plan.stats.dayCount }} 天</div><div class="stat-label">{{ fmtDateCN(plan.startDate) }} 起</div></div>
        </div>
        <div class="stat-card">
          <span class="stat-icon pink"><el-icon><UserFilled /></el-icon></span>
          <div><div class="stat-value">{{ plan.stats.peopleCount }} 人</div><div class="stat-label">参与值班</div></div>
        </div>
        <div class="stat-card">
          <span class="stat-icon green"><el-icon><DataAnalysis /></el-icon></span>
          <div><div class="stat-value">{{ plan.stats.slots }} 班</div><div class="stat-label">总班次</div></div>
        </div>
        <div class="stat-card">
          <span class="stat-icon orange"><el-icon><Calendar /></el-icon></span>
          <div>
            <div class="stat-value today-names">{{ todayDuty.length ? todayDuty.map((t) => t.name).join('、') : '—' }}</div>
            <div class="stat-label">今天值班{{ todayDuty.length && plan.shifts.length > 1 ? '（' + todayDuty.map((t) => t.shift).join('/') + '）' : '' }}</div>
          </div>
        </div>
      </div>

      <div class="toolbar no-print">
        <el-button type="primary" :icon="Refresh" @click="generate">{{ plan.days.length ? '重新生成排班' : '生成排班' }}</el-button>
        <el-button :icon="Download" @click="exportCsv">导出 Excel 表格</el-button>
        <el-button :icon="Printer" @click="printSheet">打印排班表</el-button>
        <span class="muted small">点两个人互换班次；点某一天可单独改那天的安排。</span>
        <span class="spacer"></span>
        <el-button v-if="!plan.people.length" type="warning" @click="emit('navigate', 'people')">先去添加人员</el-button>
      </div>

      <div class="sheet-card">
        <div class="sheet-head">
          <h2>{{ plan.name }}</h2>
          <p class="muted small">
            {{ fmtDateCN(plan.startDate) }} 至 {{ fmtDateCN(plan.endDate) }}
            · {{ plan.shifts.map((s) => s.name + (s.time ? ` ${s.time}` : '')).join(' / ') }}
            <template v-if="plan.note">· {{ plan.note }}</template>
          </p>
        </div>
        <ScheduleGrid :plan="plan" editable :selected="selected" @person-click="onPersonClick" @day-click="onDayClick" />
      </div>

      <div class="sheet-card no-print">
        <h3 class="card-title">班次统计</h3>
        <div v-for="row in statsRows" :key="row.id" class="stat-row">
          <span class="stat-name">{{ row.name }}<el-tag v-if="row.off" size="small" type="info" style="margin-left: 6px">已停用</el-tag></span>
          <el-progress :percentage="Math.round((row.total / maxTotal) * 100)" :stroke-width="12" :show-text="false" class="stat-bar" />
          <span class="stat-num">共 {{ row.total }} 班 · 周末 {{ row.weekend }} 班</span>
        </div>
        <el-empty v-if="!statsRows.length" description="还没有人员" :image-size="60" />
      </div>

      <el-dialog v-model="dayDialog" :title="`调整 ${editingDay ? fmtDateCN(editingDay.date) : ''}`" width="min(520px, 94vw)">
        <template v-if="editingDay">
          <el-form label-width="84px">
            <el-form-item label="当天休息">
              <el-switch v-model="editingDay.off" />
              <span class="muted small" style="margin-left: 10px">节假日不排班</span>
            </el-form-item>
            <template v-if="!editingDay.off">
              <el-form-item v-for="shift in plan.shifts" :key="shift.id" :label="shift.name">
                <el-select v-model="editingDay.assignments[shift.id]" multiple filterable placeholder="选择值班人员" style="width: 100%">
                  <el-option v-for="p in plan.people" :key="p.id" :label="p.name + (p.off ? '（已停用）' : '')" :value="p.id" />
                </el-select>
              </el-form-item>
            </template>
          </el-form>
        </template>
        <template #footer>
          <el-button @click="dayDialog = false">取消</el-button>
          <el-button type="primary" @click="saveDay">保存</el-button>
        </template>
      </el-dialog>
    </template>
  </div>
</template>

<style scoped>
.today-names { font-size: 19px; }
.sheet-card {
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(190, 215, 248, 0.6);
  border-radius: 18px; padding: 20px; margin-bottom: 18px;
  box-shadow: 0 10px 30px -14px rgba(47, 123, 255, 0.22);
}
.sheet-head h2 { margin: 0 0 4px; font-size: 19px; }
.sheet-head p { margin: 0 0 16px; }
.card-title { margin: 0 0 14px; font-size: 16px; }
.stat-row { display: flex; align-items: center; gap: 14px; padding: 7px 0; border-bottom: 1px solid #f0f5fc; }
.stat-row:last-child { border-bottom: 0; }
.stat-name { width: 130px; flex: none; font-weight: 600; }
.stat-bar { flex: 1; }
.stat-num { width: 150px; flex: none; text-align: right; color: #5b7ba3; font-size: 13px; }
.spacer { flex: 1; }
@media print {
  .no-print { display: none !important; }
  .sheet-card { box-shadow: none; border: 0; padding: 0; }
}
</style>
<style>
@media print {
  .admin-header, .admin-aside, .page-crumb, .page-title, .menu-drawer { display: none !important; }
  .admin-shell { padding: 0 !important; background: #fff !important; }
  .admin-main { overflow: visible !important; background: #fff !important; padding: 0 !important; }
  .shell-frame { box-shadow: none !important; }
}
</style>
