<script setup>
import { Calendar, DataBoard, Setting, Share, UserFilled } from '@element-plus/icons-vue'

defineProps({
  active: { type: String, required: true },
  collapsed: { type: Boolean, default: false },
  planId: { type: String, default: '' },
  planName: { type: String, default: '' },
})
const emit = defineEmits(['select'])
</script>

<template>
  <div>
    <el-menu
      class="side-menu"
      :default-active="active"
      :collapse="collapsed"
      :collapse-transition="false"
      @select="(index) => emit('select', index)"
    >
      <el-menu-item index="plans">
        <el-icon><Calendar /></el-icon>
        <template #title>排班计划</template>
      </el-menu-item>
      <template v-if="planId">
        <div v-if="!collapsed" class="menu-group-label">{{ planName || '当前计划' }}</div>
        <el-menu-item index="schedule">
          <el-icon><DataBoard /></el-icon>
          <template #title>排班表</template>
        </el-menu-item>
        <el-menu-item index="people">
          <el-icon><UserFilled /></el-icon>
          <template #title>人员名单</template>
        </el-menu-item>
        <el-menu-item index="settings">
          <el-icon><Setting /></el-icon>
          <template #title>排班设置</template>
        </el-menu-item>
        <el-menu-item index="share">
          <el-icon><Share /></el-icon>
          <template #title>分享查看</template>
        </el-menu-item>
      </template>
    </el-menu>
    <p v-if="!collapsed" class="menu-hint">
      {{ planId ? '左侧为当前计划的子页；切换计划请回「排班计划」。' : '点开一个计划后，这里会出现排班表、人员与分享。' }}
    </p>
  </div>
</template>

<style scoped>
.side-menu { border-right: 0; background: transparent; }
.side-menu:not(.el-menu--collapse) { width: 100%; }
.menu-group-label {
  margin: 16px 12px 6px; font-size: 12px; font-weight: 700; letter-spacing: 0.04em;
  color: #8fb3e8; white-space: nowrap; overflow: hidden; text-overflow: ellipsis;
}
.menu-hint { margin: 18px 12px 0; font-size: 12px; line-height: 1.7; color: #a9b8ca; }
</style>
