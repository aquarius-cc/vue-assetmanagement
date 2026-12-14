/**
 * GroupedAssetChildTable 回归用例（CT-4 回归屏障）
 *
 * 子表必须钉 max-height="500"：否则 EP 根为 fit-content（table.scss:15），
 * 展开区内子表的横向滚动条锚定在长内容最底端（埋底），与列表页同型问题。
 * 取数值型而非百分比：style-helper.mjs:192 的数值路径无 wrap 参照系扣减缺陷
 * （百分比会走 :193 的 calc 路径产生双重扣减死带），且分页条 .child-pager
 * 作为兄弟节点自然下流，不受 D-1 型溢出影响。
 */
import { readFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { mount } from '@vue/test-utils'
import { defineComponent, h, ref } from 'vue'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import GroupedAssetChildTable from '../GroupedAssetChildTable.vue'
import type { TableColumn } from '@/types/list'
import type { AssetDetail } from '@/types/asset'
import { useContainerWidth } from '@/composables/useContainerWidth'

const ElTableStub = {
  name: 'ElTable',
  props: ['data', 'rowKey', 'loading', 'maxHeight', 'size', 'border', 'fit'],
  methods: {
    // [第6批 Step 4] 差集用例需断言调用次数/参数：模块级 vi.fn 供各挂载共享引用，
    // beforeEach 清空调用防跨用例累积（既有 13 例不断言其调用，不受影响）
    toggleRowSelection: vi.fn(),
    toggleAllSelection: vi.fn(),
    clearSelection: vi.fn(),
  },
  template: '<div class="el-table"><slot /></div>',
}

const globalMount = {
  directives: { loading: {} },
  stubs: {
    'el-table': ElTableStub,
    'el-table-column': {
      name: 'ElTableColumn',
      props: ['prop', 'label', 'showOverflowTooltip', 'fixed', 'type', 'width', 'minWidth'],
      template: '<div class="el-table-column" />',
    },
    'el-pagination': {
      name: 'ElPagination',
      props: ['disabled'],
      template: '<div class="el-pagination" />',
    },
    'el-button': { name: 'ElButton', template: '<button><slot /></button>' },
  },
}

const COLUMNS: TableColumn[] = [{ prop: 'asset_code', label: '编码', width: 180 }]
const ROWS = [
  { recordcode: 'RC-1', asset_code: 'ZC001' },
  { recordcode: 'RC-2', asset_code: 'ZC002' },
] as AssetDetail[]

const mountChild = (options: Record<string, unknown> = {}) =>
  mount(GroupedAssetChildTable, {
    props: {
      rows: ROWS,
      columns: COLUMNS,
      groupIndex: 1,
      total: 3,
      currentPage: 1,
      ...(options.props as object),
    },
    global: globalMount,
  })

describe('GroupedAssetChildTable · 高度约束回归（CT-4）', () => {
  it('子表钉 max-height="500"（数值路径，横向条不埋底）', () => {
    const wrapper = mountChild()
    expect(wrapper.findComponent({ name: 'ElTable' }).props('maxHeight')).toBe('500')
  })

  it('分页条仅在 total > pageSize 时渲染（兄弟节点不被表格挤压）', () => {
    const withPager = mountChild({ props: { total: 120, pageSize: 20 } })
    expect(withPager.find('.child-pager').exists()).toBe(true)

    const withoutPager = mountChild({ props: { total: 3, pageSize: 20 } })
    expect(withoutPager.find('.child-pager').exists()).toBe(false)
  })

  it('分页条声明 size="small" 而非弃用布尔 small（EP 2.13.7 deprecation 告警防回潮，CT-4）', () => {
    const wrapper = mountChild({ props: { total: 120, pageSize: 20 } })
    const pager = wrapper.findComponent({ name: 'ElPagination' })
    expect(pager.exists()).toBe(true)
    expect(pager.attributes('size')).toBe('small')
    expect(pager.attributes('small')).toBeUndefined()
  })
})

describe('GroupedAssetChildTable · 分页 loading 禁点（BF-095/M-10）', () => {
  it('loading=true 时分页 disabled=true（防并发翻页竞态），空闲时恢复可点', () => {
    const loadingWrapper = mountChild({ props: { total: 120, pageSize: 20, loading: true } })
    expect(loadingWrapper.findComponent({ name: 'ElPagination' }).props('disabled')).toBe(true)

    const idleWrapper = mountChild({ props: { total: 120, pageSize: 20, loading: false } })
    expect(idleWrapper.findComponent({ name: 'ElPagination' }).props('disabled')).toBe(false)
  })
})

describe('GroupedAssetChildTable · 全列统一换行策略（CT-4 回归屏障，2026-10-09）', () => {
  it('数据列不设 show-overflow-tooltip——EP .cell 默认折行（break-word 兜底），防截断回潮', () => {
    const wrapper = mountChild()
    const dataCols = wrapper
      .findAllComponents({ name: 'ElTableColumn' })
      .filter((c) => c.props('prop') !== undefined)
    expect(dataCols.length).toBeGreaterThan(0)
    for (const col of dataCols) {
      expect(col.props('showOverflowTooltip')).toBeFalsy()
    }
  })
})

// ===== BF-083：左固定四列 + 极窄（<673px）全列回退 =====

/** 按识别键取列：结构列用 label/type，数据列用 prop */
const columnByKey = (wrapper: ReturnType<typeof mountChild>) => {
  const map = new Map<string, ReturnType<typeof wrapper.findAllComponents>[number]>()
  for (const col of wrapper.findAllComponents({ name: 'ElTableColumn' })) {
    const prop = col.props('prop') as string | undefined
    const label = col.props('label') as string | undefined
    const type = col.props('type') as string | undefined
    map.set(prop ?? label ?? type ?? '', col)
  }
  return map
}

describe('GroupedAssetChildTable · 左固定四列 + 极窄回退（BF-083）', () => {
  let resizeCallback: ResizeObserverCallback | null = null

  class FakeResizeObserver {
    constructor(callback: ResizeObserverCallback) {
      resizeCallback = callback
    }
    observe(): void {}
    unobserve(): void {}
    disconnect(): void {}
  }

  beforeEach(() => {
    resizeCallback = null
    vi.stubGlobal('ResizeObserver', FakeResizeObserver)
  })

  afterEach(() => {
    vi.unstubAllGlobals()
  })

  /** 模拟容器宽变化（RO 回调注入 contentRect.width） */
  const emitWidth = async (
    wrapper: ReturnType<typeof mountChild>,
    width: number,
  ): Promise<void> => {
    expect(resizeCallback, 'ResizeObserver 应在挂载时被构造并注册回调').not.toBeNull()
    resizeCallback?.(
      [{ contentRect: { width } } as unknown as ResizeObserverEntry],
      {} as ResizeObserver,
    )
    await wrapper.vm.$nextTick()
  }

  const BF83_COLUMNS: TableColumn[] = [
    { prop: 'recordcode', label: '唯一记录码', width: 150 },
    { prop: 'asset_code', label: '编码', width: 180 },
    { prop: 'asset_name', label: '名称', minWidth: 140 },
  ]

  it('常态（宽度未触发回退）：勾选/序号/唯一记录码/编码 fixed=left，操作 fixed=right', async () => {
    const wrapper = mountChild({ props: { columns: BF83_COLUMNS } })
    await wrapper.vm.$nextTick()
    const cols = columnByKey(wrapper)

    expect(cols.get('selection')?.props('fixed')).toBe('left')
    expect(cols.get('序号')?.props('fixed')).toBe('left')
    expect(cols.get('recordcode')?.props('fixed')).toBe('left')
    expect(cols.get('asset_code')?.props('fixed')).toBe('left')
    expect(cols.get('操作')?.props('fixed')).toBe('right')
    // 中间列不固定（名称/数量）
    expect(cols.get('asset_name')?.props('fixed')).toBeUndefined()
    expect(cols.get('数量')?.props('fixed')).toBeUndefined()
  })

  it('极窄 672px（< 673 阈值）：全列含操作一并解除固定——整表滑动', async () => {
    const wrapper = mountChild({ props: { columns: BF83_COLUMNS } })
    await emitWidth(wrapper, 672)
    const cols = columnByKey(wrapper)

    expect(cols.get('selection')?.props('fixed')).toBeUndefined()
    expect(cols.get('序号')?.props('fixed')).toBeUndefined()
    expect(cols.get('recordcode')?.props('fixed')).toBeUndefined()
    expect(cols.get('asset_code')?.props('fixed')).toBeUndefined()
    expect(cols.get('操作')?.props('fixed')).toBeUndefined()
  })

  it('边界 673px（= 阈值，数量列保底可见）：保持常态固定', async () => {
    const wrapper = mountChild({ props: { columns: BF83_COLUMNS } })
    await emitWidth(wrapper, 673)
    const cols = columnByKey(wrapper)

    expect(cols.get('selection')?.props('fixed')).toBe('left')
    expect(cols.get('recordcode')?.props('fixed')).toBe('left')
    expect(cols.get('asset_code')?.props('fixed')).toBe('left')
    expect(cols.get('操作')?.props('fixed')).toBe('right')
  })
})

describe('GroupedAssetChildTable · 固定格不透底源码锁（BF-083 透底修复）', () => {
  const specPath = expect.getState().testPath ?? ''
  const src = readFileSync(join(dirname(specPath), '..', 'GroupedAssetChildTable.vue'), 'utf8')

  it('行底色禁回 transparent——EP 固定格 background:inherit 取自 tr，透底即横滚重影', () => {
    expect(src).not.toMatch(/\.el-table__row\)\s*\{[^}]*background:\s*transparent/)
  })

  it('表头禁回 transparent 且 font-weight:600 保留', () => {
    expect(src).not.toMatch(/\.el-table__header th\)[^}]*background:\s*transparent/)
    expect(src).toMatch(/\.el-table__header th\)[^}]*font-weight:\s*600/)
  })
})

