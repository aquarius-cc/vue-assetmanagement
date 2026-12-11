/**
 * [BF-225/Step 2] ContactsView 行为锚（P4/M6 状态透传并入）
 *
 * 锁定双通道参数面：关键词搜索走 getFuzzySearch 且携带 employee_status/department_code
 * （旧实现静默丢弃状态筛选 → 结果与筛选器不符）；无关键词走 getList 同样携带状态。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'

const h = vi.hoisted(() => ({
  userGetList: vi.fn(),
  userGetFuzzySearch: vi.fn(),
  getDepartmentTree: vi.fn(),
  debouncedCallbacks: [] as Array<() => void>,
}))

vi.mock('@element-plus/icons-vue', () => {
  const icon = (name: unknown) => ({ name, render: () => null })
  return new Proxy({}, { get: (_t, p) => (typeof p === 'string' ? icon(p) : undefined) })
})

vi.mock('@/composables/useDebouncedSearch', () => ({
  useDebouncedSearch: (_kw: unknown, cb: () => void) => {
    h.debouncedCallbacks.push(cb)
  },
}))

vi.mock('@/stores/userStore', () => ({
  useUserStore: () => ({
    getList: h.userGetList,
    getFuzzySearch: h.userGetFuzzySearch,
    pagination: { page: 1, page_size: 20, total: 0 },
  }),
}))

vi.mock('@/stores/departmentStore', () => ({ getDepartmentTree: h.getDepartmentTree }))

import ContactsView from '@/views/ContactsView.vue'

type Vm = {
  searchKeyword: string
  statusFilter: string
  selectedDepartmentCode: string | null
  contacts: unknown[]
}

function mountView() {
  return mount(ContactsView, {
    shallow: true,
    global: {
      directives: { loading: {} },
      stubs: { 'el-table-column': { template: '<div />' } },
    },
  })
}

/** 重新触发列表加载（走被 mock 捕获的防抖回调，与翻页/搜索同一入口） */
function refetchLastMounted() {
  h.debouncedCallbacks[h.debouncedCallbacks.length - 1]()
}

describe('ContactsView（P4/M6 状态透传）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    h.debouncedCallbacks.length = 0
    h.getDepartmentTree.mockResolvedValue([])
  })

  it('关键词搜索 → getFuzzySearch 携带 keyword 与 employee_status（不再丢弃状态）', async () => {
    h.userGetFuzzySearch.mockResolvedValue({ results: [], count: 0 })
    const wrapper = mountView()
    await flushPromises()

    const vm = wrapper.vm as unknown as Vm
    vm.searchKeyword = '张三'
    vm.statusFilter = 'left'
    refetchLastMounted()
    await flushPromises()

    expect(h.userGetFuzzySearch).toHaveBeenCalledWith(
      expect.objectContaining({
        keyword: '张三',
        employee_status: 'left',
      }),
    )
    // 关键词通道不应回落 getList
    expect(h.userGetList).not.toHaveBeenCalledWith(
      expect.objectContaining({ employee_status: 'left' }),
    )
  })

  it('关键词搜索未选状态 → employee_status 为 undefined（不传空串）', async () => {
    h.userGetFuzzySearch.mockResolvedValue({ results: [], count: 0 })
    const wrapper = mountView()
    await flushPromises()

    const vm = wrapper.vm as unknown as Vm
    vm.searchKeyword = '李四'
    vm.statusFilter = ''
    refetchLastMounted()
    await flushPromises()

    const call = h.userGetFuzzySearch.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(call.keyword).toBe('李四')
    expect(call.employee_status).toBeUndefined()
  })

  it('无关键词列表通道 → getList 携带 employee_status 与 department_code', async () => {
    h.userGetList.mockResolvedValue([{ employee_jobcode: 'E1', employee_name: '甲' }])
    const wrapper = mountView()
    await flushPromises()

    const vm = wrapper.vm as unknown as Vm
    vm.searchKeyword = ''
    vm.statusFilter = 'active'
    vm.selectedDepartmentCode = 'D-01'
    refetchLastMounted()
    await flushPromises()

    expect(h.userGetList).toHaveBeenCalledWith(
      expect.objectContaining({
        employee_status: 'active',
        department_code: 'D-01',
      }),
    )
    expect((vm.contacts as unknown[]).length).toBe(1)
  })

  it('关键词搜索 trim 后透出（纯空格不触发模糊通道）', async () => {
    h.userGetList.mockResolvedValue([])
    const wrapper = mountView()
    await flushPromises()

    const vm = wrapper.vm as unknown as Vm
    vm.searchKeyword = '   '
    vm.statusFilter = 'active'
    refetchLastMounted()
    await flushPromises()

    // trim 后为空 → 走列表通道而非模糊搜索
    expect(h.userGetFuzzySearch).not.toHaveBeenCalled()
    expect(h.userGetList).toHaveBeenCalledWith(
      expect.objectContaining({ employee_status: 'active' }),
    )
  })
})
