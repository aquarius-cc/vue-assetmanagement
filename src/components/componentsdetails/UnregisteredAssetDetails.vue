<!--
@file 未登记资产列表页面，展示未登记资产记录并支持增删改查及批量操作
@component UnregisteredAssetDetails.vue
@description 未登记资产列表页面，展示未登记资产记录并支持增删改查及批量操作
@usedBy
  - views/UnregisteredAssetDetails.vue: 通过 router-view 渲染未登记资产列表
  - components/commoncomponents/BindAuthUserDialog.vue: 绑定用户角色弹窗组件
  - components/commoncomponents/SmartListContainer.vue: 数据管理容器
  - components/commoncomponents/CommonList.vue: 列表展示组件
@dependsOn
  - composables/useSmartListConfig: 列表配置
  - stores/unregisteredAssetStore: 未登记资产数据管理
  - components/commoncomponents/SmartListContainer.vue: 数据管理容器
-->
<template>
  <div class="unregistered-asset-details-root">
    <!--
      表格容器
      使用 SmartListContainer 管理数据，通过 slot 将数据传递给 CommonList
    -->
    <div class="table-container">
      <SmartListContainer
        ref="smartListRef"
        :store-config="storeConfig"
        :auto-load="true"
        :initial-page="1"
        :initial-page-size="20"
      >
        <!--
          slot 接收 SmartListContainer 传递的数据管理状态
          包括：data, loading, currentPage, pageSize, total, search 等
        -->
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
            :detail-route-name="'UnregisteredAssetBasicDetails'"
            :show-detail-button="true"
            :show-actions="true"
            :enable-edit="canMaintainUnregistered"
            :enable-delete="canMaintainUnregistered"
            :enable-selection="canMaintainUnregistered"
            :action-column-width="180"
            :page-size-options="slotProps.pageSizeOptions"
            @edit="handleEdit"
            @delete="handleDelete"
            @size-change="slotProps.handleSizeChange"
            @current-change="slotProps.handleCurrentChange"
            @search="slotProps.performSearch"
            @selection-change="slotProps.handleSelectionChange"
          >
            <!-- 场景类型列自定义渲染（使用 el-tag） -->
            <template #scenario_type="{ row }">
              <el-tag :type="getScenarioTypeTagType(row.scenario_type)">
                {{ getScenarioTypeText(row.scenario_type) }}
              </el-tag>
            </template>

            <!-- 发现日期列自定义渲染 -->
            <template #discovery_date="{ row }">
              {{ formatDate(row.discovery_date) }}
            </template>

            <!-- 审批状态列自定义渲染（使用 el-tag） -->
            <template #approval_status="{ row }">
              <el-tag :type="getApprovalStatusTagType(row.approval_status ?? '')">
                {{ getApprovalStatusText(row.approval_status ?? '') }}
              </el-tag>
            </template>
          </CommonList>

          <!-- 底部按钮组 -->
          <div class="bottom-buttons">
            <el-button v-if="canMaintainUnregistered" type="success" @click="handleAdd"
              >新增未登记资产</el-button
            >
            <el-button v-if="canMaintainUnregistered" type="primary" @click="handleBatchImport"
              >批量导入</el-button
            >
            <el-button type="primary" @click="handleExportExcel">导出Excel</el-button>
            <!-- 批量删除按钮：当选中数据时可用（BF-251：维护权限门槛，dept_manager 403 不显示） -->
            <el-button
              v-if="canMaintainUnregistered"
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

    <!-- 子路由遮罩容器 -->
    <div v-if="isChildRouteActive" class="router-mask-container">
      <div class="mask" @click="handleMaskBack"></div>
      <div class="child-router-container">
        <router-view />
      </div>
    </div>
  </div>
</template>

<script lang="ts" setup>
defineOptions({ name: 'UnregisteredAssetDetails' })

