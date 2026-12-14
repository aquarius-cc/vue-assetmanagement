/** [批次4 S10/M-14] NotificationList 四场景交互测试（分页/搜索/空态/重置）
 *
 * 页面数据层已切换 usePagedList 薄适配层（store.fetchNotifications void 返回经
 * 适配为 { results, count }，store 签名零改动）。本套件锁定四场景契约。
 * el-* 显式 stub（RoleManage 同款）：el-table-column stub 不渲染行作用域插槽——
 * 真实 el-table 空数据不渲染行插槽，stub 须同行为，否则 #default="{ row }" 无参解构报错。
 * 分页例外 [S1/G-①]：真实 CommonPagination + ElPagination（global.components 显式注册，
 * 本仓 vitest 无 auto-import）；去 shallow + loading 指令注册；「分页」用例为修复前必红屏障。
 */
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { createPinia, setActivePinia } from 'pinia'
import { ElPagination } from 'element-plus'

const mockStore = vi.hoisted(() => ({
  notifications: [] as unknown[],
  pagination: { page: 1, page_size: 20, total: 0 },
  loading: false,
  fetchNotifications: vi.fn(),
  markRead: vi.fn(),
  markAllRead: vi.fn(),
}))

vi.mock('@/stores', () => ({
  useNotificationStore: () => mockStore,
}))
// [S1/G-①] 部分 mock：真实 ElPagination 必须是真实现（importActual 展开），仅覆写
// ElMessage——照 GroupedAssetTable.spec 的 importActual 先例
vi.mock('element-plus', async () => {
  const actual = await vi.importActual<typeof import('element-plus')>('element-plus')
  return { ...actual, ElMessage: { error: vi.fn(), success: vi.fn(), warning: vi.fn() } }
})
vi.mock('@/utils/navigation', () => ({ safeNavigate: vi.fn() }))
vi.mock('@/utils/Format', () => ({ formatDateTimeFull: vi.fn(() => '2026-01-01 00:00:00') }))

import NotificationList from '../NotificationList.vue'
// [P6-1] 单向绑定静态锁：分页器必须 :page 单向绑定，v-model:page 会先写回 ref
// 致 changePage 等值守卫命中、请求不发出（照 GroupedAssetTable.spec 的 ?raw 先例）
import nlSource from '../NotificationList.vue?raw'

const stubs = {
  // [BF-225/Step 2] 补例 6：el-table 按 :data 逐行渲染并下发 row 作用域插槽，
  // 使 el-table-column 的 #default="{ row }"（状态 tag）真实求值；
  // row-click 透传以触发 handleMarkRead（点击已读 tag 变化链路）。
  'el-table': {
    props: ['data'],
    emits: ['row-click'],
    template:
      '<div class="el-table"><div v-for="row in data" :key="row.id" class="trow" @click="$emit(\'row-click\', row)"><slot :row="row" /></div></div>',
  },
  'el-table-column': {
    name: 'ElTableColumn',
    props: ['prop', 'label', 'width', 'minWidth', 'align', 'fixed'],
    template: '<div class="tcol"><slot v-if="$slots.default" :row="{ is_read: false }" /></div>',
  },
  'el-card': { template: '<div class="el-card"><slot /></div>' },
  'el-form': { template: '<form class="el-form"><slot /></form>' },
  'el-form-item': { props: ['label'], template: '<div class="el-form-item"><slot /></div>' },
  'el-select': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template:
      '<select class="el-select" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><slot /></select>',
  },
  'el-option': {
    props: ['label', 'value'],
    template: '<option class="el-option" :value="value">{{ label }}</option>',
  },
  'el-input': {
    props: ['modelValue', 'placeholder'],
    emits: ['update:modelValue', 'clear'],
    // 复刻 EP 真实 clear 时序：先 emit update:modelValue '' 清空 v-model，再 emit('clear')
    // （真实 el-input 的 handleClear 先写空值；若只 emit clear，handleSearch 读到旧 keyword）
    template:
      '<input class="el-input" :placeholder="placeholder" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" @clear="$emit(\'update:modelValue\', \'\'); $emit(\'clear\')" />',
  },
  'el-button': {
    name: 'ElButton',
    props: ['type', 'link'],
    emits: ['click'],
    template: '<button class="el-button" @click="$emit(\'click\')"><slot /></button>',
  },
  // [S1/G-①] 分页不再 stub：真实 CommonPagination 进 DOM，其内真实 ElPagination 经
  // global.components 注册（无 auto-import 时 el-pagination 不可解析）
  'el-tag': { props: ['type', 'size', 'effect'], template: '<span class="el-tag"><slot /></span>' },
}

