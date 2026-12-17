<script setup>
import { onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Delete, Plus, Upload } from '@element-plus/icons-vue'
import { api } from '../api.js'

const props = defineProps({ planId: { type: String, required: true } })
const emit = defineEmits(['unauthorized', 'plan-updated', 'navigate'])
const loading = ref(false)
const plan = ref(null)
const importDialog = ref(false)
const importText = ref('')
const importing = ref(false)

const WD = [ // [JS星期, 标签] 周一..周日
  [1, '一'], [2, '二'], [3, '三'], [4, '四'], [5, '五'], [6, '六'], [0, '日'],
]

async function load() {
  loading.value = true
  try { plan.value = (await api.getPlan(props.planId)).plan; emit('plan-updated', plan.value) }
  catch (e) { if (e.status === 401) emit('unauthorized'); else ElMessage.error(e.message) }
  finally { loading.value = false }
}
onMounted(load)

function applyPlan(p) { plan.value = p; emit('plan-updated', p) }

async function addPerson() {
  try { applyPlan((await api.addPerson(props.planId, { name: '新人员' })).plan) }
  catch (e) { ElMessage.error(e.message) }
}
async function savePerson(person) {
  try { applyPlan((await api.updatePerson(props.planId, person.id, person)).plan) }
  catch (e) { ElMessage.error(e.message); load() }
}
async function removePerson(person) {
  try {
    await ElMessageBox.confirm(`删除「${person.name}」后，排班表里他的班次也会一并去掉，确定吗？`, '删除人员', { type: 'warning' })
  } catch { return }
  try { applyPlan((await api.deletePerson(props.planId, person.id)).plan); ElMessage.success('已删除') }
  catch (e) { ElMessage.error(e.message) }
}
function toggleDay(person, wd) {
  person.days[wd] = person.days[wd] ? 0 : 1
  savePerson(person)
}
async function doImport() {
  importing.value = true
  try {
    const data = await api.importPeople(props.planId, importText.value)
    applyPlan(data.plan)
    importDialog.value = false
    importText.value = ''
    ElMessage.success(`导入 ${data.added} 人${data.skipped ? `，跳过重复/无效 ${data.skipped} 行` : ''}`)
  } catch (e) { ElMessage.error(e.message) }
  finally { importing.value = false }
}
</script>

<template>
  <div v-loading="loading">
    <template v-if="plan">
      <div class="toolbar">
        <span class="muted small">勾掉不能值班的星期，自动排班会避开；停用的人不参与排班。</span>
        <span class="spacer"></span>
        <el-button :icon="Upload" @click="importDialog = true">批量导入</el-button>
        <el-button type="primary" :icon="Plus" @click="addPerson">加一个人</el-button>
      </div>

      <div class="sheet-card">
        <el-table :data="plan.people">
          <template #empty>
            <el-empty description="还没有人员，点右上角「加一个人」或批量导入" :image-size="72" />
          </template>
          <el-table-column label="姓名" min-width="140">
            <template #default="{ row }">
              <el-input v-model="row.name" placeholder="姓名" @change="savePerson(row)" />
            </template>
          </el-table-column>
          <el-table-column label="电话" min-width="170">
            <template #default="{ row }">
              <el-input v-model="row.phone" placeholder="选填，分享页可见" @change="savePerson(row)" />
            </template>
          </el-table-column>
          <el-table-column label="可值班星期" min-width="280">
            <template #default="{ row }">
              <div class="day-toggles">
                <button
                  v-for="[wd, label] in WD" :key="wd" type="button"
                  class="day-toggle" :class="{ on: row.days[wd], weekend: wd === 0 || wd === 6 }"
                  @click="toggleDay(row, wd)"
                >{{ label }}</button>
              </div>
            </template>
          </el-table-column>
          <el-table-column label="参与排班" width="110">
            <template #default="{ row }">
              <el-switch :model-value="!row.off" @change="(v) => { row.off = !v; savePerson(row) }" />
            </template>
          </el-table-column>
          <el-table-column label="已排班次" width="100">
            <template #default="{ row }">{{ plan.stats.counts[row.id]?.total || 0 }} 班</template>
          </el-table-column>
          <el-table-column label="操作" width="94" fixed="right">
            <template #default="{ row }">
              <el-button type="danger" link :icon="Delete" @click="removePerson(row)">删除</el-button>
            </template>
          </el-table-column>
        </el-table>
        <div class="foot-actions">
          <span class="muted small">改完人员记得回排班表重新生成，分享链接会同步最新排班。</span>
          <el-button type="primary" @click="emit('navigate', 'schedule')">去排班表</el-button>
        </div>
      </div>

      <el-dialog v-model="importDialog" title="批量导入人员" width="min(520px, 94vw)">
        <p class="muted small">一行一人，可带电话（逗号或空格分隔），重复的会自动跳过：</p>
        <el-input v-model="importText" type="textarea" :rows="8" placeholder="张三,13800000000&#10;李四,13900000000&#10;王五" />
        <template #footer>
          <el-button @click="importDialog = false">取消</el-button>
          <el-button type="primary" :loading="importing" @click="doImport">导入</el-button>
        </template>
      </el-dialog>
    </template>
  </div>
</template>

<style scoped>
.sheet-card {
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(190, 215, 248, 0.6);
  border-radius: 18px; padding: 18px; box-shadow: 0 10px 30px -14px rgba(47, 123, 255, 0.22);
}
.spacer { flex: 1; }
.day-toggles { display: flex; gap: 5px; }
.day-toggle {
  width: 32px; height: 32px; border-radius: 10px; border: 1px solid #dbe7f7; background: #f4f8fd;
  color: #a9b8ca; cursor: pointer; font-family: inherit; font-size: 13px;
}
.day-toggle.on { background: #2f7bff; border-color: #2f7bff; color: #fff; font-weight: 700; }
.day-toggle.weekend.on { background: #e8890c; border-color: #e8890c; }
.foot-actions { display: flex; justify-content: space-between; align-items: center; gap: 12px; margin-top: 16px; flex-wrap: wrap; }
</style>
