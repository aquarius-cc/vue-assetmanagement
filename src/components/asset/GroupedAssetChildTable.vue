<!--
  @file 资产分组展开子表（页驱动 + 受控勾选 + 真分页）
  @module components/asset/GroupedAssetChildTable
  @description
    批次 E 步骤 3：展开子区从 CommonList 迁出的独立组件。

    【为什么不复用 CommonList】
    CommonList 面向「主列表」设计（自带搜索栏/操作列/页长选择），嵌套在 #expand
    插槽内会与其通用约束冲突。本组件只做「当前页渲染 + 受控勾选 + 真分页」三件事。

    【页驱动而非全量驱动】
    rows 是覆盖式分页（goToChildPage → fetchChildren(append=false)）后的**当前页**
    数据，不是累积多页。total 来自汇总行 asset_count（I-1：≡ asset_codes.length）。

    【受控勾选】
    沿用 CommonList.vue:224-260 的同步模式：外部 selectedKeys 变化 → nextTick 后
    逐行 toggleRowSelection 显式置位；同步期间屏蔽 selection-change 回抛，避免
    「外部改 → toggle → 回抛 → 再改」回环。row-key 固定 asset_code。

    【列集单一定义源（DR-1）】
    本组件不内建任何列定义，columns 由父组件从 AssetContentDetails 明细列集按
    白名单过滤后传入（过滤是视图选择，非第二定义源）。序号/数量/操作三列为
    结构列，由本组件自持。

    【左固定四列 + 极窄回退（BF-083）】
    常态固定 勾选→序号→唯一记录码→编码（EP 按 fixed 组重排，四列须同组才能保持
    声明序，BF-078 先例）；容器宽 < 673px（左块449+操作160+数量64）时中间列无处
    容身，全列（含操作）解除固定整表滑动。两态由 ResizeObserver 观察 .child-wrap
    驱动，边界由 spec 672/673 用例锁死。
-->
<template>
  <div ref="wrapRef" class="child-wrap" :data-loading="loading">
    <el-table
      ref="tableRef"
      v-loading="loading"
      element-loading-text="正在加载组内资产..."
      class="child-table"
      :data="rows"
      :row-key="getRowKey"
      size="small"
      :border="false"
      fit
      max-height="500"
      @selection-change="handleSelectionChange"
    >
      <!-- 受控勾选列（BF-083：结构列随左固定组，声明序勾选→序号→码列在 fixed-left 组内保持） -->
      <el-table-column
        type="selection"
        width="55"
        align="center"
        :fixed="fixedGroupLeft"
        :reserve-selection="true"
      />

      <!-- 序号列：层级化 groupIndex.组内全局序，跨页连贯（1.20 → 翻页 → 1.21） -->
      <!-- 64px（2026-10-09 B1 轻压：80→64，"12.100" 约 45px + padding 余量充足） -->
      <el-table-column label="序号" width="64" align="center" :fixed="fixedGroupLeft">
        <template #default="{ $index }">{{ hierarchicalIndex($index) }}</template>
      </el-table-column>

      <!-- 数据列：外部白名单过滤后透传（DR-1，不二次定义） -->
      <!-- 换行策略（2026-10-09）：全列统一换行——不设 show-overflow-tooltip，
           EP .cell 默认 white-space:normal + overflow-wrap:break-word 自动折行
           （短码不折、超宽才折，零隐藏信息）；横向滚动仍由 min-width 总和决定，不受影响 -->
      <el-table-column
        v-for="col in columns"
        :key="col.prop"
        :prop="col.prop"
        :label="col.label"
        :min-width="childMinWidth(col)"
        :align="col.align"
        :fixed="dataColFixed(col)"
        :class-name="'highlight-col'"
      >
        <template #default="{ row }">
          <!-- 当前状态列走 StatusTag（与平铺页渲染一致） -->
          <template v-if="col.prop === 'asset_current_status'">
            <slot name="asset_current_status" :row="row" :value="row.asset_current_status">
              <span>{{ row.asset_current_status ?? '—' }}</span>
            </slot>
          </template>
          <template v-else>
            <slot :name="col.prop" :row="row">{{ row[col.prop as keyof AssetDetail] ?? '—' }}</slot>
          </template>
        </template>
      </el-table-column>

      <!-- 数量列：恒为 1（D-2 渲染常数，fan-out 落库语义，勿绑字段）；64px（B1 轻压 80→64） -->
      <el-table-column label="数量" width="64" align="center">
        <template #default>1</template>
      </el-table-column>

      <!-- 操作列：编辑 / 删除 / 详细（BF-083：极窄态随全列一并解除固定） -->
      <el-table-column label="操作" :fixed="fixedGroupRight" width="160" align="center">
        <template #default="{ row }">
          <el-button link type="primary" size="small" @click="emit('edit', row)">编辑</el-button>
          <el-button link type="danger" size="small" @click="emit('delete', row)">删除</el-button>
          <el-button link type="primary" size="small" @click="emit('detail', row)">详细</el-button>
        </template>
      </el-table-column>
    </el-table>

    <!-- 真分页：仅超过单页容量时显示；loading 期间禁点防并发翻页 [BF-095/M-10] -->
    <div v-if="total > pageSize" class="child-pager">
      <el-pagination
        size="small"
        background
        layout="prev, pager, next, total"
        :total="total"
        :page-size="pageSize"
        :current-page="currentPage"
        :disabled="loading"
        @current-change="onPageChange"
      />
    </div>
  </div>