// ======================== useContainerWidth（OP-07 并入锚，两消费方共用判据源） ========================
describe('useContainerWidth', () => {
  let roCallback: ResizeObserverCallback | null = null
  let observeSpy: ReturnType<typeof vi.fn> | null = null
  let disconnectSpy: ReturnType<typeof vi.fn> | null = null

  class FakeRO {
    constructor(callback: ResizeObserverCallback) {
      roCallback = callback
      observeSpy = vi.fn()
      disconnectSpy = vi.fn()
    }
    observe(el: Element): void {
      observeSpy?.(el)
    }
    unobserve(): void {}
    disconnect(): void {
      disconnectSpy?.()
    }
  }

  const mountProbe = () => {
    const Probe = defineComponent({
      setup() {
        const el = ref<HTMLElement | null>(null)
        const { containerWidth } = useContainerWidth(el)
        return () => h('div', { ref: el, 'data-width': String(containerWidth.value) }, 'probe')
      },
    })
    return mount(Probe)
  }

  afterEach(() => {
    vi.unstubAllGlobals()
    roCallback = null
    observeSpy = null
    disconnectSpy = null
  })

  it('RO 缺失（jsdom）时保持初始 +∞ 判定', () => {
    const wrapper = mountProbe()
    expect(wrapper.find('[data-width]').attributes('data-width')).toBe('Infinity')
  })

  it('RO 存在：observe 目标元素，回调注入 contentRect.width 驱动降级判据', async () => {
    vi.stubGlobal('ResizeObserver', FakeRO)
    const wrapper = mountProbe()
    expect(observeSpy, '挂载即注册观察').not.toHaveBeenCalledWith(null as unknown as Element)
    expect(observeSpy).toHaveBeenCalledTimes(1)
    roCallback?.(
      [{ contentRect: { width: 640 } } as unknown as ResizeObserverEntry],
      {} as ResizeObserver,
    )
    await wrapper.vm.$nextTick()
    expect(wrapper.find('[data-width]').attributes('data-width')).toBe('640')
  })

  it('unmount 触发 disconnect 清理观察器', () => {
    vi.stubGlobal('ResizeObserver', FakeRO)
    const wrapper = mountProbe()
    wrapper.unmount()
    expect(disconnectSpy).toHaveBeenCalled()
  })
})

