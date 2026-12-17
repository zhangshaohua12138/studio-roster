<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Calendar, CopyDocument, Delete, Plus, UserFilled } from '@element-plus/icons-vue'
import { api, fmtDateCN } from '../api.js'

const emit = defineEmits(['open-plan', 'unauthorized'])
const loading = ref(false)
const plans = ref([])
const dialog = ref(false)
const saving = ref(false)

function monthRange(offset = 0) {
  const now = new Date()
  const first = new Date(now.getFullYear(), now.getMonth() + offset, 1)
  const last = new Date(now.getFullYear(), now.getMonth() + offset + 1, 0)
  const fmt = (d) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`
  return [fmt(first), fmt(last)]
}
const form = ref(null)
function resetForm() {
  const [s, e] = monthRange(1)
  form.value = {
    name: `${new Date().getFullYear()}年${new Date().getMonth() + 2 > 12 ? 1 : new Date().getMonth() + 2}月值班表`,
    range: [s, e], perDay: 1, weekendExtra: 0, shiftPreset: 'allday', peopleText: '',
  }
}
resetForm()

async function load() {
  loading.value = true
  try { plans.value = (await api.listPlans()).plans }
  catch (e) { if (e.status === 401) emit('unauthorized'); else ElMessage.error(e.message) }
  finally { loading.value = false }
}
onMounted(load)

const SHIFT_PRESETS = {
  allday: [{ name: '全天', time: '' }],
  daynight: [{ name: '白班', time: '08:30-17:30' }, { name: '夜班', time: '17:30-次日08:30' }],
  three: [{ name: '早班', time: '' }, { name: '中班', time: '' }, { name: '晚班', time: '' }],
}

async function create() {
  if (!form.value.name.trim()) return ElMessage.warning('请填写计划名称')
  if (!form.value.range?.[0]) return ElMessage.warning('请选择排班周期')
  saving.value = true
  try {
    const people = form.value.peopleText.split(/\r?\n/).map((l) => l.trim()).filter(Boolean).map((line) => {
      const parts = line.split(/[\t,，;；]|\s{2,}/).map((s) => s.trim()).filter(Boolean)
      const phone = parts.find((p) => /^\+?\d{6,15}$/.test(p.replace(/[\s-]/g, ''))) || ''
      return { name: parts.find((p) => p !== phone) || '', phone }
    }).filter((p) => p.name)
    const { plan } = await api.createPlan({
      name: form.value.name.trim(),
      startDate: form.value.range[0], endDate: form.value.range[1],
      perDay: form.value.perDay, weekendExtra: form.value.weekendExtra,
      shifts: SHIFT_PRESETS[form.value.shiftPreset], people,
    })
    dialog.value = false
    ElMessage.success(people.length ? '计划已创建并自动排好班' : '计划已创建，接下来添加人员')
    emit('open-plan', plan, people.length ? 'schedule' : 'people')
  } catch (e) { ElMessage.error(e.message) }
  finally { saving.value = false }
}

async function duplicate(plan) {
  try {
    const { plan: copy } = await api.duplicatePlan(plan.id)
    ElMessage.success('已复制一份（含人员与排班）')
    plans.value.unshift(copy)
  } catch (e) { ElMessage.error(e.message) }
}
async function remove(plan) {
  try {
    await ElMessageBox.confirm(`确定删除「${plan.name}」吗？分享链接也会失效。`, '删除排班计划', { type: 'warning' })
  } catch { return }
  try { await api.deletePlan(plan.id); plans.value = plans.value.filter((p) => p.id !== plan.id); ElMessage.success('已删除') }
  catch (e) { ElMessage.error(e.message) }
}
</script>

<template>
  <div>
    <div class="toolbar">
      <span class="muted small">每个计划是一张排班表：设好周期和人员，自动公平轮排，再发分享链接给值班人员看。</span>
      <span class="spacer"></span>
      <el-button type="primary" :icon="Plus" @click="resetForm(); dialog = true">新建排班计划</el-button>
    </div>

    <div v-if="!loading && !plans.length" class="empty-card">
      <el-empty description="还没有排班计划，建一个开始自动轮排" :image-size="88">
        <el-button type="primary" :icon="Plus" @click="resetForm(); dialog = true">新建排班计划</el-button>
      </el-empty>
    </div>
    <div v-else v-loading="loading" class="plan-grid">
      <article v-for="plan in plans" :key="plan.id" class="plan-card" @click="emit('open-plan', plan, 'schedule')">
        <div class="plan-head">
          <span class="stat-icon blue"><el-icon><Calendar /></el-icon></span>
          <div class="plan-title-wrap">
            <h3>{{ plan.name }}</h3>
            <p class="muted small">{{ fmtDateCN(plan.startDate) }} 至 {{ fmtDateCN(plan.endDate) }}</p>
          </div>
        </div>
        <div class="plan-meta">
          <span><el-icon><UserFilled /></el-icon> {{ plan.stats.peopleCount }} 人</span>
          <span>{{ plan.shifts.map((s) => s.name).join(' / ') }}</span>
          <span>每班 {{ plan.perDay }} 人</span>
          <span v-if="plan.weekendExtra">周末 +{{ plan.weekendExtra }}</span>
          <span>共 {{ plan.stats.slots }} 个班次</span>
        </div>
        <div class="plan-actions" @click.stop>
          <el-button type="primary" link @click="emit('open-plan', plan, 'schedule')">排班表</el-button>
          <el-button type="primary" link @click="emit('open-plan', plan, 'people')">人员</el-button>
          <el-button type="primary" link @click="emit('open-plan', plan, 'share')">分享</el-button>
          <span class="spacer"></span>
          <el-button link :icon="CopyDocument" @click="duplicate(plan)">复制</el-button>
          <el-button type="danger" link :icon="Delete" @click="remove(plan)">删除</el-button>
        </div>
      </article>
    </div>

    <el-dialog v-model="dialog" title="新建排班计划" width="min(560px, 94vw)">
      <el-form label-width="92px">
        <el-form-item label="计划名称"><el-input v-model="form.name" placeholder="如：2027年1月值班表" /></el-form-item>
        <el-form-item label="排班周期">
          <el-date-picker v-model="form.range" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" style="width: 100%" />
        </el-form-item>
        <el-form-item label="班次">
          <el-radio-group v-model="form.shiftPreset">
            <el-radio value="allday">全天一班</el-radio>
            <el-radio value="daynight">白班 + 夜班</el-radio>
            <el-radio value="three">早 / 中 / 晚</el-radio>
          </el-radio-group>
        </el-form-item>
        <el-form-item label="每班人数">
          <el-input-number v-model="form.perDay" :min="1" :max="20" />
          <span class="muted small" style="margin-left: 14px">周末加人</span>
          <el-input-number v-model="form.weekendExtra" :min="0" :max="10" style="margin-left: 8px" />
        </el-form-item>
        <el-form-item label="值班人员">
          <el-input v-model="form.peopleText" type="textarea" :rows="5" placeholder="一行一人，可带电话：张三,13800000000&#10;留空也可以，创建后再添加" />
        </el-form-item>
      </el-form>
      <template #footer>
        <el-button @click="dialog = false">取消</el-button>
        <el-button type="primary" :loading="saving" @click="create">创建并排班</el-button>
      </template>
    </el-dialog>
  </div>
</template>

<style scoped>
.plan-grid { display: grid; grid-template-columns: repeat(auto-fill, minmax(min(330px, 100%), 1fr)); gap: 16px; align-items: stretch; }
.empty-card {
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(190, 215, 248, 0.6);
  border-radius: 18px; box-shadow: 0 10px 30px -14px rgba(47, 123, 255, 0.22);
  min-height: 320px; display: grid; place-items: center;
}
.toolbar .muted { flex: 1 1 300px; line-height: 1.6; }
.plan-card {
  height: 100%; display: flex; flex-direction: column; min-width: 0;
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(190, 215, 248, 0.6);
  border-radius: 18px; padding: 18px; cursor: pointer;
  box-shadow: 0 10px 30px -14px rgba(47, 123, 255, 0.25);
  transition: transform 0.15s ease, box-shadow 0.15s ease;
}
.plan-card:hover { transform: translateY(-2px); box-shadow: 0 16px 36px -14px rgba(47, 123, 255, 0.35); }
.plan-head { display: flex; gap: 12px; align-items: center; }
.plan-title-wrap { min-width: 0; }
.plan-title-wrap h3 { margin: 0 0 3px; font-size: 16.5px; white-space: nowrap; overflow: hidden; text-overflow: ellipsis; }
.plan-title-wrap p { margin: 0; }
.plan-meta { display: flex; flex-wrap: wrap; gap: 8px 14px; margin: 14px 0 12px; font-size: 13px; color: #5b7ba3; }
.plan-actions { display: flex; align-items: center; gap: 2px; flex-wrap: nowrap; white-space: nowrap; margin-top: auto; border-top: 1px solid #edf3fc; padding-top: 10px; }
.plan-actions .el-button { white-space: nowrap; flex: none; }
.spacer { flex: 1; }
</style>
