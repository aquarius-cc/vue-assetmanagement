/**
 * F5 组件侧用例：src/components/componentsdetails/__tests__/AssetContentDetails.enableGrouping.spec.ts
 *
 * 覆盖：
 *   9  启用开关回归：enableGrouping 缺省 false 时走既有平铺路径（SmartListContainer + CommonList），
 *      GroupedAssetTable 零渲染
 *   15 数量语义回归：录入台数 asset_purchase_number=3 的 3 条记录，「实物数量」列每行恒显 1，
 *      **不得**显 3（否则读起来像 9 台实物）
 *   16 唯一记录码：recordcode 列存在且仅一列
 *   17 状态列缺值防御（CT-4 回归屏障）：row.asset_current_status 缺失时 StatusTag 不实例化
 *      （v-if 守卫）、渲染 "—" 占位、零 Invalid status logWarn——平铺槽（SmartList 路径）
 *      与分组槽（GroupedAssetTable $slots 透传语义，即真实 GAT:45-47 转发）各锁一条。
 *   BF-078 需求3 会话保存与恢复 ×5：分组模式离开（筛选留存 + captureSession 快照并入 +
 *      恢复旗置位）、平铺模式离开跳过、setup 期水合（有旗传 initialSnapshot 并摘旗）、
 *      无旗传 null 走常规首载、平铺挂载遇旗不摘旗（分组→表单直跳，GAT 未挂载时快照必须留存）。
 *
 * 【为何用真实 CommonList】用例 15 的断言对象是 AssetContentDetails 自有的
 * `physical_quantity` 插槽；桩掉 CommonList 就测不到它，测试会「绿而无效」。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi, beforeEach } from 'vitest'
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'

const {
  mockRemoveBatch,
  mockExcelExport,
  mockGroupedSearch,
  mockGroupedRefresh,
  mockSmartSearchWithParams,
  mockSmartReset,
  mockLogWarn,
  mockLogError,
  mockLeaveHooks,
  mockCaptureSession,
  mockConfirm,
  mockElMessage,
  mockRouterPush,
  mockHandoff,
  permissionState,
} = vi.hoisted(() => ({
  mockRemoveBatch: vi.fn(),
  mockExcelExport: vi.fn(),
  mockGroupedSearch: vi.fn(),
  mockGroupedRefresh: vi.fn(),
  mockSmartSearchWithParams: vi.fn(),
  mockSmartReset: vi.fn(),
  mockLogWarn: vi.fn(),
  mockLogError: vi.fn(),
  /** 被 vi.mock 工厂捕获的 onBeforeRouteLeave 回调（测试直接调用，模拟离开导航） */
  mockLeaveHooks: { cb: null as null | (() => void) },
  /** GroupedAssetTable 桩的 captureSession 返回值（测试注入） */
  mockCaptureSession: vi.fn(),
  /** [M-FE-02] 批删 confirm / 消息 mock（连点守卫用例） */
  mockConfirm: vi.fn(),
  mockElMessage: { success: vi.fn(), warning: vi.fn(), error: vi.fn(), info: vi.fn() },
  /** 路由跳转 Promise 化（新代码链式 .then 清理 handoff） */
  mockRouterPush: vi.fn(() => Promise.resolve()),
  /** handoff 契约桩：断言 seed/clear 的 enableGrouping 门控 */
  mockHandoff: { seed: vi.fn(), consume: vi.fn(), clear: vi.fn() },
  /** [BF-237 口径①] usePermission mock 状态：isAdmin 默认 true（system_admin 视角，单价列可见）；
   *  canOperateAsset 默认 false（写按钮 v-if 门禁），批删用例经 grantAssetRole 置 true */
  permissionState: { isAdmin: true, canOperateAsset: false },
}))

/** 可变 matched：子路由激活用例在挂载前替换为 length>3 */
let activeMatched: { name: string }[] = [{ name: 'AssetContentDetails' }]

vi.mock('vue-router', () => ({
  useRouter: () => ({ push: mockRouterPush, go: vi.fn() }),
  useRoute: () => ({ matched: activeMatched }),
  onBeforeRouteLeave: (cb: () => void) => {
    mockLeaveHooks.cb = cb
  },
}))

/**
 * [M-FE-02] element-plus 部分 mock：仅覆盖脚本级 ElMessage/ElMessageBox（批删 confirm 与
 * 成功提示），其余导出（ElButton 等子组件内部 import）保持真实——避免打掉模块图其它引用。
 */
vi.mock('element-plus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('element-plus')>()
  return {
    ...actual,
    ElMessage: mockElMessage,
    ElMessageBox: { confirm: mockConfirm, alert: vi.fn(), prompt: vi.fn() },
  }
})

/**
 * 字段集用哨兵对象而非真实字段：本文件只断言「组件把 composable 返回的哪一个字段集
 * 绑给了 SearchBar」（接线正确性），字段集的真实构成（9 项 / 剔除分类键）由
 * `useAssetListConfig.spec.ts` 的 groupedSearchFields 用例负责——避免测试断言自身 mock。
 */
