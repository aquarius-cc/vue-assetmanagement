<!--
@file 通用列表展示组件，负责表格渲染、分页和操作按钮
@component CommonList
@usedBy
  - 多个 *Details.vue 页面（AssetContentDetails, ContractDetails 等）
@dependsOn
  - components/CommonListActions: 操作按钮列
  - components/CommonListColumn: 列定义渲染
  - element-plus: ElTable.toggleRowSelection（受控选中；EP 2.13.7 签名 row, selected?, ignoreSelectable?）
-->
<template>
  <div class="common-list">
    <!-- 表格容器 -->
    <div ref="tableWrapRef" class="table-container">
      <el-table
        ref="tableRef"
        :data="data"
        v-loading="loading"
        style="width: 100%"
        :size="size"
        height="100%"
        :header-cell-style="{ textAlign: 'center' }"
        :cell-style="{ textAlign: 'center' }"
        fit
        border
        :row-key="getRowKey"
        @selection-change="handleSelectionChange"
      >
        <!-- 多选列：当 enableSelection 为 true 时显示（极窄降级时随全列解除固定） -->
        <el-table-column
          v-if="enableSelection"
          type="selection"
          :width="SELECTION_COLUMN_WIDTH"
          align="center"
          :fixed="fixedDegraded ? undefined : 'left'"
          :reserve-selection="isSelectionControlled"
        />

        <!-- 动态列渲染（effectiveColumns：极窄降级时剥离全部 fixed） -->
        <template v-for="column in effectiveColumns" :key="column.prop || column.label">
          <CommonListColumn :column="column" :current-page="currentPage" :page-size="pageSize">
            <!-- [P3/D-4] 仅转发本列实际消费的自定义列插槽（slotName||prop 且父级提供）：
                 避免 $slots 无差别转发给每一列（浪费 + 潜在列名-插槽错位）；
                 父级未提供该插槽 → 空数组 → CommonListColumn 走自身 fallback 渲染 -->
            <template
              v-for="slotName in matchedColumnSlots(column)"
              :key="slotName"
              #[slotName]="slotProps"
            >
              <slot :name="slotName" v-bind="slotProps" />
            </template>
          </CommonListColumn>
        </template>

        <!-- 操作列：包含搜索框和操作按钮（极窄降级时随全列解除固定） -->
        <CommonListActions
          ref="actionsRef"
          :show-actions="showActions"
          :action-column-width="actionColumnWidth"
          :fixed="fixedDegraded ? undefined : 'right'"
          :enable-search="enableSearch"
          :search-placeholder="searchPlaceholder"
          :search="search"
          :enable-edit="enableEdit"
          :enable-delete="enableDelete"
          :show-detail-button="showDetailButton"
          :detail-route-name="detailRouteName"
          :detail-query-key="detailQueryKey"
          :detail-query-param-name="detailQueryParamName"
          :edit-route-name="editRouteName"
          @update:search="emit('update:search', $event)"
          @search="emit('search', $event)"
          @edit="handleRowEdit"
          @delete="handleRowDelete"
          @detail="handleRowDetail"
        >
          <!-- 透传 actions 插槽 -->
          <template #actions="slotProps">
            <slot name="actions" v-bind="slotProps" />
          </template>
        </CommonListActions>
      </el-table>
    </div>

    <!-- 分页容器 -->
    <div v-if="showPagination" class="pagination-container">
      <CommonPagination
        v-model:page="localCurrentPage"
        v-model:page-size="localPageSize"
        :page-sizes="pageSizeOptions"
        :total="total"
        layout="total, sizes, prev, pager, next, jumper"
        align="end"
        @size-change="handleSizeChange"
        @current-change="handleCurrentChange"
      />
    </div>
  </div>
</template>

<script setup lang="ts" generic="T extends object">
import { computed, nextTick, ref, watch, useSlots } from 'vue'
import type { ElTable } from 'element-plus'
import CommonListColumn from './CommonListColumn.vue'
import CommonListActions from './CommonListActions.vue'
import CommonPagination from './CommonPagination.vue'
import { useContainerWidth } from '@/composables/useContainerWidth'
import { useTableLayoutFallback } from '@/composables/useTableLayoutFallback'
import type { TableColumn } from '@/types/list'
import { PAGE_SIZE_OPTIONS } from '@/utils/pagination'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'
import { syncTableSelection } from '@/utils/tableSelection'