const makeItem = (id: number, is_read = false) => ({
  id,
  title: `通知-${id}`,
  message: `内容-${id}`,
  type: 'system',
  priority: 'low',
  is_read,
  created_at: '2026-01-01T00:00:00+08:00',
  related_url: null,
})

// [S1/G-①] 去 shallow（真实 CommonPagination 需渲染）；loading 指令随去 shallow 补注册
// （NotificationList.vue:206 v-loading，否则解析告警）
const mountPage = () =>
  mount(NotificationList, {
    global: { stubs, components: { ElPagination }, directives: { loading: {} } },
  })

describe('NotificationList 四场景（S10 薄适配层）', () => {
  beforeEach(() => {
    setActivePinia(createPinia())
    vi.clearAllMocks()
    mockStore.notifications = []
    mockStore.pagination = { page: 1, page_size: 20, total: 0 }
    mockStore.loading = false
    // [S12/B-32] fetchNotifications 现返回写回载荷（ADR-002）：默认 vi.fn() 返回
    // undefined → fetcher 判 !payload → skipWrite → 行/页码用例必红。必须补
    // mockImplementation 镜像真实载荷形状（闭包读 mockStore 属性，用例内赋值后可读到）
    mockStore.fetchNotifications.mockImplementation(async () => ({
      results: mockStore.notifications,
      count: mockStore.pagination.total,
    }))
  })

  it('搜索：查询按钮以筛选参数发起第 1 页请求', async () => {
    mockStore.pagination.total = 2
    mockStore.notifications = [makeItem(1), makeItem(2)]
    const wrapper = mountPage()
    await flushPromises()

    const keywordInput = wrapper
      .findAll('input')
      .find((i) => i.attributes('placeholder') === '标题/内容')
    await keywordInput!.setValue('资产')
    const queryBtn = wrapper.findAll('button').find((b) => b.text().includes('查询'))
    await queryBtn!.trigger('click')
    await flushPromises()

    expect(mockStore.fetchNotifications).toHaveBeenCalled()
    const lastCall = mockStore.fetchNotifications.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(lastCall.page).toBe(1)
    expect(lastCall.keyword).toBe('资产')
  })

  // [S1/G-①] 修复前必红：v-model:page 先经 update:page 写回（CommonPagination 代理）
  // 再 current-change → changePage 等值守卫必命中 → 请求永不发出；
  // 修复（:page 单向绑定）后绿。真实分页器，不 stub。
  it('分页：点第 2 页发出 page=2 请求（真实分页器）', async () => {
    mockStore.pagination.total = 25
    mockStore.notifications = [makeItem(21)]
    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('.el-pagination').exists()).toBe(true)
    mockStore.fetchNotifications.mockClear()

    const page2 = wrapper.findAll('.el-pager li').find((li) => li.text() === '2')
    expect(page2, 'total=25/page_size=20 应渲染页码 2').toBeDefined()
    await page2!.trigger('click')
    await flushPromises()

    expect(mockStore.fetchNotifications).toHaveBeenCalledWith(expect.objectContaining({ page: 2 }))
  })

  it('空态：空结果时 el-table 常驻且不抛错', async () => {
    const wrapper = mountPage()
    await flushPromises()
    expect(wrapper.find('.el-table').exists()).toBe(true)
    expect(mockStore.fetchNotifications).toHaveBeenCalledTimes(1)
    expect(mockStore.fetchNotifications.mock.calls[0][0].page).toBe(1)
  })

  it('重置：清空全部筛选并回第 1 页', async () => {
    mockStore.pagination.total = 3
    mockStore.notifications = [makeItem(1), makeItem(2), makeItem(3)]
    const wrapper = mountPage()
    await flushPromises()

    // 先带筛选搜索
    const typeSelect = wrapper.findAll('select').at(0)
    await typeSelect!.setValue('approval')
    const queryBtn = wrapper.findAll('button').find((b) => b.text().includes('查询'))
    await queryBtn!.trigger('click')
    await flushPromises()
    expect(mockStore.fetchNotifications.mock.calls.at(-1)?.[0].notification_type).toBe('approval')

    // 重置：筛选清空 + 回第 1 页
    const resetBtn = wrapper.findAll('button').find((b) => b.text().includes('重置'))
    await resetBtn!.trigger('click')
    await flushPromises()

    const lastCall = mockStore.fetchNotifications.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(lastCall.page).toBe(1)
    expect(lastCall.notification_type).toBeUndefined()
  })

  // [BF-225/Step 2] 补例 6：点击未读行 → markRead 调用（P4/M4 标记已读链路）；
  // 已读行再点击不重复调用。el-table stub 经 row-click 透传触发 handleMarkRead。
  it('点击未读行触发 markRead；已读行不重复调用', async () => {
    mockStore.pagination.total = 2
    mockStore.notifications = [makeItem(1, false), makeItem(2, true)]
    const wrapper = mountPage()
    await flushPromises()

    const rows = wrapper.findAll('.trow')
    expect(rows).toHaveLength(2)

    // 点击未读行（id=1）→ markRead(1)
    await rows[0].trigger('click')
    await flushPromises()
    expect(mockStore.markRead).toHaveBeenCalledWith(1)

    // 点击已读行（id=2）→ 不重复调用（handleMarkRead 的 !row.is_read 守卫）
    mockStore.markRead.mockClear()
    await rows[1].trigger('click')
    await flushPromises()
    expect(mockStore.markRead).not.toHaveBeenCalled()
  })

  // [P6-1] 同页关键词清空（S4 修复回归锚）：el-input @clear 先清 v-model 再 emit
  // → handleSearch 时 filters.keyword 已为空 → search() 不带旧词且回第 1 页。
  // 断言末次请求 page===1 且无 keyword（stub el-input 复刻 EP 真实 clear 时序）。
  it('清空关键词：@clear 后请求回第 1 页且不带旧 keyword', async () => {
    mockStore.pagination.total = 2
    mockStore.notifications = [makeItem(1), makeItem(2)]
    const wrapper = mountPage()
    await flushPromises()

    const keywordInput = wrapper
      .findAll('input')
      .find((i) => i.attributes('placeholder') === '标题/内容')
    await keywordInput!.setValue('资产')
    await keywordInput!.trigger('clear')
    await flushPromises()

    const lastCall = mockStore.fetchNotifications.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(lastCall.page).toBe(1)
    expect(lastCall.keyword).toBeUndefined()
  })

  // [P6-1] 单向绑定静态锁：分页器必须 :page 单向绑定（S1 修复锚）。
  // 负断言不可用：:page="currentPage" 是 v-model:page-size="pageSize" 的子串，
  // 且源码注释（S1/G-①）本身含 v-model:page 字样——行为锁（「点第 2 页发出 page=2」）
  // 已覆盖 v-model 回潮致守卫命中的必红路径，此处仅锁正向绑定形态在场。
  it('静态锁：:page="currentPage" 单向绑定在场', () => {
    expect(nlSource).toContain(':page="currentPage"')
  })

  // [S12/B-32] skipWrite 映射（ADR-002 边界③）：store.fetchNotifications 过期返回
  // null → fetcher 映射 skipWrite → usePagedList 跳过写回，表格保留旧数据不写空。
  // mockResolvedValueOnce(null) 仅覆盖首调用，其后回落 beforeEach 的 mockImplementation。
  it('skipWrite：store 过期返回 null 时表格保留旧数据不写空', async () => {
    mockStore.pagination.total = 2
    mockStore.notifications = [makeItem(1), makeItem(2)]
    const wrapper = mountPage()
    await flushPromises()

    // 基线：旧数据已渲染
    expect(wrapper.findAll('.trow')).toHaveLength(2)

    // 抢占：新请求推进 seq 使在途旧请求过期 → store 返回 null → skipWrite 不写回
    mockStore.fetchNotifications.mockResolvedValueOnce(null)
    const typeSelect = wrapper.findAll('select').at(0)
    await typeSelect!.setValue('approval')
    const queryBtn = wrapper.findAll('button').find((b) => b.text().includes('查询'))
    await queryBtn!.trigger('click')
    await flushPromises()

    expect(mockStore.fetchNotifications).toHaveBeenCalled()
    // skipWrite 生效：表格仍为旧 2 行，未被空结果覆盖
    expect(wrapper.findAll('.trow')).toHaveLength(2)
  })
})