vi.mock('@/composables/useAssetListConfig', async () => {
  const { ref } = await import('vue')
  return {
    useAssetListConfig: () => ({
      searchFields: ref([{ key: 'FLAT_SENTINEL' }]),
      groupedSearchFields: ref([{ key: 'GROUPED_SENTINEL' }]),
      // BF-083 分组 refreshFlag watch 读取 storeConfig.store.refreshFlag（PaginationSearchConfig 嵌套形态）
      storeConfig: {
        store: {
          refreshFlag: ref(false),
          setRefreshFlag: vi.fn(),
        },
      },
      exportColumns: [],
      assetStore: { removeBatch: mockRemoveBatch, pagination: { total: 3 } },
    }),
  }
})

vi.mock('@/composables/useExcelExport', () => ({
  useExcelExport: () => ({ handleExportExcel: mockExcelExport }),
}))

vi.mock('@/composables/useAssetDetailHandoff', () => ({
  useAssetDetailHandoff: () => mockHandoff,
}))

vi.mock('@/composables/useServerExcelExport', () => ({
  useServerExcelExport: () => ({ exportFromServer: vi.fn() }),
}))

// [BF-237 口径①] usePermission mock：isAdmin 供 usePurchasePriceVisibility 判单价列可见性。
// ⚠️ isAdmin 必须返回 **computed ref**——真实 usePermission().isAdmin 是 ComputedRef
// （usePermission.ts:48），usePurchasePriceVisibility 内 `computed(() => isAdmin.value)`
// 对其取 .value；mock 若给普通布尔，.value 为 undefined → 过滤恒触发（单价列永远缺席）。
// canOperateAsset 保持普通布尔（模板 v-if 直接消费，不需 .value；既有先例同此）。
vi.mock('@/composables/usePermission', async () => {
  const { computed } = await import('vue')
  return {
    usePermission: () => ({
      isAdmin: computed(() => permissionState.isAdmin),
      canOperateAsset: permissionState.canOperateAsset,
    }),
  }
})

/**
 * logger 部分 mock：logWarn/logError 收敛为 spy（断言 Invalid status 告警），其余导出
 * （logInfo/resetTraceId 等）保持真实实现——本文件模块图引用面未知，importOriginal 兜底。
 */
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>()
  return { ...actual, logWarn: mockLogWarn, logError: mockLogError }
})

import AssetContentDetails from '../AssetContentDetails.vue'
import StatusTag from '@/components/commoncomponents/StatusTag.vue'
import { createPinia } from 'pinia'
import { useGroupedAssetSession } from '@/stores/groupedAssetSession'
import { useAuthStore } from '@/stores/auth'
import type { AssetDetail } from '@/types/asset'
import type { TableColumn } from '@/types/list'

/** 3 条记录，asset_purchase_number 均为 3（= 一次录入 3 台 fan-out）；asset_current_status 必填，见状态列用例 */
const ROWS: AssetDetail[] = [
  {
    recordcode: 'RC-1',
    asset_code: 'ZC001',
    asset_name: '笔记本',
    asset_purchase_number: 3,
    asset_current_status: 'in_store',
  },
  {
    recordcode: 'RC-2',
    asset_code: 'ZC002',
    asset_name: '笔记本',
    asset_purchase_number: 3,
    asset_current_status: 'in_store',
  },
  {
    recordcode: 'RC-3',
    asset_code: 'ZC003',
    asset_name: '笔记本',
    asset_purchase_number: 3,
    asset_current_status: 'in_store',
  },
] as AssetDetail[]

/**
 * 可变行源：缺值用例在挂载前替换，beforeEach 复位。桩 SmartListContainer 的 data 与
 * __rows provide 均在挂载期读取此引用，故改写后挂载即生效（夹具本体 ROWS 不动，
 * 既有「asset_current_status 必填」用例语义不受污染）。
 */
let activeRows: AssetDetail[] = ROWS

/** 可变选中行源（M-FE-02 平铺连点用例）：桩 SmartListContainer 挂载期读取此引用 */
let activeSelectedRows: AssetDetail[] = []

/** 可变子行源：分组槽用例经 GroupedAssetTable 桩透传渲染（复刻真实 GAT 的 $slots 转发） */
let activeChildRows: AssetDetail[] = []

const SmartListContainerStub = {
  name: 'SmartListContainer',
  props: ['storeConfig'],
  template: `<div class="smart-list">
    <slot :data="rows" :loading="false" :currentPage="1" :pageSize="20" :search="''"
      :total="3" :pageSizeOptions="[20]" :selectedRows="selectedRows"
      :handleSizeChange="() => {}" :handleCurrentChange="() => {}"
      :performSearch="() => {}" :handleSelectionChange="() => {}" />
  </div>`,
  data() {
    return { rows: activeRows, selectedRows: activeSelectedRows }
  },
  methods: {
    searchWithParams: mockSmartSearchWithParams,
    searchWithReset: mockSmartSearchWithParams,
    reset: mockSmartReset,
  },
}

const ElTableStub = {
  name: 'ElTable',
  props: ['data', 'rowKey', 'loading', 'expandRowKeys'],
  emits: ['selection-change'],
  methods: { toggleRowSelection: vi.fn(), clearSelection: vi.fn() },
  template: '<div class="el-table"><slot /></div>',
}