interface Props {
  data: T[]
  columns: TableColumn[]
  currentPage?: number
  pageSize?: number
  total?: number
  pageSizeOptions?: readonly number[]
  loading?: boolean
  search?: string
  enableSearch?: boolean
  enableEdit?: boolean
  enableDelete?: boolean
  showPagination?: boolean
  showActions?: boolean
  showDetailButton?: boolean
  detailRouteName?: string
  detailQueryKey?: string
  detailQueryParamName?: string
  editRouteName?: string
  searchPlaceholder?: string
  actionColumnWidth?: number | string
  enableSelection?: boolean
  rowKey?: string
  /**
   * 受控选中键（可选，默认 undefined = 非受控）。
   * 传入后本组件进入受控模式：按 rowKey 与本数组同步 el-table 勾选态，
   * 使外部（如分组展开表格的组级三态）可反向驱动明细行勾选。
   * 不传时行为与既有调用方完全一致（非受控，选中态由 el-table 自行维护）。
   */
  selectedKeys?: string[]
  /**
   * 子列表 size 设定（BF-083）：先例 GroupedAssetChildTable.vue:32 size="small"。
   * 对齐子表统一紧凑形态，不影响列固定逻辑，减小滚动口高度。
   */
  size?: 'default' | 'small'
}

const props = withDefaults(defineProps<Props>(), {
  currentPage: 1,
  pageSize: DEFAULT_PAGE_SIZE,
  total: 0,
  pageSizeOptions: () => [...PAGE_SIZE_OPTIONS],
  loading: false,
  search: '',
  enableSearch: true,
  enableEdit: true,
  enableDelete: true,
  showPagination: true,
  showActions: true,
  showDetailButton: false,
  searchPlaceholder: '搜索',
  actionColumnWidth: 'auto',
  enableSelection: false,
  rowKey: 'id',
  size: 'small',
})

const emit = defineEmits<{
  (e: 'update:currentPage', page: number): void
  (e: 'update:pageSize', size: number): void
  (e: 'update:search', keyword: string): void
  (e: 'sizeChange', size: number): void
  (e: 'currentChange', page: number): void
  (e: 'search', keyword: string): void
  (e: 'edit', row: T, index: number): void
  (e: 'delete', row: T, index: number): void
  (e: 'detail', row: T, index: number): void
  (e: 'selectionChange', rows: T[]): void
}>()

// ===== 表格实例引用 =====
const tableRef = ref<InstanceType<typeof ElTable> | null>(null)
const actionsRef = ref<InstanceType<typeof CommonListActions> | null>(null)

// ===== 本地状态（用于 v-model） =====
const localCurrentPage = computed({
  get: () => props.currentPage,
  set: (val: number) => emit('update:currentPage', val),
})

const localPageSize = computed({
  get: () => props.pageSize,
  set: (val: number) => emit('update:pageSize', val),
})

// ===== 列固定极窄降级（BF-083） =====
/** 勾选列宽（模板 :width 同源引用） */
const SELECTION_COLUMN_WIDTH = 55
/** actionColumnWidth 非数值（'auto'）时的操作列估算宽 */
const ACTION_WIDTH_FALLBACK = 180
/** 非固定列无数值声明宽时的最小中间列保底 */
const MIN_MIDDLE_FALLBACK = 60

const tableWrapRef = ref<HTMLElement | null>(null)
const { containerWidth } = useContainerWidth(tableWrapRef)

/**
 * 降级阈值 = 勾选宽 + 左固定列声明宽之和 + 操作宽 + 最小非固定列宽。
 * 容器宽 < 阈值 → 固定列占满全宽即退化态，全列（含勾选/操作）解除固定整表滑动。
 * 出处锚：AssetContentDetails 列配置（左固定 80+150+180，最小中间列实物数量 110），
 * enableSelection + actionColumnWidth='auto' 时现值 755；列宽调整自动跟随
 * （数值取自 columns prop，无需手改常量），spec 钉死 754 解固定 / 755 保持两态。
 */
const fixedDegradeThreshold = computed(() => {
  const leftFixedSum = props.columns
    .filter((col) => col.fixed === 'left' && typeof col.width === 'number')
    .reduce((sum, col) => sum + (col.width as number), 0)
  const actionWidth =
    typeof props.actionColumnWidth === 'number' ? props.actionColumnWidth : ACTION_WIDTH_FALLBACK
  const middleWidths = props.columns
    .filter((col) => col.fixed !== 'left' && typeof col.width === 'number')
    .map((col) => col.width as number)
  const minMiddleWidth = middleWidths.length > 0 ? Math.min(...middleWidths) : MIN_MIDDLE_FALLBACK
  return (
    (props.enableSelection ? SELECTION_COLUMN_WIDTH : 0) +
    leftFixedSum +
    actionWidth +
    minMiddleWidth
  )
})