// ===== 导入顺序：Vue 核心 → 第三方库 → @/ 内部模块 =====
import { computed, ref, watch } from 'vue'
import { useRoute, useRouter } from 'vue-router'
import { ElMessage, ElMessageBox } from 'element-plus'
import SmartListContainer from '@/components/commoncomponents/SmartListContainer.vue'
import CommonList from '@/components/commoncomponents/CommonList.vue'
import { unregisteredAssetColumns as rawColumns } from './unregisteredAssetDetails.columns'
import {
  usePurchasePriceVisibility,
  filterPurchasePriceColumns,
} from '@/composables/usePurchasePriceVisibility'
import { usePermission } from '@/composables/usePermission'
import { useSmartListConfig } from '@/composables/useSmartListConfig'
import type { ColumnConfig } from '@/utils/excelExporter'
import { exportToExcel } from '@/utils/excelExporter'
import type { UnregisteredAsset } from '@/types/unregisteredasset'
import { scenarioTypeTextMap, scenarioTypeTagMap } from '@/types/unregisteredasset'
import {
  useUnregisteredAssetStore,
  unregisteredAssetExportExcel,
} from '@/stores/unregisteredAssetStore'
import { formatDate } from '@/utils/Format'
import { getApprovalStatusText, getApprovalStatusTagType } from '@/utils/statusMapping'
import type { SmartListContainerExpose } from '@/types/common'
import { logError } from '@/utils/logger'
import { notifyCallerError } from '@/utils/errorHandler'
import { useServerExcelExport } from '@/composables/useServerExcelExport'
import { useEntityBatchDelete } from '@/composables/useEntityBatchDelete'

// ===== 状态与实例 =====
const unregisteredAssetStore = useUnregisteredAssetStore()
const route = useRoute()
const router = useRouter()

// ===== BF-251：采购单价可见性 + 未登记资产维护权限 =====
const { canViewPurchasePrice } = usePurchasePriceVisibility()
const { canMaintainUnregistered } = usePermission()

/** 列表列：非 system_admin 剔除采购单价面列（estimated_value，BF-251 口径①扩展） */
const columns = computed(() => filterPurchasePriceColumns(rawColumns, canViewPurchasePrice.value))

/** 导出当前页列：与列表列同口径过滤（静态 exportColumns 不改，消费处过滤） */
const exportColumnsFiltered = computed(() =>
  filterPurchasePriceColumns(exportColumns, canViewPurchasePrice.value),
)

/**
 * SmartListContainer 组件引用
 * 用于调用容器暴露的方法（如 refresh、reset）
 *
 * 注意：SmartListContainer 是泛型组件，使用 ComponentPublicInstance 获取公共实例类型
 * 通过类型断言访问 expose 的方法
 */
const smartListRef = ref<SmartListContainerExpose | null>(null)

/**
 * 子路由激活状态
 * 用于控制子路由遮罩层的显示
 */
const isChildRouteActive = ref(false)

// ===== 场景类型辅助函数 =====

/**
 * 根据场景类型返回中文显示文本
 * @param type 场景类型字符串
 * @returns 中文描述
 */
const getScenarioTypeText = (type: string | null | undefined): string => {
  if (!type) return '未知'
  return scenarioTypeTextMap[type] || '未知'
}

/**
 * 根据场景类型返回 el-tag 的类型
 * @param type 场景类型字符串
 * @returns Element Plus Tag 类型
 */
const getScenarioTypeTagType = (
  type: string | null | undefined,
): '' | 'success' | 'warning' | 'danger' | 'info' => {
  if (!type) return 'info'
  return (scenarioTypeTagMap[type] as '' | 'success' | 'warning' | 'danger' | 'info') || 'info'
}

// ===== SmartListContainer 配置 =====
/**
 * Store 配置对象
 * 传递给 SmartListContainer 用于数据管理
 *
 * 包含：
 * - getList: 获取列表数据的方法
 * - pagination: 分页状态（使用 getter/setter 实现双向绑定）
 * - list: 列表数据（computed）
 * - loading: 加载状态（computed）
 * - search: 搜索配置
 */
const storeConfig = useSmartListConfig<UnregisteredAsset>({
  store: unregisteredAssetStore,
  entityName: '未登记资产',
})