const ElTableColumnStub = {
  name: 'ElTableColumn',
  props: ['type', 'label', 'width', 'align', 'prop', 'slotName'],
  inject: { __rows: { default: () => [] } },
  computed: {
    rows(): Record<string, unknown>[] {
      return (this.__rows ?? []) as Record<string, unknown>[]
    },
  },
  template: `<div class="el-table-column" :data-label="label ?? ''" :data-prop="prop ?? slotName ?? ''">
    <div class="col-header"><slot name="header" :row="{}" /></div>
    <div v-for="(row, i) in rows" :key="i" class="col-row"><slot :row="row" :$index="i" /></div>
  </div>`,
}

const globalMount = {
  directives: { loading: {} },
  stubs: {
    SmartListContainer: SmartListContainerStub,
    SearchBar: {
      name: 'SearchBar',
      props: ['fields', 'initialValues'],
      emits: ['search', 'reset'],
      template: '<div class="search-bar" />',
    },
    'router-view': { template: '<div />' },
    GroupedAssetTable: {
      name: 'GroupedAssetTable',
      props: ['detailColumns', 'initialSnapshot'],
      methods: {
        search: mockGroupedSearch,
        refresh: mockGroupedRefresh,
        captureSession: mockCaptureSession,
      },
      computed: {
        /** 读模块级 activeChildRows（挂载期求值），语义对齐真实 GAT:45-47 的 $slots 转发 */
        childRows(): AssetDetail[] {
          return activeChildRows
        },
      },
      template: `<div class="grouped">
        <div v-for="(row, i) in childRows" :key="i" class="grouped-child-row">
          <slot name="asset_current_status" :row="row" />
        </div>
      </div>`,
    },
    'el-table': ElTableStub,
    'el-table-column': ElTableColumnStub,
    'el-pagination': { template: '<div />' },
    'el-input': { template: '<input />' },
    'el-button': { template: '<button><slot /></button>' },
    'el-tag': { template: '<span class="el-tag"><slot /></span>' },
    'el-checkbox': {
      props: ['modelValue', 'indeterminate'],
      template: '<input type="checkbox" />',
    },
    'el-form-item': { template: '<div><slot /></div>' },
    'el-date-picker': { template: '<div />' },
  },
}

/** 行数据经 provide 注入桩 el-table-column，使每列能按行渲染（复刻 EP 列渲染语义） */
const rowProvider = {
  install(app: { provide: (key: string, value: unknown) => void }) {
    app.provide('__rows', activeRows)
  },
}

/** 共享 pinia：组件 setup 期即调用 useGroupedAssetSession（无 pinia 会抛错），测试同实例读回 store */
const pinia = createPinia()

const mountDetails = (props: Record<string, unknown> = {}) =>
  mount(AssetContentDetails, { props, global: { ...globalMount, plugins: [rowProvider, pinia] } })

const columnCells = (wrapper: ReturnType<typeof mountDetails>, label: string) =>
  wrapper.findAll(`.el-table-column[data-label="${label}"] .col-row`).map((c) => c.text())

beforeEach(() => {
  vi.clearAllMocks()
  mockLeaveHooks.cb = null
  useGroupedAssetSession(pinia).clear()
  activeRows = ROWS
  activeChildRows = []
  activeSelectedRows = []
  activeMatched = [{ name: 'AssetContentDetails' }]
  useAuthStore(pinia).userRole = ''
})

