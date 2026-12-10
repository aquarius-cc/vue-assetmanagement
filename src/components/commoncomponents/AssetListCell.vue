<!--
  @file 资产列表单元格渲染（四 kind 单源，G-④ 重复实现收口，第6批 A-68）
  @module components/commoncomponents/AssetListCell
  @description
    抽取 AssetContentDetails 平铺路径（SmartListContainer + CommonList）与分组路径
    （GroupedAssetTable）各写一份的四类自定义列插槽为单源组件：
    - status：资产当前状态（缺值渲染 — 占位，保留 v-if 语义防 StatusTag Invalid status 告警）
    - type：资产分类名称（【A-9】数据源为 AssetListSerializer 反规范输出的 asset_type_name）
    - contract：合同号（getContractCode 归一：对象取 contract_code 字段 / 字符串原样 / 缺省 '-'）
    - quantity：实物数量（【D-2】渲染常数 1，与行数据无关——绑字段则录入 3 台会每行显 3）
    两路径各 4 插槽 → 各 4 行 <AssetListCell kind="..." :row="row" />（原 16 行重复 → 8 行）。
-->
<template>
  <!-- status：缺值渲染 — 占位（v-if 语义保留：StatusTag 不实例化，零 Invalid status 告警） -->
  <template v-if="kind === 'status'">
    <StatusTag v-if="row.asset_current_status" :status="row.asset_current_status" />
    <span v-else class="status-empty">—</span>
  </template>

  <!-- type：资产分类名称（AssetTypeTag 内部已处理缺值 '-'） -->
  <AssetTypeTag v-else-if="kind === 'type'" :type-name="row.asset_type_name" />

  <!-- contract：合同号归一（getContractCode 单源迁入） -->
  <span v-else-if="kind === 'contract'">{{ getContractCode(row.contract_code || '') }}</span>

  <!-- quantity：渲染常数 1（【D-2】，与行数据无关） -->
  <span v-else-if="kind === 'quantity'">1</span>
</template>

<script setup lang="ts">
import StatusTag from '@/components/commoncomponents/StatusTag.vue'
import AssetTypeTag from '@/components/commoncomponents/AssetTypeTag.vue'
import type { AssetDetail } from '@/types/asset'

interface Props {
  /** 单元格类型：四类自定义列插槽的单源判别 */
  kind: 'status' | 'type' | 'contract' | 'quantity'
  /** 行数据（AssetDetail 形态；各 kind 只消费自身字段） */
  row: AssetDetail
}

defineProps<Props>()

/**
 * 合同号归一（原 AssetContentDetails.vue:279 原样迁入，第6批 A-68）。
 * 对象取 contract_code 字段（DRF 嵌套序列化形态）；字符串原样（空串归一 '-'）；
 * 其余（null/undefined/数字）一律 '-'。
 */
const getContractCode = (contract: unknown): string => {
  if (typeof contract === 'object' && contract !== null && 'contract_code' in contract) {
    return String((contract as { contract_code: string }).contract_code || '-')
  }
  return typeof contract === 'string' ? contract || '-' : '-'
}
</script>
