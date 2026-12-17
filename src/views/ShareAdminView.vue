<script setup>
import { computed, onMounted, ref } from 'vue'
import { ElMessage, ElMessageBox } from 'element-plus'
import { Link, Refresh } from '@element-plus/icons-vue'
import { api, shareUrl } from '../api.js'
import QrCard from '../components/QrCard.vue'

const props = defineProps({ planId: { type: String, required: true } })
const emit = defineEmits(['unauthorized', 'plan-updated'])
const loading = ref(false)
const plan = ref(null)
const url = computed(() => (plan.value ? shareUrl(plan.value.token) : ''))

async function load() {
  loading.value = true
  try { plan.value = (await api.getPlan(props.planId)).plan; emit('plan-updated', plan.value) }
  catch (e) { if (e.status === 401) emit('unauthorized'); else ElMessage.error(e.message) }
  finally { loading.value = false }
}
onMounted(load)

async function regenerate() {
  try {
    await ElMessageBox.confirm('换新链接后，旧链接和旧二维码立即失效，确定吗？', '更换分享链接', { type: 'warning' })
  } catch { return }
  try {
    const { plan: updated } = await api.regenerateToken(props.planId)
    plan.value = { ...plan.value, token: updated.token }
    ElMessage.success('已换新链接，请重新发给值班人员')
  } catch (e) { ElMessage.error(e.message) }
}
</script>

<template>
  <div v-loading="loading">
    <div v-if="plan" class="share-grid">
      <div class="sheet-card">
        <h3 class="card-title">分享给值班人员</h3>
        <p class="muted small desc">
          把链接或二维码发到工作群，值班人员打开就能看排班（只读，不用登录），
          还能搜自己名字看哪几天值班。排班更新后链接内容自动同步，不用重发。
        </p>
        <el-input :model-value="url" readonly>
          <template #append>
            <el-button :icon="Link" @click="navigator.clipboard?.writeText(url).then(() => ElMessage.success('链接已复制'))">复制链接</el-button>
          </template>
        </el-input>
        <div class="actions">
          <el-button tag="a" :href="url" target="_blank" rel="noopener">打开分享页预览</el-button>
          <el-button :icon="Refresh" @click="regenerate">换新链接（旧的作废）</el-button>
        </div>
      </div>
      <div class="sheet-card">
        <QrCard :url="url" :title="plan.name" subtitle="扫码查看值班排班" />
      </div>
    </div>
  </div>
</template>

<style scoped>
.share-grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(min(320px, 100%), 1fr)); gap: 18px; align-items: stretch; }
.sheet-card {
  height: 100%; display: flex; flex-direction: column; min-width: 0;
  background: rgba(255, 255, 255, 0.94); border: 1px solid rgba(190, 215, 248, 0.6);
  border-radius: 18px; padding: 22px; box-shadow: 0 10px 30px -14px rgba(47, 123, 255, 0.22);
}
.sheet-card :deep(.qr-card) { margin: auto 0; width: 100%; }
.card-title { margin: 0 0 10px; font-size: 16px; }
.desc { line-height: 1.8; margin: 0 0 16px; }
.actions { display: flex; gap: 10px; margin-top: auto; padding-top: 18px; flex-wrap: wrap; }
</style>