describe('AssetContentDetails · 分组开关与列集回归', () => {
  it('用例9：缺省 enableGrouping=false 时渲染平铺列表，不渲染分组表格', () => {
    const wrapper = mountDetails()
    expect(wrapper.find('.smart-list').exists()).toBe(true)
    expect(wrapper.find('.grouped').exists()).toBe(false)
  })

  it('用例9：enableGrouping=true 时渲染分组表格，列集经 detailColumns 注入', () => {
    const wrapper = mountDetails({ enableGrouping: true })
    const grouped = wrapper.findComponent({ name: 'GroupedAssetTable' })
    expect(grouped.exists()).toBe(true)
    expect(wrapper.find('.smart-list').exists()).toBe(false)
    const columns = grouped.props('detailColumns') as { prop?: string }[]
    expect(columns.map((c) => c.prop)).toContain('physical_quantity')
  })

  it('用例15：「实物数量」列每行恒显 1，不受 asset_purchase_number=3 影响', () => {
    const wrapper = mountDetails()
    expect(columnCells(wrapper, '实物数量')).toEqual(['1', '1', '1'])
  })

  it('用例15：数量列未绑定 asset_purchase_number（绑定则 3 行会各显 3）', () => {
    const wrapper = mountDetails()
    const qtyColumn = wrapper
      .findAllComponents({ name: 'CommonListColumn' })
      .map((c) => c.props('column') as TableColumn)
      .find((c) => c.label === '实物数量')
    expect(qtyColumn).toBeDefined()
    expect(qtyColumn!.prop).toBe('physical_quantity')
    expect(qtyColumn!.prop).not.toBe('asset_purchase_number')
    expect(qtyColumn!.slotName).toBe('physical_quantity')
  })

  it('用例16：唯一记录码列存在且仅一列', () => {
    const wrapper = mountDetails()
    const labels = wrapper.findAll('.el-table-column').map((c) => c.attributes('data-label'))
    expect(labels.filter((l) => l === '唯一记录码')).toHaveLength(1)
  })

  it('用例16：新增单价列来自 asset_purchase_price', () => {
    // [BF-237 口径①] permissionState.isAdmin 默认 true（system_admin 视角）——单价列可见。
    // 非授权角色缺席断言见下方「单价列按角色过滤」用例。
    const wrapper = mountDetails()
    const labels = wrapper.findAll('.el-table-column').map((c) => c.attributes('data-label'))
    expect(labels).toContain('单价')
    const priceColumn = wrapper
      .findAll('.el-table-column')
      .find((c) => c.attributes('data-label') === '单价')
    expect(priceColumn!.attributes('data-prop')).toBe('asset_purchase_price')
  })

  it('【BF-237 口径①】非 system_admin 单价列缺席（详情列按角色过滤）', () => {
    permissionState.isAdmin = false
    try {
      const wrapper = mountDetails()
      const labels = wrapper.findAll('.el-table-column').map((c) => c.attributes('data-label'))
      expect(labels).not.toContain('单价')
      const priceColumn = wrapper
        .findAll('.el-table-column')
        .find((c) => c.attributes('data-prop') === 'asset_purchase_price')
      expect(priceColumn).toBeUndefined()
    } finally {
      permissionState.isAdmin = true
    }
  })

  /**
   * 夹具回归（CT-4）：ROWS 必须携带 asset_current_status，否则真实 StatusTag 收到
   * undefined 并打出 `[StatusTag] Invalid status "undefined"`（降级显示原始值，不抛错）。
   * 断言因此落在 props 上，而非期待组件崩溃。
   */
  it('状态列 StatusTag 收到真值 status（防 Invalid status "undefined" 告警）', () => {
    const wrapper = mountDetails()
    const tags = wrapper.findAllComponents(StatusTag)
    expect(tags).toHaveLength(3)
    for (const tag of tags) {
      expect(typeof tag.props('status')).toBe('string')
      expect(tag.props('status')).toBeTruthy()
    }
    expect(tags[0].text()).toBe('在库')
  })

  // ===== BF 批 · 状态列缺值防御（CT-4 回归屏障，先红后绿）=====
  it('行缺 asset_current_status：平铺槽不实例化 StatusTag、渲染占位、零 Invalid status 告警', () => {
    activeRows = ROWS.map((r, i) =>
      i === 1 ? { ...r, asset_current_status: undefined as unknown as string } : r,
    )
    const wrapper = mountDetails()

    expect(wrapper.findAllComponents(StatusTag)).toHaveLength(2)
    expect(wrapper.findAll('.status-empty')).toHaveLength(1)
    expect(wrapper.findAll('.status-empty')[0].text()).toBe('—')
    expect(mockLogWarn).not.toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('Invalid status'),
    )
  })

  it('子行缺 asset_current_status：分组槽（$slots 透传语义）不实例化 StatusTag、零告警', () => {
    activeChildRows = [
      { ...ROWS[0], asset_code: 'G1' },
      { ...ROWS[1], asset_code: 'G2', asset_current_status: undefined as unknown as string },
    ]
    const wrapper = mountDetails({ enableGrouping: true })

    expect(wrapper.find('.grouped').exists()).toBe(true)
    expect(wrapper.findAllComponents(StatusTag)).toHaveLength(1)
    expect(wrapper.findAll('.status-empty')).toHaveLength(1)
    expect(wrapper.findAll('.status-empty')[0].text()).toBe('—')
    expect(mockLogWarn).not.toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('Invalid status'),
    )
  })

  // ===== 【B 批】筛选字段集接线 + 分组筛选映射 =====
  describe('B 批 · 搜索栏字段集接线', () => {
    it('缺省（平铺）：SearchBar 收到 useAssetListConfig 的 searchFields 引用', () => {
      const wrapper = mountDetails()
      const fields = wrapper.findComponent({ name: 'SearchBar' }).props('fields')
      expect(fields).toEqual([{ key: 'FLAT_SENTINEL' }])
    })

    it('enableGrouping=true：SearchBar 改绑 groupedSearchFields 引用', () => {
      const wrapper = mountDetails({ enableGrouping: true })
      const fields = wrapper.findComponent({ name: 'SearchBar' }).props('fields')
      expect(fields).toEqual([{ key: 'GROUPED_SENTINEL' }])
      expect(fields).not.toEqual([{ key: 'FLAT_SENTINEL' }])
    })
  })

  describe('B 批 · 分组筛选映射 toGroupedFilters', () => {
    /** 9 个非组键 + 唯一改名键，覆盖 GROUPED_FILTER_KEY_MAP 的全部入口 */
    const NINE_KEYS = {
      asset_code: 'ZC001',
      asset_name: '笔记本',
      asset_brand: '联想',
      asset_specification: 'X1',
      asset_current_status: 'in_store',
      asset_contract_name: '框架合同',
      asset_type_category: 'AT_W2',
      asset_type_recordcode: 'ASSETTYPE-001',
      asset_storage_recordcode: 'STORAGE-001',
    }

    it('9 键映射为分组端点参数（asset_contract → contract_code 唯一改名）', async () => {
      const wrapper = mountDetails({ enableGrouping: true })
      wrapper.findComponent({ name: 'SearchBar' }).vm.$emit('search', {
        ...NINE_KEYS,
        asset_contract: 'HT2024-001',
      })
      await wrapper.vm.$nextTick()

      expect(mockGroupedSearch).toHaveBeenCalledWith({
        asset_code: 'ZC001',
        asset_name: '笔记本',
        asset_brand: '联想',
        asset_specification: 'X1',
        asset_current_status: 'in_store',
        asset_contract_name: '框架合同',
        asset_type_category: 'AT_W2',
        asset_type_recordcode: 'ASSETTYPE-001',
        asset_storage_recordcode: 'STORAGE-001',
        contract_code: 'HT2024-001',
      })
      expect(mockSmartSearchWithParams).not.toHaveBeenCalled()
    })

    it('映射表外的键被丢弃（DRF 会静默忽略，导致筛选无声失效）', async () => {
      const wrapper = mountDetails({ enableGrouping: true })
      wrapper.findComponent({ name: 'SearchBar' }).vm.$emit('search', {
        keyword: '机',
        no_contract: 'true',
        group_key: 'X',
      })
      await wrapper.vm.$nextTick()

      expect(mockGroupedSearch).toHaveBeenCalledWith({})
    })

    it('空串/未填的键不入参（后端将空串视为未传，避免误过滤）', async () => {
      const wrapper = mountDetails({ enableGrouping: true })
      wrapper.findComponent({ name: 'SearchBar' }).vm.$emit('search', {
        asset_code: 'ZC001',
        asset_name: '',
        asset_brand: undefined,
      })
      await wrapper.vm.$nextTick()

      expect(mockGroupedSearch).toHaveBeenCalledWith({ asset_code: 'ZC001' })
    })

    it('分组 reset 调用 groupedTable.search() 无参，不走平铺 reset', async () => {
      const wrapper = mountDetails({ enableGrouping: true })
      wrapper.findComponent({ name: 'SearchBar' }).vm.$emit('reset')
      await wrapper.vm.$nextTick()

      expect(mockGroupedSearch).toHaveBeenCalledTimes(1)
      expect(mockGroupedSearch).toHaveBeenCalledWith()
      expect(mockSmartReset).not.toHaveBeenCalled()
    })

    it('平铺模式：参数原样交给平铺列表，不经过分组映射', async () => {
      const wrapper = mountDetails()
      const params = { asset_type_category: 'AT_W2' }
      wrapper.findComponent({ name: 'SearchBar' }).vm.$emit('search', params)
      await wrapper.vm.$nextTick()

      expect(mockSmartSearchWithParams).toHaveBeenCalledWith(params)
      expect(mockGroupedSearch).not.toHaveBeenCalled()
    })
  })

  // ===== BF-078 · 会话保存（需求3：返回状态恢复）=====
  describe('分组页会话保存与恢复（BF-078 需求3）', () => {
    it('分组模式离开：筛选留存 + captureSession 并入快照，恢复旗置位', async () => {
      const wrapper = mountDetails({ enableGrouping: true })
      wrapper.findComponent({ name: 'SearchBar' }).vm.$emit('search', {
        asset_current_status: 'in_store',
      })
      await wrapper.vm.$nextTick()
      mockCaptureSession.mockReturnValue({
        page: 3,
        expandedKeys: ['G1'],
        childPages: { G1: 2 },
        selectedCodes: ['ZC001'],
        scrollTop: 50,
      })

      expect(mockLeaveHooks.cb).toBeTypeOf('function')
      mockLeaveHooks.cb!()

      const store = useGroupedAssetSession(pinia)
      expect(store.pendingRestore).toBe(true)
      expect(store.snapshot).toEqual({
        filters: { asset_current_status: 'in_store' },
        page: 3,
        expandedKeys: ['G1'],
        childPages: { G1: 2 },
        selectedCodes: ['ZC001'],
        scrollTop: 50,
      })
    })

    it('平铺模式离开：钩子直接跳过，不写会话', () => {
      mountDetails()
      expect(mockLeaveHooks.cb).toBeTypeOf('function')
      mockLeaveHooks.cb!()

      const store = useGroupedAssetSession(pinia)
      expect(store.pendingRestore).toBe(false)
      expect(store.snapshot).toBeNull()
      expect(mockCaptureSession).not.toHaveBeenCalled()
    })

    it('setup 期水合：store 有待恢复旗时向子表传 initialSnapshot 并立即摘旗', async () => {
      const store = useGroupedAssetSession(pinia)
      store.save({
        filters: { asset_code: 'ZC001' },
        page: 2,
        expandedKeys: ['G1'],
        childPages: {},
        selectedCodes: [],
        scrollTop: 0,
      })

      const wrapper = mountDetails({ enableGrouping: true })
      const grouped = wrapper.findComponent({ name: 'GroupedAssetTable' })
      expect(grouped.props('initialSnapshot')).toMatchObject({ page: 2, expandedKeys: ['G1'] })
      expect(store.pendingRestore).toBe(false)
    })

    it('无恢复旗：向子表传 null，走常规首载 search', async () => {
      const wrapper = mountDetails({ enableGrouping: true })
      const grouped = wrapper.findComponent({ name: 'GroupedAssetTable' })
      expect(grouped.props('initialSnapshot')).toBeNull()
    })

    it('平铺挂载（enableGrouping=false）遇恢复旗：不消费、不摘旗（分组→表单直跳）', () => {
      const store = useGroupedAssetSession(pinia)
      store.save({
        filters: { asset_code: 'ZC001' },
        page: 2,
        expandedKeys: ['G1'],
        childPages: {},
        selectedCodes: [],
        scrollTop: 0,
      })
      // 分组→表单直跳：新实例以平铺模式挂载（GAT 不渲染），快照无人可交
      mountDetails()
      expect(store.pendingRestore).toBe(true)
      expect(store.snapshot).toMatchObject({ page: 2, expandedKeys: ['G1'] })
    })

    // ===== AC-67j 补强：SearchBar 输入框恢复（与 GAT 数据恢复并列）=====
    it('有快照：SearchBar 收到反向映射后的 initialValues，GAT 仍收 initialSnapshot', () => {
      const store = useGroupedAssetSession(pinia)
      store.save({
        filters: { asset_name: '显示器', contract_code: 'HT1' },
        page: 1,
        expandedKeys: [],
        childPages: {},
        selectedCodes: [],
        scrollTop: 0,
      })

      const wrapper = mountDetails({ enableGrouping: true })
      expect(wrapper.findComponent({ name: 'SearchBar' }).props('initialValues')).toEqual({
        asset_name: '显示器',
        asset_contract: 'HT1',
      })
      expect(
        wrapper.findComponent({ name: 'GroupedAssetTable' }).props('initialSnapshot'),
      ).toMatchObject({
        filters: { asset_name: '显示器', contract_code: 'HT1' },
      })
    })

    it('无快照 / 平铺模式：initialValues 为 null', () => {
      expect(
        mountDetails({ enableGrouping: true })
          .findComponent({ name: 'SearchBar' })
          .props('initialValues'),
      ).toBeNull()
      const store = useGroupedAssetSession(pinia)
      store.save({
        filters: { asset_name: '显示器' },
        page: 1,
        expandedKeys: [],
        childPages: {},
        selectedCodes: [],
        scrollTop: 0,
      })
      expect(mountDetails().findComponent({ name: 'SearchBar' }).props('initialValues')).toBeNull()
    })

    it('双程往返：恢复后再次离开仍保留筛选（lastGroupedFilters 由快照继承）', async () => {
      const store = useGroupedAssetSession(pinia)
      store.save({
        filters: { asset_name: '显示器', contract_code: 'HT1' },
        page: 1,
        expandedKeys: ['G1'],
        childPages: {},
        selectedCodes: [],
        scrollTop: 0,
      })
      mockCaptureSession.mockReturnValue({
        page: 1,
        expandedKeys: ['G1'],
        childPages: {},
        selectedCodes: [],
        scrollTop: 0,
      })

      const first = mountDetails({ enableGrouping: true })
      expect(first.findComponent({ name: 'SearchBar' }).props('initialValues')).toEqual({
        asset_name: '显示器',
        asset_contract: 'HT1',
      })
      expect(
        first.findComponent({ name: 'GroupedAssetTable' }).props('initialSnapshot'),
      ).toMatchObject({
        filters: { asset_name: '显示器', contract_code: 'HT1' },
      })

      expect(mockLeaveHooks.cb).toBeTypeOf('function')
      mockLeaveHooks.cb!()
      expect(store.snapshot?.filters).toEqual({ asset_name: '显示器', contract_code: 'HT1' })

      const second = mountDetails({ enableGrouping: true })
      expect(second.findComponent({ name: 'SearchBar' }).props('initialValues')).toEqual({
        asset_name: '显示器',
        asset_contract: 'HT1',
      })
      expect(
        second.findComponent({ name: 'GroupedAssetTable' }).props('initialSnapshot'),
      ).toMatchObject({
        filters: { asset_name: '显示器', contract_code: 'HT1' },
      })
    })
  })

  describe('M-FE-02 批删连点防护（平铺双击 + 分组双击）', () => {
    /** 批删按钮受 canOperateAsset 门禁（v-if），置 asset_admin 角色使其渲染。
     *  [BF-237] usePermission mock 现读 permissionState.canOperateAsset（不再读 pinia 角色），
     *  故此处联动置 true；userRole 赋值保留无害（authStore 状态仍对齐角色语义）。 */
    const grantAssetRole = () => {
      const auth = useAuthStore(pinia)
      auth.userRole = 'asset_admin'
      permissionState.canOperateAsset = true
      return () => {
        auth.userRole = ''
        permissionState.canOperateAsset = false
      }
    }

    it('平铺连点两次：confirm 与 removeBatch 各仅 1 次（取键 asset_code）', async () => {
      const revoke = grantAssetRole()
      try {
        activeSelectedRows = [ROWS[0], ROWS[1]]
        let resolveConfirm!: () => void
        mockConfirm.mockReturnValueOnce(
          new Promise<void>((resolve) => {
            resolveConfirm = resolve
          }),
        )

        const wrapper = mountDetails()
        const button = wrapper.findAll('button').find((b) => b.text().includes('批量删除'))
        expect(button).toBeDefined()

        await button!.trigger('click')
        await button!.trigger('click')
        expect(mockConfirm).toHaveBeenCalledTimes(1)

        resolveConfirm()
        await vi.waitFor(() => expect(mockRemoveBatch).toHaveBeenCalledTimes(1))
        // 【双约定】取键 asset_code 而非 recordcode
        expect(mockRemoveBatch).toHaveBeenCalledWith(['ZC001', 'ZC002'])
      } finally {
        revoke()
      }
    })

    it('分组连点两次：confirm 与 removeBatch 各仅 1 次（cancel+close 双取消值路径共享守卫）', async () => {
      let resolveConfirm!: () => void
      mockConfirm.mockReturnValueOnce(
        new Promise<void>((resolve) => {
          resolveConfirm = resolve
        }),
      )

      const wrapper = mountDetails({ enableGrouping: true })
      const grouped = wrapper.findComponent({ name: 'GroupedAssetTable' })
      const groupRow = {
        asset_name: '笔记本',
        asset_count: 2,
        asset_codes: ['ZC001', 'ZC002'],
      }

      grouped.vm.$emit('deleteGroup', groupRow)
      await Promise.resolve()
      grouped.vm.$emit('deleteGroup', groupRow)
      expect(mockConfirm).toHaveBeenCalledTimes(1)

      resolveConfirm()
      await vi.waitFor(() => expect(mockRemoveBatch).toHaveBeenCalledTimes(1))
      expect(mockRemoveBatch).toHaveBeenCalledWith(['ZC001', 'ZC002'])
      // 分组成功提示语义逐字保留
      expect(mockElMessage.success).toHaveBeenCalledWith('删除成功')
    })
  })

  // ===== 空壳闪烁修复（P0-1）=====
  describe('子路由激活：背景列表隐藏 + 停止自动加载', () => {
    it('子路由激活时 autoLoad=false，SearchBar 与平铺列表 v-show 隐藏', async () => {
      activeMatched = [
        { name: 'MainViews' },
        { name: 'AssetDetails' },
        { name: 'AssetContentDetails' },
        { name: 'AssetForm' },
      ]
      const wrapper = mountDetails()
      await wrapper.vm.$nextTick()

      const smart = wrapper.findComponent({ name: 'SmartListContainer' })
      expect(smart.attributes('auto-load')).toBe('false')
      // v-show 作用在单根组件上：display:none
      expect(wrapper.find('.search-bar').attributes('style')).toContain('display: none')
      expect(smart.attributes('style')).toContain('display: none')
    })

    it('非子路由时 autoLoad=true 且背景列表可见', () => {
      const wrapper = mountDetails()
      const smart = wrapper.findComponent({ name: 'SmartListContainer' })
      expect(smart.attributes('auto-load')).toBe('true')
      expect(smart.attributes('style') ?? '').not.toContain('display: none')
    })
  })

  // ===== handoff 播种门控（P0-2 前置）=====
  describe('详情/编辑跳转交接门控', () => {
    it('分组模式 childDetail/childEdit 播种，平铺模式不播种', async () => {
      const grouped = mountDetails({ enableGrouping: true })
      const table = grouped.findComponent({ name: 'GroupedAssetTable' })
      const row = ROWS[0]

      table.vm.$emit('childDetail', row)
      table.vm.$emit('childEdit', row)
      await wrapperTick(grouped)

      expect(mockHandoff.seed).toHaveBeenCalledTimes(2)
      expect(mockHandoff.seed).toHaveBeenNthCalledWith(1, row)
      expect(mockRouterPush).toHaveBeenCalledWith({
        name: 'BasicAssetDetails',
        query: { code: 'RC-1' },
      })
      expect(mockRouterPush).toHaveBeenCalledWith({
        name: 'AssetForm',
        query: { code: 'RC-1' },
      })
    })

    it('平铺模式 CommonList edit 不播种（行字段不完整）', async () => {
      grantRoleForEdit()
      const wrapper = mountDetails()
      const editButton = wrapper.findAll('button').find((b) => b.text() === '编辑')
      expect(editButton).toBeDefined()
      await editButton!.trigger('click')
      await wrapperTick(wrapper)

      expect(mockHandoff.seed).not.toHaveBeenCalled()
      expect(mockRouterPush).toHaveBeenCalled()
    })
  })
})

