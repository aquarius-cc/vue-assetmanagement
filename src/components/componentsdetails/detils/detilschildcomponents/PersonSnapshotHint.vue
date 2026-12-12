<!--
  PersonSnapshotHint.vue
  人员快照只读提示（BF-223/3-2，DR-2 原子组件）
  嵌套员工已硬删（SET_NULL）时，在对应工号输入框下方只读展示快照姓名，
  提示用户「原办理人已删除，可选择新员工或保留现状」。
  仅展示、不可编辑——严禁把快照姓名写入可编辑输入框（useEmployeeLinkage
  的 handleNameChange/handleCodeChange 在查不到员工时会写入占位串污染 FK）。
-->
<template>
  <div v-if="snapshotName" class="person-snapshot-hint">
    原{{ roleLabel }}：{{ snapshotName }}（已删除，可选择新员工或保留现状）
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'PersonSnapshotHint' })

defineProps<{
  /** 快照姓名（嵌套员工已删除时的兜底展示值）；空串/undefined 时组件不渲染 */
  snapshotName?: string
  /** 角色标签（录入人/申请人/保管人），用于提示文案 */
  roleLabel: string
}>()
</script>

<style scoped>
.person-snapshot-hint {
  margin-top: 4px;
  font-size: 12px;
  line-height: 1.4;
  color: var(--el-text-color-secondary, #909399);
}
</style>