</template>

<script setup lang="ts">
import { computed, nextTick, onMounted, ref, watch } from 'vue'
import type { TableInstance } from 'element-plus'
import { useContainerWidth } from '@/composables/useContainerWidth'
import type { TableColumn } from '@/types/list'
import type { AssetDetail } from '@/types/asset'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'
import { syncTableSelection } from '@/utils/tableSelection'

interface Props {
  /** 当前页子明细（覆盖式写入后的当前页，非累积） */
  rows: AssetDetail[]
  /** 子表列定义：父组件白名单过滤后传入（DR-1） */
  columns: TableColumn[]
  /** 汇总行序号（1-based），层级序号前缀 */
  groupIndex: number
  /** 该组子明细总数（汇总行 asset_count，I-1 不变量） */
  total: number
  /** 当前展示页（childrenPage[groupKey]） */
  currentPage: number
  /** 页长，与 childPageSize 一致（默认 20） */
  pageSize?: number
  /** 子明细加载中 */
  loading?: boolean
  /** 受控选中：选中资产的 asset_code 列表 */
  selectedKeys?: string[]
}

const props = withDefaults(defineProps<Props>(), {
  pageSize: DEFAULT_PAGE_SIZE,
  loading: false,
  selectedKeys: () => [],
})

const emit = defineEmits<{
  (e: 'edit', row: AssetDetail): void
  (e: 'delete', row: AssetDetail): void
  (e: 'detail', row: AssetDetail): void
  (e: 'page-change', page: number): void
  (e: 'selection-change', rows: AssetDetail[]): void
}>()

const tableRef = ref<TableInstance>()

/**
 * 嵌套面最小列宽适配（B1 轻压，2026-10-09）：横滚阈值 = Σmin-width + 页面开销(≈257px)。
 * 平铺列宽 1315px → 阈值 ~1572px，窗口稍缩即横滚；本表仅覆盖被压缩的 4 键，
 * 其余（recordcode 150 / asset_code 180，码列保整行不折）回退父列定义 col.width。
 * 属嵌套面视图适配（与 CHILD_WHITELIST 同模式），非第二列定义源（DR-1）。
 * 新总和 1173px → 阈值 ~1430px；fit 模式下容器够宽时实际列宽 > min，全屏观感不变。
 */
const CHILD_MIN_WIDTH: Record<string, number> = {
  asset_name: 140,
  asset_specification: 140,
  asset_brand: 100,
  asset_current_status: 120,
}

/** 子表列最小宽度：命中覆盖表取覆盖值，否则回退父列定义宽度 */
const childMinWidth = (col: TableColumn): number | string | undefined =>
  CHILD_MIN_WIDTH[col.prop ?? ''] ?? col.width