/** 授予 asset_admin 角色，使平铺 CommonList 的编辑按钮渲染。
 *  [BF-237] usePermission mock 现读 permissionState.canOperateAsset，故联动置 true。 */
function grantRoleForEdit(): void {
  useAuthStore(pinia).userRole = 'asset_admin'
  permissionState.canOperateAsset = true
}

/** 等待 Vue 更新队列（避免各用例重复 import nextTick） */
async function wrapperTick(wrapper: { vm: { $nextTick: () => Promise<void> } }): Promise<void> {
  await wrapper.vm.$nextTick()
}

// ===== [第6批 G-④/A-68] AssetListCell 单源收口：分组槽等价 + 源码锁 =====

/**
 * 分组桩扩展为四插槽全转发（原仅 asset_current_status）：使类型/合同/数量 kind
 * 在分组路径（GAT $slots 透传语义）下真实求值，与平铺路径做四类单元格等价断言。
 */
const GroupedAssetTableStubAllSlots = {
  name: 'GroupedAssetTable',
  props: ['detailColumns', 'initialSnapshot'],
  methods: {
    search: mockGroupedSearch,
    refresh: mockGroupedRefresh,
    captureSession: mockCaptureSession,
  },
  computed: {
    childRows(): AssetDetail[] {
      return activeChildRows
    },
  },
  template: `<div class="grouped">
    <div v-for="(row, i) in childRows" :key="i" class="grouped-child-row">
      <slot name="asset_current_status" :row="row" />
      <slot name="asset_type_name" :row="row" />
      <slot name="contract_code" :row="row" />
      <slot name="physical_quantity" />
    </div>
  </div>`,
}

