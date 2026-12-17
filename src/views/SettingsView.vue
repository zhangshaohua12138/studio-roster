<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage } from 'element-plus'
import { Delete, Plus } from '@element-plus/icons-vue'
import { api } from '../api.js'

const props = defineProps({ planId: { type: String, required: true } })
const emit = defineEmits(['unauthorized', 'plan-updated', 'navigate'])
const loading = ref(false)
const saving = ref(false)
const form = ref(null)

async function load() {
  loading.value = true
  try {
    const plan = (await api.getPlan(props.planId)).plan
    emit('plan-updated', plan)
    form.value = {
      name: plan.name, range: [plan.startDate, plan.endDate],
      perDay: plan.perDay, weekendExtra: plan.weekendExtra,
      holidaysText: plan.holidaysText, note: plan.note,
      shifts: plan.shifts.map((s) => ({ ...s })),
    }
  } catch (e) { if (e.status === 401) emit('unauthorized'); else ElMessage.error(e.message) }
  finally { loading.value = false }
}
onMounted(load)

function addShift() { form.value.shifts.push({ name: '新班次', time: '' }) }
function removeShift(i) {
  if (form.value.shifts.length <= 1) return ElMessage.warning('至少保留一个班次')
  form.value.shifts.splice(i, 1)
}

async function save(regenerate) {
  if (!form.value.name.trim()) return ElMessage.warning('请填写计划名称')
  if (!form.value.range?.[0]) return ElMessage.warning('请选择排班周期')
  saving.value = true
  try {
    const { plan } = await api.updatePlan(props.planId, {
      name: form.value.name.trim(), startDate: form.value.range[0], endDate: form.value.range[1],
      perDay: form.value.perDay, weekendExtra: form.value.weekendExtra,
      holidaysText: form.value.holidaysText, note: form.value.note, shifts: form.value.shifts,
    })
    emit('plan-updated', plan)
    if (regenerate) {
      const data = await api.generate(props.planId)
      emit('plan-updated', data.plan)
      ElMessage.success('已保存并重新生成排班')
      emit('navigate', 'schedule')
    } else {
      ElMessage.success('已保存（排班表未重新生成）')
    }
  } catch (e) { ElMessage.error(e.message) }
  finally { saving.value = false }
}
</script>

<template>
  <div v-loading="loading">
    <div v-if="form" class="sheet-card">
      <el-form label-width="96px" class="settings-form">
        <el-form-item label="计划名称"><el-input v-model="form.name" /></el-form-item>
        <el-form-item label="排班周期">
          <el-date-picker v-model="form.range" type="daterange" value-format="YYYY-MM-DD" start-placeholder="开始日期" end-placeholder="结束日期" style="width: 100%" />
        </el-form-item>
        <el-form-item label="班次设置">
          <div class="shift-list">
            <div v-for="(shift, i) in form.shifts" :key="i" class="shift-row">
              <el-input v-model="shift.name" placeholder="班次名，如白班" style="width: 150px" />
              <el-input v-model="shift.time" placeholder="时间，如 08:30-17:30（选填）" style="flex: 1" />
              <el-button type="danger" link :icon="Delete" @click="removeShift(i)" />
            </div>
            <el-button link type="primary" :icon="Plus" @click="addShift">加一个班次</el-button>
          </div>
        </el-form-item>
        <el-form-item label="每班人数">
          <el-input-number v-model="form.perDay" :min="1" :max="20" />
          <span class="muted small" style="margin-left: 16px">周末加人</span>
          <el-input-number v-model="form.weekendExtra" :min="0" :max="10" style="margin-left: 8px" />
        </el-form-item>
        <el-form-item label="节假日" class="span-2">
          <el-input
            v-model="form.holidaysText" type="textarea" :rows="4"
            placeholder="一行一条，可留空：&#10;2027-01-01,休&#10;2027-01-02,休&#10;2027-01-15,加倍"
          />
          <p class="muted small form-hint">「休」当天不排班；「加倍」当天每班人数翻倍（迎检、大客流等）。</p>
        </el-form-item>
        <el-form-item label="备注" class="span-2">
          <el-input v-model="form.note" placeholder="显示在排班表和分享页，如：值班电话 010-xxxx" />
        </el-form-item>
        <el-form-item class="span-2">
          <el-button :loading="saving" @click="save(false)">只保存设置</el-button>
          <el-button type="primary" :loading="saving" @click="save(true)">保存并重新排班</el-button>
        </el-form-item>
      </el-form>
    </div>
  </div>
</template>

<style scoped>
.sheet-card {
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(190, 215, 248, 0.6);
  border-radius: 18px; padding: 22px; box-shadow: 0 10px 30px -14px rgba(47, 123, 255, 0.22);
}
.shift-list { display: flex; flex-direction: column; gap: 8px; width: 100%; }
.shift-row { display: flex; gap: 8px; align-items: center; }
.form-hint { margin: 6px 0 0; }
.settings-form { max-width: 640px; }
@media (min-width: 1024px) {
  .settings-form {
    max-width: none; display: grid;
    grid-template-columns: minmax(0, 1fr) minmax(0, 1fr);
    column-gap: 36px;
  }
  .settings-form .span-2 { grid-column: 1 / -1; }
}
</style>