// ===== 路由监听：控制子路由遮罩 =====
/**
 * 监听路由变化，判断是否需要显示子路由遮罩层
 * 当访问子路由（如表单页、详情页）时显示遮罩
 */
watch(
  () => route.matched,
  (matched) => {
    const hasParent = matched.some((item) => item.name === 'UnregisteredAssetDetails')
    const isSelfTop = matched[matched.length - 1]?.name === 'UnregisteredAssetDetails'
    isChildRouteActive.value = hasParent && !isSelfTop
  },
  { immediate: true },
)

// ===== 事件处理 =====

/**
 * 编辑未登记资产记录
 * 跳转到编辑表单页
 * @param row 未登记资产记录
 */
const handleEdit = (row: UnregisteredAsset) => {
  if (!row.unregistered_code) {
    ElMessage.error('资产编码不存在，无法编辑')
    return
  }
  router
    .push({ name: 'UnregisteredAssetForm', query: { code: row.unregistered_code } })
    .catch((err) => {
      logError('components/componentsdetails/UnregisteredAssetDetails', '编辑跳转失败:', err)
      ElMessage.error('跳转编辑页失败，请重试')
    })
}

/**
 * 删除未登记资产记录
 * 显示确认对话框，确认后调用 store 删除方法
 * 删除成功后刷新列表
 * @param row 未登记资产记录
 */
const handleDelete = (row: UnregisteredAsset) => {
  if (!row.unregistered_code) {
    ElMessage.error('记录编码不存在，无法删除')
    return
  }
  ElMessageBox.confirm('确定要删除该未登记资产记录吗？', '删除确认', {
    confirmButtonText: '确定',
    cancelButtonText: '取消',
    type: 'warning',
  })
    .then(() => {
      return unregisteredAssetStore.remove(row.unregistered_code || '')
    })
    .then(() => {
      ElMessage.success('删除成功')
      // 删除成功后刷新列表
      smartListRef.value?.refresh()
    })
    .catch((error) => {
      if (error !== 'cancel') {
        logError('components/componentsdetails/UnregisteredAssetDetails', '删除失败:', error)
        notifyCallerError(error, '删除失败，请刷新页面重试')
      }
    })
}

/**
 * 新增未登记资产
 * 跳转到新增表单页
 */
const handleAdd = () => {
  router.push({ name: 'UnregisteredAssetForm', query: {} }).catch((err) => {
    logError('components/componentsdetails/UnregisteredAssetDetails', '新增跳转失败:', err)
    ElMessage.error('跳转新增页失败，请重试')
  })
}

/**
 * 批量导入
 * 跳转到批量导入页
 */
const handleBatchImport = () => {
  router.push({ name: 'UnregisteredAssetBatchImport' }).catch((err) => {
    logError('components/componentsdetails/UnregisteredAssetDetails', '批量导入跳转失败:', err)
    ElMessage.error('跳转批量导入页失败，请重试')
  })
}

/**
 * 导出 Excel
 * 支持导出当前页或全部数据
 */
const exportColumns: ColumnConfig<UnregisteredAsset>[] = [
  { title: '编码', key: 'unregistered_code', default: '' },
  { title: '资产名称', key: 'asset_name', default: '' },
  {
    title: '场景类型',
    key: 'scenario_type',
    default: '',
    formatter: (val) => getScenarioTypeText(val as string),
  },
  {
    title: '发现日期',
    key: 'discovery_date',
    default: '',
    formatter: (val) => formatDate(val as string | Date | null) || '',
  },
  { title: '发现地点', key: 'discovery_location', default: '' },
  { title: '资产品牌', key: 'asset_brand', default: '' },
  { title: '资产规格型号', key: 'asset_specification', default: '' },
  { title: '资产类型编码', key: 'unregistered_asset_type', default: '' },
  { title: '预估价值', key: 'estimated_value', default: '' },
  { title: '关联资产编码', key: 'related_asset', default: '' },
  { title: '目标仓库编码', key: 'unregistered_asset_storage', default: '' },
  {
    title: '审批状态',
    key: 'approval_status',
    default: '',
    formatter: (val) => getApprovalStatusText((val as string) ?? ''),
  },
  { title: '审批人', key: 'approver_name', default: '' },
  { title: '处理类型', key: 'handle_type', default: '' },
  { title: '描述', key: 'handle_description', default: '' },
]