describe('AssetContentDetails · AssetListCell 单源收口（G-④）', () => {
  /** 以四插槽全转发桩替换分组桩（仅本 describe 内生效） */
  const mountGroupedAllSlots = () =>
    mount(AssetContentDetails, {
      props: { enableGrouping: true },
      global: {
        ...globalMount,
        plugins: [rowProvider, pinia],
        stubs: { ...globalMount.stubs, GroupedAssetTable: GroupedAssetTableStubAllSlots },
      },
    })

  it('分组路径：四 kind 单元格经 AssetListCell 渲染（状态/分类/合同/数量）', () => {
    activeChildRows = [
      {
        ...ROWS[0],
        asset_type_name: '笔记本电脑',
        contract_code: { contract_code: 'HT-001' },
      },
    ] as AssetDetail[]
    const wrapper = mountGroupedAllSlots()
    const row = wrapper.find('.grouped-child-row')

    // status：真值 → StatusTag 实例化（在库）
    expect(row.findAllComponents(StatusTag)).toHaveLength(1)
    expect(row.text()).toContain('在库')
    // type：AssetTypeTag 渲染分类名
    expect(row.text()).toContain('笔记本电脑')
    // contract：对象形态取 contract_code 字段
    expect(row.text()).toContain('HT-001')
    // quantity：常数 1（【D-2】）
    expect(row.findAll('span').some((s) => s.text() === '1')).toBe(true)
  })

  it('分组路径：缺状态行渲染 — 占位且零 Invalid status 告警（v-if 语义保留）', () => {
    activeChildRows = [
      { ...ROWS[1], asset_code: 'G9', asset_current_status: undefined as unknown as string },
    ] as AssetDetail[]
    const wrapper = mountGroupedAllSlots()
    const row = wrapper.find('.grouped-child-row')

    expect(row.findAllComponents(StatusTag)).toHaveLength(0)
    expect(row.find('.status-empty').exists()).toBe(true)
    expect(row.find('.status-empty').text()).toBe('—')
    expect(mockLogWarn).not.toHaveBeenCalledWith(
      expect.any(String),
      expect.stringContaining('Invalid status'),
    )
  })

  it('两路径四类单元格等价：同夹具下平铺与分组渲染文本一致（数量恒 1）', () => {
    const flatRow = { ...ROWS[0], asset_type_name: '笔记本电脑', contract_code: 'HT-FLAT' }
    activeRows = [flatRow] as AssetDetail[]
    activeChildRows = [{ ...flatRow, asset_code: 'ZC001' }] as AssetDetail[]

    const flat = mountDetails()
    const grouped = mountGroupedAllSlots()

    // 平铺：状态/分类/合同/数量四单元格
    expect(flat.findAllComponents(StatusTag)).toHaveLength(1)
    expect(flat.text()).toContain('笔记本电脑')
    expect(flat.text()).toContain('HT-FLAT')
    expect(flat.findAll('.status-empty')).toHaveLength(0)

    // 分组：同夹具同文本（单源等价）
    const row = grouped.find('.grouped-child-row')
    expect(row.findAllComponents(StatusTag)).toHaveLength(1)
    expect(row.text()).toContain('笔记本电脑')
    expect(row.text()).toContain('HT-FLAT')
    expect(row.text()).toContain('1')
  })

  it('源码锁：AssetContentDetails 内 <AssetListCell 恰 8 次（两分支各 4），内联 StatusTag/AssetTypeTag/getContractCode 各 0 次', () => {
    const src = readFileSync(
      join(dirname(expect.getState().testPath ?? ''), '..', 'AssetContentDetails.vue'),
      'utf8',
    )
    // 模板内 <AssetListCell 使用恰 8 次（分组 4 + 平铺 4；import 行不带 < 前缀不计）
    const cellUses = src.match(/<AssetListCell\b/g) ?? []
    expect(cellUses).toHaveLength(8)
    // 内联渲染元素清零（标签形态锁；注释中的迁移说明提及符号名不计——
    // 正则锚定代码形态：模板标签 < / 函数调用 ( / const 声明）
    expect(src).not.toMatch(/<StatusTag\b/)
    expect(src).not.toMatch(/<AssetTypeTag\b/)
    expect(src).not.toMatch(/getContractCode\s*\(/)
    expect(src).not.toMatch(/const\s+getContractCode/)
  })
})