const fixedDegraded = computed(() => containerWidth.value < fixedDegradeThreshold.value)

/** 降级时剥离全部 fixed（EP 对 undefined 视为非固定，重排回声明序） */
const effectiveColumns = computed<TableColumn[]>(() =>
  fixedDegraded.value ? props.columns.map((col) => ({ ...col, fixed: undefined })) : props.columns,
)

// ===== [P3/D-4] 列插槽精确转发 =====
// CommonListColumn 仅在 type==='custom' 分支消费 `slotName||prop` 一个插槽；其余列类型
// （index/default）不消费父级插槽。故只把「本列消费且父级确实提供」的插槽转发下去（0 或 1 个），
// 父级未提供 → 空数组 → 不转发 → CommonListColumn 走自身 fallback `{{ row[prop] }}`，与既有语义一致。
const parentSlots = useSlots()
const matchedColumnSlots = (column: TableColumn): string[] => {
  if (column.type !== 'custom') return []
  const name = column.slotName || column.prop
  return name && parentSlots[name] ? [name] : []
}

// ===== 方法 =====
const ROW_KEY_FALLBACK_FIELDS = [
  'id',
  'code',
  'asset_code',
  'asset_type_code',
  'contract_code',
  'damaged_asset_code',
  'department_code',
  'employee_jobcode',
  'harddisk_sn_code',
  'logging_id',
  'outasset_recordcode',
  'storage_code',
  'user_jobcode',
  'waste_asset_code',
] as const

const asRowKey = (value: unknown): string | number | undefined => {
  if (typeof value === 'string' || typeof value === 'number') {
    return value
  }
  return undefined
}

const getRowKey = (row: object): string | number | undefined => {
  const obj = row as Record<string, unknown>
  for (const field of [props.rowKey, ...ROW_KEY_FALLBACK_FIELDS]) {
    if (!field) {
      continue
    }
    const key = asRowKey(obj[field])
    if (key !== undefined) {
      return key
    }
  }
  return undefined
}

const handleSizeChange = (size: number) => {
  emit('sizeChange', size)
}

const handleCurrentChange = (page: number) => {
  emit('currentChange', page)
}

const handleSelectionChange = (rows: T[]) => {
  // 受控同步期间屏蔽回抛，避免「外部改 selectedKeys → toggleRowSelection → 回抛 → 再改」的环
  if (isSyncingSelection) return
  // [第6批 性能③] 非同步窗口：用户手动勾选 → 以实际选中行刷新信念集
  //（跨页 reserve 选中一并反映，后续 'keys' 差集以此为基线）
  lastAppliedKeys.clear()
  rows.forEach((row) => {
    const key = getRowKey(row)
    if (key !== undefined) lastAppliedKeys.add(String(key))
  })
  emit('selectionChange', rows)
}

const handleRowEdit = (row: Record<string, unknown>, index: number) => {
  emit('edit', row as T, index)
}
const handleRowDelete = (row: Record<string, unknown>, index: number) => {
  emit('delete', row as T, index)
}
const handleRowDetail = (row: Record<string, unknown>, index: number) => {
  emit('detail', row as T, index)
}

// ===== 受控选中（selectedKeys） =====
// EP 2.13.7 签名（table.vue.d.ts:718）：toggleRowSelection(row, selected?, ignoreSelectable?)
// 第三参 ignoreSelectable=true 表示跳过 selectable 判定，此处恒传 true 以免受 selectable 约束
const isSelectionControlled = computed(() => props.selectedKeys !== undefined)
let isSyncingSelection = false

// [第6批 性能③] 差集同步（utils/tableSelection 单源，A-69 全页回写消除）：
// syncSeq 防「data 与 selectedKeys 同 tick 双触发」的乱序写回（旧触发在 nextTick 后
// 被新触发作废）；lastAppliedKeys 为跨页全局信念集（setup 作用域局部持有）。
let syncSeq = 0
const lastAppliedKeys = new Set<string>()

/** 按触发源同步 el-table 勾选态（'rows'=全量置位；'keys'=对称差最小化） */
const applySelectedKeys = async (trigger: 'keys' | 'rows') => {
  const table = tableRef.value
  if (!table || !isSelectionControlled.value) return
  const s = ++syncSeq
  // el-table 需先完成 data 渲染，toggleRowSelection 才能命中行
  await nextTick()
  // 过期触发（已被更新的同步取代）：跳过写回，信念集以最新触发为准
  if (s !== syncSeq) return
  isSyncingSelection = true
  try {
    syncTableSelection(
      table,
      props.data,
      props.selectedKeys ?? [],
      getRowKey,
      lastAppliedKeys,
      trigger,
    )
  } finally {
    isSyncingSelection = false
  }
}