// ===== BF-083：左固定四列 + 极窄回退 =====
/* 阈值算式：左固定块 449（勾选55 + 序号64 + 唯一记录码150 + 编码180，码列宽经
 * detailColumns 白名单透传自 AssetContentDetails 列定义）+ 操作160 + 最小中间列
 * （数量64）= 673。容器宽 < 673 → 中间列连数量列保底都放不下，固定列占满全宽
 * 即退化态 → 全列（含操作）解除固定，整表滑动；≥ 673 恢复常态固定。
 * ⚠️ 改模板列宽（55/64/160）或码列宽（150/180）须同步本常量，
 * spec「BF-083」672/673 边界两态用例锁死阈值行为。 */
const FIXED_LEFT_SUM = 55 + 64 + 150 + 180 // 449
const FIXED_RIGHT_WIDTH = 160
const MIN_MIDDLE_WIDTH = 64 // 数量列（最小中间列）
const DEGRADE_THRESHOLD = FIXED_LEFT_SUM + FIXED_RIGHT_WIDTH + MIN_MIDDLE_WIDTH // 673

/** 数据列中的左固定码列白名单（唯一记录码 / 编码，其余数据列恒居中间滑动区） */
const LEFT_FIXED_DATA_PROPS = new Set(['recordcode', 'asset_code'])

/** 子表滚动口容器（ResizeObserver 观察目标：.child-wrap 内容盒宽） */
const wrapRef = ref<HTMLElement | null>(null)
const { containerWidth } = useContainerWidth(wrapRef)

/** 常态：左固定组 `'left'`；极窄：undefined（EP 对 undefined 视为非固定，重排回声明序） */
const fixedGroupLeft = computed<'left' | undefined>(() =>
  containerWidth.value < DEGRADE_THRESHOLD ? undefined : 'left',
)
const fixedGroupRight = computed<'right' | undefined>(() =>
  containerWidth.value < DEGRADE_THRESHOLD ? undefined : 'right',
)

/** 数据列 fixed：仅左固定组激活且为码列时固定（v-for 分支，BF-083） */
const dataColFixed = (col: TableColumn): 'left' | undefined =>
  fixedGroupLeft.value !== undefined &&
  col.prop !== undefined &&
  LEFT_FIXED_DATA_PROPS.has(col.prop)
    ? 'left'
    : undefined

/**
 * 勾选键提取（P5-3 哨兵统一）：asset_code 空/缺省 → undefined（无行标识）。
 * utils/tableSelection 对 undefined 键天然兼容（buildContext 期望键循环跳过 /
 * applyAllRows 逐行显式置 false / applySymmetricDiff 空键 continue），零改动。
 * 信念集与 sync 均以本函数为键源；getRowKey 仅 :row-key 渲染用（空串哨兵）。
 */
const getSelectionKey = (row: AssetDetail): string | undefined => row.asset_code || undefined

/** el-table 行键：asset_code（仅 :row-key 渲染；空串哨兵与勾选键源解耦） */
const getRowKey = (row: AssetDetail): string => getSelectionKey(row) ?? ''

/** 层级序号：组内全局序（跨页连贯），页内偏移 = (currentPage-1)*pageSize + $index */
const hierarchicalIndex = (indexInPage: number): string =>
  `${props.groupIndex}.${(props.currentPage - 1) * props.pageSize + indexInPage + 1}`

const onPageChange = (page: number): void => {
  emit('page-change', page)
}

// ===== 受控勾选（[第6批 性能③] 差集同步，utils/tableSelection 单源，A-69） =====
let isSyncingSelection = false

// syncSeq 防「rows 与 selectedKeys 同 tick 双触发」乱序写回；
// lastAppliedKeys 为跨页全局信念集（setup 作用域局部持有）。
let syncSeq = 0
const lastAppliedKeys = new Set<string>()

/** 按触发源同步 el-table 勾选态（'rows'=全量置位；'keys'=对称差最小化） */
const applySelectedKeys = async (trigger: 'keys' | 'rows'): Promise<void> => {
  const table = tableRef.value
  if (!table) return
  const s = ++syncSeq
  // el-table 需先完成 data 渲染，toggleRowSelection 才能命中行
  await nextTick()
  // 过期触发（已被更新的同步取代）：跳过写回
  if (s !== syncSeq) return
  isSyncingSelection = true
  try {
    syncTableSelection(
      table,
      props.rows,
      props.selectedKeys ?? [],
      getSelectionKey,
      lastAppliedKeys,
      trigger,
    )
  } finally {
    isSyncingSelection = false
  }
}