// ===== [第6批 性能③] 受控勾选差集同步（utils/tableSelection 单源，A-69） =====
// 桩 toggleRowSelection/clearSelection 为模块级 vi.fn（本文件既有模式），跨挂载共享
// 引用——each 用例先 mockClear 隔离调用计数；行键/参数断言以 mock.calls 为准
//（__sel 末态由 CommonList.selection.spec 的保状态桩覆盖，此处聚焦 GACT 拆 watch
// 后的触发源分流：'rows' 全量置位 vs 'keys' 对称差最小化）。

const ROWS2 = [{ recordcode: 'RC-3', asset_code: 'ZC003' }] as AssetDetail[]

// 确定性 flush：setTimeout 宏任务排空已排队的微任务链（watch 预刷新 → 组件内部
// await nextTick → syncTableSelection 同步体），再补双 nextTick 确保后续 tick 链
// 也排空。仅 $nextTick 双 tick 不足——onMounted 兜底同步在首个 flush 之后才完成
//（DIAG 实证：beliefSize=0 时 onMounted 执行，同步体在其后的微任务链中跑完）。
const flushTick = async (wrapper: ReturnType<typeof mountChild>) => {
  await new Promise((r) => setTimeout(r, 0))
  await wrapper.vm.$nextTick()
  await wrapper.vm.$nextTick()
}