const { exportFromServer } = useServerExcelExport()

const handleExportExcel = async () => {
  // P2-04: 「导出全部」迁服务端流式导出(修复 page_size=total 被 MAX_PAGE_SIZE=100 截断)。
  let range: 'current' | 'all' | null = null
  try {
    await ElMessageBox.confirm(
      `当前页面 ${unregisteredAssetStore.list.length} 条，总共 未登记资产 ${unregisteredAssetStore.pagination.total} 条。请选择：`,
      '导出范围',
      {
        confirmButtonText: '导出当前页',
        cancelButtonText: '导出全部（当前筛选条件）',
        distinguishCancelAndClose: true,
      },
    )
    range = 'current'
  } catch (err) {
    if (err === 'cancel') range = 'all'
    else return
  }

  if (range === 'current') {
    await exportToExcel({
      data: unregisteredAssetStore.list,
      columns: exportColumnsFiltered.value,
      fileName: `未登记资产列表_当前页面_${unregisteredAssetStore.list.length}条.xlsx`,
      sheetName: '未登记资产列表',
      confirmMessage: `确定要导出 ${unregisteredAssetStore.list.length} 条未登记资产数据吗？`,
      emptyMessage: '暂无未登记资产数据可导出',
      successMessage: '未登记资产数据导出成功',
      errorMessage: '未登记资产数据导出失败，请重试',
    })
    return
  }

  if (range === 'all') {
    await exportFromServer({
      entityName: '未登记资产',
      totalCount: unregisteredAssetStore.pagination.total,
      fetchExport: (params) => unregisteredAssetExportExcel(params),
      // [BF-262] 导出当前筛选结果：透传列表当前生效筛选参数（与搜索态分流同口径）
      params: smartListRef.value?.getCurrentFilterParams() ?? {},
    })
  }
}

/**
 * 批量删除
 * 弹出确认框，确认后调用 store.removeBatch 执行批量删除
 * @param rows 选中的行数据
 */
// [M-FE-02] 批删委托 useEntityBatchDelete 单源（连点守卫 + 语义逐字保留：取键 unregistered_code）
const { handleBatchDelete, isBatchDeleting } = useEntityBatchDelete<UnregisteredAsset>({
  getIds: (rows) =>
    rows.map((row) => row.unregistered_code).filter((code): code is string => !!code),
  removeBatch: (codes) => unregisteredAssetStore.removeBatch(codes),
  clearSelection: () => smartListRef.value?.clearSelection(),
  refresh: () => smartListRef.value?.refresh(),
  logTag: 'components/componentsdetails/UnregisteredAssetDetails',
})

/**
 * 遮罩层点击返回
 * 点击遮罩层时返回上一页
 */
const handleMaskBack = () => {
  router.go(-1)
}
</script>

<style lang="scss" scoped>
@use '@/assets/styles/common-forms.scss' as *;

.unregistered-asset-details-root {
  @include list-container;
}

.table-container {
  @include table-container;

  /* 本页差异：宽松 padding + 长文本断词换行——外层变量覆盖 --table-* 令牌，
     CSS 变量跨 scoped 边界继承至内层 th/td（C-10 收敛，替代 :deep + !important） */
  --table-header-padding: 16px 12px;
  --table-body-padding: 12px 8px;
  --table-header-word-break: break-word;
  --table-body-word-break: break-word;
}

.bottom-buttons {
  @include bottom-buttons;
}

.router-mask-container {
  @include router-mask-container;
}

.mask {
  @include mask;
}

.child-router-container {
  @include child-router-container;
}

@include responsive-design;
</style>