const handleSelectionChange = (rows: AssetDetail[]): void => {
  // 受控同步期间屏蔽回抛，避免「外部改 selectedKeys → toggleRowSelection → 回抛 → 再改」的环
  if (isSyncingSelection) return
  // [第6批 性能③] 非同步窗口：用户手动勾选 → 以实际选中行刷新信念集
  lastAppliedKeys.clear()
  rows.forEach((row) => {
    // P5-3：键源与 sync 一致（getSelectionKey，undefined = 无行标识不入信念集）
    const key = getSelectionKey(row)
    if (key !== undefined) lastAppliedKeys.add(key)
  })
  // 回抛语义不变：仍为行对象数组（父 GroupedAssetTable 按行重建选中态），签名不动
  emit('selection-change', rows)
}

// [第6批 性能③] 拆合并 watch（原 [rows, selectedKeys] 单 watch 无法区分触发源）：
// rows 翻页替换 → 'rows' 全量置位；selectedKeys 外部变更 → 'keys' 对称差最小化。
// [P5-3 去 deep 契约] 两 watch 均去 deep（浅 watch 漏触发真因：getter 返回同一引用
// → 新旧值 Object.is 相等 → 不回调；Vue 3 Proxy 本身可追踪数组索引/length 变更）：
// - rows：useGroupChildrenCache 加载成功分支覆盖式替换（items 新数组、Map 整替、
//   childrenOf 新引用）→ 浅 watch 恒可捕获。
// - selectedKeys：生产唯一调用方 GroupedAssetTable 经 useGroupedAssetSelection
//   恒整体替换 selectedCodes（toggleGroupSelection/setGroupSelection/toggleRowSelection
//   三函数均赋新数组，BF-228/6-3B 源码锁固化于 useGroupedAssetSelection.spec）→ 浅 watch 恒可捕获。
//   ⚠️ 未来新增就地 mutate 调用方（push/splice/索引赋值同一数组）须恢复 deep
//   或改父组件整体替换，否则信念集陈旧（登记 BF-226 已知边界②）。
//   对照：CommonList 的 selectedKeys watch 保留 deep（生产零调用方，
//   兼容就地变更，见其 [P5-3 契约注记]）。
watch(
  () => props.rows,
  () => applySelectedKeys('rows'),
  { immediate: true },
)
watch(
  () => props.selectedKeys,
  () => applySelectedKeys('keys'),
)

// 首屏兜底：immediate watch 在 setup 阶段执行时 tableRef 仍为 null（与 CommonList
// :342-344 注释同因），onMounted 补一次同步。[第6批 性能③] 幂等守卫：信念集非空
// 说明 immediate watch 已在 tableRef 就绪后完成同步（数据后到场景），跳过避免
// 重复全量置位（首屏双触发浪费面，与差集优化同旨）；信念集为空才补置位。
onMounted(() => {
  // 幂等守卫：信念集非空 = immediate watch 已在 tableRef 就绪后完成同步（数据后到
  // 场景），跳过避免重复全量置位；为空（首屏 tableRef 未就绪早退）才补置位。
  if (lastAppliedKeys.size === 0) void applySelectedKeys('rows')
})

defineExpose({ refreshSelection: applySelectedKeys })
</script>

<style scoped>
/* 展开子区容器：浅灰底与汇总行区分；不改主表 expanded-cell 背景，避免双重底色 */
.child-wrap {
  padding: 8px 12px;
  background: var(--el-fill-color-light);
  border-top: 1px solid var(--el-border-color-lighter);
  border-bottom: 1px solid var(--el-border-color-lighter);
}

/* 行/表头底色禁设 transparent：EP 固定格 background:inherit 自 tr/th 取底，
   透底即横滚重影（BF-083 目验实证）；源码锁 spec 禁回，表头保留字重 */
.child-table :deep(.el-table__header th) {
  font-weight: 600;
}

.child-table :deep(.el-table__cell) {
  padding: 4px 8px;
}

/* 三列高亮（recordcode / asset_code / asset_current_status），走令牌适配双主题 */
.child-table :deep(.el-table__cell.highlight-col) {
  font-weight: 600;
  color: var(--el-text-color-primary);
}

.child-pager {
  display: flex;
  justify-content: flex-end;
  padding: 4px 0 4px;
}
</style>
