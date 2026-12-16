<script setup>
import { computed } from 'vue'

/* 月历式排班网格。admin 模式可点人换班、点日期编辑；share 模式只读可高亮姓名。 */
const props = defineProps({
  plan: { type: Object, required: true }, // {startDate,endDate,shifts,days,people?}
  editable: { type: Boolean, default: false },
  selected: { type: Object, default: null }, // {date, shiftId, personId}
  highlightName: { type: String, default: '' },
})
const emit = defineEmits(['person-click', 'day-click'])

const byId = computed(() => Object.fromEntries((props.plan.people || []).map((p) => [p.id, p])))
const dayMap = computed(() => Object.fromEntries((props.plan.days || []).map((d) => [d.date, d])))

function fmt(dt) {
  const p = (n) => String(n).padStart(2, '0')
  return `${dt.getFullYear()}-${p(dt.getMonth() + 1)}-${p(dt.getDate())}`
}
const todayStr = fmt(new Date())

/* 按月分组，每月补齐周一开头空格 */
const months = computed(() => {
  if (!props.plan.startDate || !props.plan.endDate) return []
  const [sy, sm, sd] = props.plan.startDate.split('-').map(Number)
  const [ey, em, ed] = props.plan.endDate.split('-').map(Number)
  const out = []
  let cur = new Date(sy, sm - 1, 1)
  const last = new Date(ey, em - 1, 1)
  while (cur <= last) {
    const y = cur.getFullYear(); const m = cur.getMonth()
    const first = new Date(y, m, 1)
    const lead = (first.getDay() + 6) % 7 // 周一=0
    const cells = []
    for (let i = 0; i < lead; i++) cells.push(null)
    const dim = new Date(y, m + 1, 0).getDate()
    for (let d = 1; d <= dim; d++) {
      const date = fmt(new Date(y, m, d))
      const inRange = date >= props.plan.startDate && date <= props.plan.endDate
      cells.push({ date, d, wd: new Date(y, m, d).getDay(), inRange, day: dayMap.value[date] || null })
    }
    out.push({ title: `${y} 年 ${m + 1} 月`, cells })
    cur = new Date(y, m + 1, 1)
  }
  return out
})

function personOf(entry) {
  // admin: entry 是 personId；share: entry 是 {name,phone}
  if (typeof entry === 'string') return byId.value[entry] || { id: entry, name: '（已删除）', phone: '' }
  return entry
}
function isSelected(date, shiftId, entry) {
  const s = props.selected
  return s && s.date === date && s.shiftId === shiftId && s.personId === entry
}
</script>

<template>
  <div class="schedule-grid">
    <section v-for="month in months" :key="month.title" class="month-block">
      <h3 class="month-title">{{ month.title }}</h3>
      <div class="week-head">
        <span v-for="w in ['一', '二', '三', '四', '五', '六', '日']" :key="w" :class="{ weekend: w === '六' || w === '日' }">周{{ w }}</span>
      </div>
      <div class="cells">
        <template v-for="(cell, i) in month.cells" :key="i">
          <div v-if="!cell" class="cell blank"></div>
          <div
            v-else
            class="cell"
            :class="{
              'out-range': !cell.inRange,
              weekend: cell.wd === 0 || cell.wd === 6,
              today: cell.date === todayStr,
              off: cell.day?.off,
              clickable: editable && cell.inRange,
            }"
            @click="editable && cell.inRange && emit('day-click', cell)"
          >
            <div class="cell-head">
              <span class="cell-date">{{ cell.d }}</span>
              <span v-if="cell.date === todayStr" class="today-tag">今天</span>
              <span v-if="cell.day?.double" class="double-tag">加倍</span>
            </div>
            <template v-if="cell.inRange">
              <div v-if="cell.day?.off" class="off-label">节假日 · 不排班</div>
              <template v-else-if="cell.day">
                <div v-for="shift in plan.shifts" :key="shift.id" class="shift-row">
                  <span v-if="plan.shifts.length > 1" class="shift-name">{{ shift.name }}</span>
                  <span class="chips">
                    <button
                      v-for="(entry, j) in cell.day.assignments?.[shift.id] || []"
                      :key="j"
                      type="button"
                      class="chip"
                      :class="{
                        selected: isSelected(cell.date, shift.id, entry),
                        highlight: highlightName && personOf(entry).name === highlightName,
                        readonly: !editable,
                      }"
                      :title="personOf(entry).phone || ''"
                      @click.stop="editable && emit('person-click', { date: cell.date, shiftId: shift.id, personId: entry })"
                    >{{ personOf(entry).name }}</button>
                    <span v-if="!(cell.day.assignments?.[shift.id] || []).length" class="empty-label">未安排</span>
                  </span>
                </div>
              </template>
              <div v-else class="empty-label">未生成</div>
            </template>
          </div>
        </template>
      </div>
    </section>
    <p v-if="!months.length" class="muted">暂无排班。</p>
  </div>