// [P5-3 契约注记] selectedKeys watch 保留 deep：本组件生产零调用方传 selectedKeys
// （全仓 grep 核实；唯一生产调用点 GroupedAssetTable.vue → GACT 自持受控选中），
// 保留 deep 以兼容未来调用方就地 mutate 数组的场景（浅 watch 漏触发真因：getter
// 返回同一引用 → Object.is 相等 → 不回调；Vue 3 Proxy 本身可追踪索引/length 变更）。
// 对照：GACT 两 watch 已去 deep（生产唯一调用方恒整体替换，见其 P5-3 契约注记）。
watch(
  () => props.selectedKeys,
  () => applySelectedKeys('keys'),
  { deep: true },
)
// props.data 维持非深：列表数据整体替换语义（分页/筛选恒产新数组）
watch(
  () => props.data,
  () => applySelectedKeys('rows'),
)
// 【为何不能用 immediate】`immediate: true` 会在 setup 阶段同步执行，此时 `tableRef` 仍为 null，
// `applySelectedKeys` 首行即 return —— 首屏受控选中永远不生效（分组表格刷新后勾选态丢失）。
// 故改由 useTableLayoutFallback 的 onMounted 兜底首屏同步与布局重算，watch 只负责后续变更。
// onReady 保持 fire-and-forget：不等待选中同步完成再重排，与既有语义一致。
useTableLayoutFallback(tableRef, () => {
  void applySelectedKeys('rows')
})

// ===== 暴露方法 =====
defineExpose({
  search: () => {
    actionsRef.value?.search()
  },
  clearSearch: () => {
    actionsRef.value?.clearSearch()
  },
  clearSelection: () => {
    tableRef.value?.clearSelection()
  },
})
</script>

<style scoped>
.common-list {
  width: 100%;
  padding: 16px;
  background-color: var(--background-color);
  /* App 壳式布局：撑满父容器，内部表格自滚，分页/按钮常驻 */
  flex: 1;
  min-height: 0;
  display: flex;
  flex-direction: column;
  box-sizing: border-box;
}

.table-container {
  width: 100%;
  /* 表格区自滚（上下+左右），滚动条位于本容器 */
  flex: 1;
  min-height: 0;
  overflow: auto;
  margin-bottom: 16px;
  box-sizing: border-box;
}

.table-container :deep(.el-table) {
  width: var(--table-width, 100%);
  table-layout: var(--table-layout, auto);
  border-radius: 8px;
  /* 不设 min-width/overflow：EP 根自带 overflow:hidden，且以根 clientWidth 计算列宽，
     根被 min-width 撑开会致表头截断（详见账本 v2.9.12） */
}

.table-container :deep(.el-table__header th.el-table__cell) {
  padding: var(--table-header-padding, 12px 12px);
  background-color: var(--table-header-bg, var(--card-background-light));
  color: var(--text-primary);
  font-weight: 600;
  word-break: var(--table-header-word-break, normal);
}

.table-container :deep(.el-table__body td.el-table__cell) {
  /* BF-083 密度：收紧到子表先例（GroupedAssetChildTable.vue:226 padding: 6px 8px） */
  padding: var(--table-body-padding, 6px 8px);
  color: var(--text-regular);
  word-break: var(--table-body-word-break, normal);
}

.table-container :deep(.el-table__body tr:hover > td) {
  background-color: var(--table-row-hover-bg, var(--background-color));
}

.table-container :deep(.el-table--border) {
  border: none;
}

.table-container :deep(.el-table--border th),
.table-container :deep(.el-table--border td) {
  border-right: 1px solid var(--border-color-lighter);
}

.table-container :deep(.el-table__empty-text) {
  color: var(--text-secondary);
  font-size: 14px;
  padding: 32px 0;
}

.pagination-container {
  display: flex;
  /* 常驻可见：不被表格滚动区压缩 */
  flex-shrink: 0;
  justify-content: flex-end;
  align-items: center;
  padding: 16px 20px 0;
}

.pagination-container {
  /* [C2/M-15] 分页单源接入：间距由 CommonPagination 的 margin-top:16px 承担 */
  display: flex;
  align-items: center;
  flex-shrink: 0;
  justify-content: flex-end;
  padding: 0 20px;
}

@media (max-width: 768px) {
  .common-list {
    padding: 12px;
  }

  .pagination-container {
    flex-direction: column;
    gap: 12px;
    align-items: flex-start;
  }
}
</style>