describe('GroupedAssetChildTable · 受控勾选差集（性能③）', () => {
  // 隔离桩共享 vi.fn 的跨用例累积 + 首屏同步调用：挂载即触发 'rows'
  //（immediate watch setup 阶段 + onMounted 兜底双触发），故每例在 mount 前清空，
  // 确保计数只含用例自身的触发。
  const stubMethods = ElTableStub.methods
  const isolate = () => {
    stubMethods.toggleRowSelection.mockClear()
    stubMethods.clearSelection.mockClear()
  }

  beforeEach(isolate)

  it('单键增选恰 1 次调用：ZC001→ZC001,ZC002 仅新键 ZC002 置位', async () => {
    isolate()
    const wrapper = mountChild({ props: { selectedKeys: ['ZC001'] } })
    await flushTick(wrapper)
    const toggle = stubMethods.toggleRowSelection
    // 隔离首屏 'rows' 全量置位（immediate watch + onMounted 兜底）的调用：
    // 本用例聚焦 'keys' 触发源的差集行为，首屏计数非断言目标
    toggle.mockClear()

    await wrapper.setProps({ selectedKeys: ['ZC001', 'ZC002'] })
    await flushTick(wrapper)

    // 'keys' 触发源：ZC001 值未变零调用，仅 ZC002 新增置 true（原全量语义为 2 次）
    expect(toggle).toHaveBeenCalledTimes(1)
    const call = toggle.mock.calls[0]
    expect((call[0] as AssetDetail).asset_code).toBe('ZC002')
    expect(call[1]).toBe(true)
    expect(call[2]).toBe(true) // ignoreSelectable 恒 true
  })

  it('值不变（同内容新数组）零调用', async () => {
    isolate()
    const wrapper = mountChild({ props: { selectedKeys: ['ZC001'] } })
    await flushTick(wrapper)
    const toggle = stubMethods.toggleRowSelection
    toggle.mockClear() // 隔离首屏 'rows' 全量置位的调用

    // 新数组引用但内容相同 → deep watch 触发 'keys' → 对称差为空 → 零调用
    await wrapper.setProps({ selectedKeys: ['ZC001'] })
    await flushTick(wrapper)

    expect(toggle).not.toHaveBeenCalled()
  })

  it('rows 翻页替换走全量置位：新页各行按 selectedKeys 显式对齐', async () => {
    isolate()
    const wrapper = mountChild({ props: { selectedKeys: ['ZC003'] } })
    await flushTick(wrapper)
    const toggle = stubMethods.toggleRowSelection
    toggle.mockClear() // 隔离首屏全量置位的调用

    await wrapper.setProps({ rows: ROWS2 })
    await flushTick(wrapper)

    // 'rows' 触发源：新页全量显式置位（1 行在期望中 → true，不依赖差集推断）
    expect(toggle).toHaveBeenCalledTimes(1)
    const call = toggle.mock.calls[0]
    expect((call[0] as AssetDetail).asset_code).toBe('ZC003')
    expect(call[1]).toBe(true)
  })

  // ===== [P5-3] 空 asset_code 行哨兵统一（分触发源断言，终稿锁定） =====
  // keys：tableSelection applySymmetricDiff 空键 continue → 零 toggle，信念集不含该键；
  // rows：applyAllRows 逐行显式 toggleRowSelection(row, false, true) → 恰好 1 次强制取消。
  const ROWS_EMPTY_KEY = [
    { recordcode: 'RC-E1', asset_code: '' },
    { recordcode: 'RC-E2', asset_code: 'ZC009' },
  ] as AssetDetail[]

  it('P5-3 空 asset_code 行 · keys 触发源：零 toggle（applySymmetricDiff 空键 continue）', async () => {
    isolate()
    const wrapper = mountChild({ props: { rows: ROWS_EMPTY_KEY, selectedKeys: [] } })
    await flushTick(wrapper)
    const toggle = stubMethods.toggleRowSelection
    toggle.mockClear() // 隔离首屏 'rows' 全量置位（含空键行强制 false 的 1 次）

    // 新 selectedKeys 数组引用（内容仍空）→ 'keys' 触发源（去 deep 后浅 watch
    // 靠引用不等捕获——生产唯一调用方恒整体替换的契约面）
    await wrapper.setProps({ selectedKeys: [] })
    await flushTick(wrapper)

    // 空键行在 applySymmetricDiff 被 continue（空键跳过分支）→ 零 toggle
    expect(toggle).not.toHaveBeenCalled()
  })

  it('P5-3 空 asset_code 行 · rows 触发源：恰好 1 次强制 false（applyAllRows 显式置位）', async () => {
    isolate()
    const wrapper = mountChild({ props: { rows: ROWS_EMPTY_KEY, selectedKeys: [] } })
    await flushTick(wrapper)
    const toggle = stubMethods.toggleRowSelection
    toggle.mockClear() // 隔离首屏全量置位

    // 同内容新数组 → 'rows' 触发源（rows watch 去 deep 后靠引用不等捕获）
    await wrapper.setProps({ rows: [...ROWS_EMPTY_KEY] })
    await flushTick(wrapper)

    // applyAllRows 对每行显式置位：空键行 key===undefined → false（恰 1 次），
    // ZC009 行不在期望中 → 亦 false（共 2 次；空键行那条断言第二参 false/第三参 true）
    expect(toggle).toHaveBeenCalledTimes(2)
    const emptyKeyCall = toggle.mock.calls.find((c) => (c[0] as AssetDetail).asset_code === '')
    expect(emptyKeyCall).toBeDefined()
    expect(emptyKeyCall![1]).toBe(false) // 强制取消
    expect(emptyKeyCall![2]).toBe(true) // ignoreSelectable 恒 true
  })

  it('P5-3 同对象新数组恰一次 rows 同步（去 deep 后引用不等仍捕获）', async () => {
    isolate()
    const wrapper = mountChild({ props: { selectedKeys: ['ZC001'] } })
    await flushTick(wrapper)
    const toggle = stubMethods.toggleRowSelection
    toggle.mockClear()

    // 行对象同一、数组新引用 → rows watch（浅）触发一次 → 全量置位 2 行
    await wrapper.setProps({ rows: [...ROWS] })
    await flushTick(wrapper)

    expect(toggle).toHaveBeenCalledTimes(2) // ZC001 true + ZC002 false（全量显式）
  })

  it('P5-3 深层字段变更不额外同步（rows watch 去 deep 后不触发）', async () => {
    isolate()
    const wrapper = mountChild({ props: { rows: ROWS, selectedKeys: [] } })
    await flushTick(wrapper)
    const toggle = stubMethods.toggleRowSelection
    toggle.mockClear()

    // 就地改行内深层字段（同一数组引用、同一行对象引用）→ 两 watch 均不触发
    //（rows 去 deep：引用相等不回调；selectedKeys 未变）→ 零 toggle
    ;(ROWS[0] as Record<string, unknown>).asset_name = '深层改名'
    await flushTick(wrapper)

    expect(toggle).not.toHaveBeenCalled()
  })
})