</template>

<style scoped>
.month-block { margin-bottom: 22px; }
.month-title { margin: 0 0 10px; font-size: 16px; color: #1d2b3a; }
.week-head, .cells { display: grid; grid-template-columns: repeat(7, 1fr); gap: 6px; }
.week-head span { text-align: center; font-size: 12.5px; font-weight: 700; color: #7d90a6; padding: 4px 0; }
.week-head span.weekend { color: #e8890c; }
.cell {
  min-height: 86px; border: 1px solid #e3edfb; border-radius: 12px; padding: 7px 8px;
  background: #fff; display: flex; flex-direction: column; gap: 4px;
}
.cell.blank { background: transparent; border-color: transparent; }
.cell.out-range { opacity: 0.38; }
.cell.weekend { background: #fffaf2; }
.cell.today { border-color: #2f7bff; box-shadow: 0 0 0 2px rgba(47, 123, 255, 0.18); }
.cell.off { background: #f4f7fb; }
.cell.clickable { cursor: pointer; }
.cell.clickable:hover { border-color: #9cc4ff; }
.cell-head { display: flex; align-items: center; gap: 6px; }
.cell-date { font-weight: 800; font-size: 14px; color: #1d2b3a; }
.today-tag { font-size: 11px; color: #fff; background: #2f7bff; border-radius: 999px; padding: 1px 7px; }
.double-tag { font-size: 11px; color: #b25e09; background: #fff0dd; border-radius: 999px; padding: 1px 7px; }
.off-label { font-size: 12px; color: #93a5ba; }
.empty-label { font-size: 12px; color: #b3c2d4; }
.shift-row { display: flex; flex-wrap: wrap; gap: 4px; align-items: center; }
.shift-name { font-size: 11.5px; font-weight: 700; color: #5b7ba3; background: #eaf2ff; border-radius: 6px; padding: 1px 6px; }
.chips { display: flex; flex-wrap: wrap; gap: 4px; }
.chip {
  border: 1px solid #cfe2fd; background: #f2f8ff; color: #1d4e89; border-radius: 999px;
  padding: 2px 10px; font-size: 13px; cursor: pointer; font-family: inherit; line-height: 1.5;
}
.chip:hover { border-color: #2f7bff; }
.chip.selected { background: #2f7bff; color: #fff; border-color: #2f7bff; }
.chip.highlight { background: #ffe7f0; border-color: #e7548c; color: #a4133c; font-weight: 700; }
.chip.readonly { cursor: default; }
@media (max-width: 720px) {
  .cell { min-height: 64px; padding: 5px; border-radius: 9px; }
  .chip { padding: 1px 7px; font-size: 12px; }
  .week-head, .cells { gap: 4px; }
}
@media print {
  .cell { min-height: 70px; break-inside: avoid; }
  .month-block { break-inside: avoid; }
}
</style>
