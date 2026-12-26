<!--
@file 找回资产列表页面，展示找回资产记录并支持删除和导出操作
@component FoundAssetDetails
@usedBy
  - views/FoundAssetDetails.vue: 通过 router-view 渲染找回资产列表
@dependsOn
  - composables/useSmartListConfig: 列表配置
  - stores/foundAssetStore: 找回资产数据管理
  - components/commoncomponents/SmartListContainer: 数据管理容器
  - components/commoncomponents/CommonList: 列表展示组件
-->
<template>
  <div class="found-asset-details-root">
    <div class="table-container">
      <SmartListContainer
        ref="smartListRef"
        :store-config="storeConfig"
        :auto-load="true"
        :initial-page="1"
        :initial-page-size="20"
      >
        <template #default="slotProps">
          <CommonList
            :data="slotProps.data"
            :loading="slotProps.loading"
            :current-page="slotProps.currentPage"
            :page-size="slotProps.pageSize"
            :search="slotProps.search"
            :total="slotProps.total"
            :columns="columns"
            :enable-search="true"
            :show-actions="true"
            :enable-delete="true"
            :enable-selection="true"
            :action-column-width="120"
            :page-size-options="slotProps.pageSizeOptions"
            @size-change="slotProps.handleSizeChange"
            @current-change="slotProps.handleCurrentChange"
            @search="slotProps.performSearch"
            @delete="handleDelete"
            @selection-change="slotProps.handleSelectionChange"
          >
            <template #found_date="{ row }">
              {{ formatDate(row.found_date) }}
            </template>
          </CommonList>

          <div class="bottom-buttons">
            <el-button type="primary" @click="handleExportExcel">导出Excel</el-button>
            <el-button
              type="danger"
              :disabled="slotProps.selectedRows?.length === 0"
              :loading="isBatchDeleting"
              @click="handleBatchDelete(slotProps.selectedRows)"
            >
              批量删除 ({{ slotProps.selectedRows?.length || 0 }})
            </el-button>
          </div>
        </template>
      </SmartListContainer>
    </div>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'FoundAssetDetails' })

import { ref } from 'vue'
import SmartListContainer from '@/components/commoncomponents/SmartListContainer.vue'
import CommonList from '@/components/commoncomponents/CommonList.vue'
import type { TableColumn } from '@/types/list'
import { useSmartListConfig } from '@/composables/useSmartListConfig'
import type { FoundAssetExtended } from '@/types/foundasset'
import { useFoundAssetStore, foundAssetExportExcel } from '@/stores/foundAssetStore'
import type { SmartListContainerExpose } from '@/types/common'
import { useAssetLifecycleActions, formatDate } from '@/composables/useAssetLifecycleActions'

const foundAssetStore = useFoundAssetStore()
const smartListRef = ref<SmartListContainerExpose | null>(null)

const columns: TableColumn[] = [
  { type: 'index', label: '序号', width: 60, align: 'center' },
  { prop: 'recordcode', label: '唯一记录码', width: 160, align: 'center' },
  { prop: 'lost_asset_code', label: '丢失资产编号', width: 160, align: 'center' },
  { prop: 'asset_code', label: '资产编号', width: 160, align: 'center' },
  { prop: 'asset_name', label: '资产名称', width: 150, align: 'left' },
  { prop: 'found_location', label: '找回位置', width: 120, align: 'left' },
  {
    type: 'custom',
    prop: 'found_date',
    label: '找回日期',
    width: 120,
    align: 'center',
    slotName: 'found_date',
  },
  { prop: 'operator_name', label: '操作人', width: 100, align: 'center' },
]

const storeConfig = useSmartListConfig<FoundAssetExtended>({
  store: foundAssetStore,
  entityName: '找回资产',
})

const { handleDelete, handleBatchDelete, handleExportExcel, isBatchDeleting } =
  useAssetLifecycleActions({
    store: foundAssetStore,
    entityName: '找回资产',
    fetchExport: foundAssetExportExcel,
    refresh: async () => {
      smartListRef.value?.refresh()
    },
    clearSelection: () => {
      smartListRef.value?.clearSelection()
    },
    // [BF-262] 导出当前筛选结果：透传列表当前生效筛选参数（与搜索态分流同口径）
    getFilterParams: () => smartListRef.value?.getCurrentFilterParams() ?? {},
  })
</script>

<style lang="scss" scoped>
@use '@/assets/styles/common-forms.scss' as *;

.found-asset-details-root {
  @include list-container;
}

.table-container {
  @include table-container;
}

.bottom-buttons {
  @include bottom-buttons;
}

@include responsive-design;
</style>
