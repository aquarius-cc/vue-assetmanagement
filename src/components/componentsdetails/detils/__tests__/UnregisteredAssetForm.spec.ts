/** [FR-9-EDIT-CASE] UnregisteredAssetForm 编辑态契约（模式键 + 回填 + payload unregistered_code） */
import { mount, flushPromises } from '@vue/test-utils'
import { computed } from 'vue'
import { createPinia } from 'pinia'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const currentQuery: { value: Record<string, string> } = { value: {} }

const { mockGetById, mockUpdate, mockPush, elMessage, permState } = vi.hoisted(() => ({
  mockGetById: vi.fn(async () => null),
  mockUpdate: vi.fn(async () => ({})),
  mockPush: vi.fn(),
  elMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
  // 【BF-251】表单三层口径的角色状态（canViewPurchasePrice 仅 system_admin；
  // canMaintainUnregistered = system_admin ∪ asset_admin）。默认 admin 双真。
  permState: { isAdmin: true, isAssetAdmin: true },
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: currentQuery.value, path: '/', params: {}, matched: [] }),
  useRouter: () => ({ push: mockPush, go: vi.fn(), back: vi.fn() }),
}))

vi.mock('element-plus', () => ({
  ElMessage: elMessage,
  ElMessageBox: { confirm: vi.fn(() => Promise.resolve('confirm')) },
}))

vi.mock('@element-plus/icons-vue', () => ({ EditPen: { template: '<span />' } }))

// 【BF-251】表单消费的两个 composable 单源 mock（computed 惰性读 permState，
// 用例内改角色后提交即生效）
vi.mock('@/composables/usePermission', () => ({
  usePermission: () => ({
    canMaintainUnregistered: computed(() => permState.isAdmin || permState.isAssetAdmin),
  }),
}))
vi.mock('@/composables/usePurchasePriceVisibility', () => ({
  usePurchasePriceVisibility: () => ({
    canViewPurchasePrice: computed(() => permState.isAdmin),
  }),
}))

vi.mock('@/stores/unregisteredAssetStore', () => ({
  useUnregisteredAssetStore: () => ({
    getById: mockGetById,
    update: mockUpdate,
    create: vi.fn(async () => ({})),
    setRefreshFlag: vi.fn(),
  }),
}))

vi.mock('@/stores/assetStore', () => ({
  useAssetStore: () => ({ getById: vi.fn(async () => null), getByName: vi.fn(async () => []) }),
}))
vi.mock('@/stores/assetTypeStore', () => ({
  useAssetTypeStore: () => ({ getById: vi.fn(async () => null), getByName: vi.fn(async () => []) }),
}))
vi.mock('@/stores/storageStore', () => ({
  useStorageStore: () => ({ getById: vi.fn(async () => null) }),
}))

vi.mock('@/api/request', () => ({
  get: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  post: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  put: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  patch: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  delete: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  buildLoginRedirectUrl: vi.fn(() => '/login'),
  clearCacheByPattern: vi.fn(),
  degradedCacheKeys: new Set(),
}))

vi.mock('@/api/index', () => {
  const mk = () => vi.fn(() => Promise.resolve({ count: 0, results: [] }))
  const apiStub = () => new Proxy({}, { get: () => mk() })
  return {
    request: apiStub(),
    unwrapResponse: vi.fn((res: { data?: unknown } | undefined) => res?.data ?? res),
    getBlob: mk(),
    clearCacheByPattern: vi.fn(),
    degradedCacheKeys: new Set(),
    buildLoginRedirectUrl: vi.fn(() => '/login'),
    authAPI: apiStub(),
    userAPI: apiStub(),
    departmentAPI: apiStub(),
    assetAPI: apiStub(),
    dashboardAPI: apiStub(),
    contractAPI: apiStub(),
    storageAPI: apiStub(),
    assetTypeAPI: apiStub(),
    outAssetAPI: apiStub(),
    recycleAssetAPI: apiStub(),
    damagedAssetAPI: apiStub(),
    wasteAssetAPI: apiStub(),
    networkAPI: apiStub(),
    unregisteredAssetAPI: apiStub(),
    operationLogAPI: apiStub(),
    harddiskSnAPI: apiStub(),
  }
})

import Component from '../UnregisteredAssetForm.vue'

const inputStub = {
  template:
    "<input :value=\"modelValue ?? ''\" @input=\"$emit('update:modelValue', $event.target.value); $emit('change', $event.target.value)\" />",
  props: ['modelValue', 'disabled'],
  emits: ['update:modelValue', 'change'],
}

const stubs = {
  'el-autocomplete': inputStub,
  'el-button': {
    template: '<button class="el-button" @click="$emit(\'click\')"><slot /></button>',
    props: ['type', 'loading'],
    emits: ['click'],
  },
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-col': { template: '<div class="el-col"><slot /></div>' },
  'el-date-picker': { template: '<input />', props: ['modelValue'] },
  'el-form': {
    template: '<form class="el-form"><slot /></form>',
    methods: {
      validate(cb: (valid: boolean) => void) {
        cb(true)
      },
      resetFields() {},
    },
  },
  'el-form-item': { template: '<div class="el-form-item"><slot /></div>' },
  'el-icon': { template: '<span class="el-icon"><slot /></span>' },
  'el-input': inputStub,
  'el-input-number': { template: '<input />', props: ['modelValue'] },
  'el-option': { template: '<div />' },
  'el-row': { template: '<div class="el-row"><slot /></div>' },
  'el-select': {
    template: '<select />',
    props: ['modelValue'],
    emits: ['update:modelValue'],
  },
}

const mountForm = () =>
  mount(Component, {
    shallow: true,
    global: { plugins: [createPinia()], stubs, directives: { loading: {} } },
  })

const detail = {
  id: 1,
  unregistered_code: 'UR-001',
  scenario_type: 'found',
  discovery_date: '2026-01-01',
  discovery_location: '园区',
  asset_name: '测试资产',
  handle_description: '待处理',
}

describe('UnregisteredAssetForm 编辑态契约（FR-9）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentQuery.value = {}
    mockGetById.mockResolvedValue(detail)
  })

  it('浅挂载渲染不抛错', () => {
    expect(mountForm().exists()).toBe(true)
  })

  it('[FR-9-EDIT-CASE] 编辑态：回填 + payload 含 unregistered_code 定位键', async () => {
    currentQuery.value = { code: 'UR-001' }
    const wrapper = mountForm()
    await flushPromises()

    expect(wrapper.text()).toContain('未登记资产编码')
    expect(mockGetById).toHaveBeenCalledWith('UR-001')

    // 制造变更，越过 hasEdits() 守卫（asset_name 为普通 el-input，无联动副作用）
    const inputs = wrapper.findAll('input')
    const assetNameInput = inputs.find((i) => (i.element as HTMLInputElement).value === '测试资产')
    expect(assetNameInput).toBeTruthy()
    await assetNameInput!.setValue('测试资产-改')

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('保存修改'))
    expect(submitBtn).toBeTruthy()
    await submitBtn!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())

    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>
    expect(payload).toHaveProperty('unregistered_code', 'UR-001')
    expect(payload).toHaveProperty('asset_name', '测试资产-改')
  })

  it('[FR-9-EDIT-CASE] 新增态：空 query 不请求详情、走 create', async () => {
    const wrapper = mountForm()
    await flushPromises()
    expect(wrapper.text()).toContain('未登记资产录入')
    expect(mockGetById).not.toHaveBeenCalled()
  })

  // ===== BF-251 提交规则双态（sys 始终带键 / aa 空值省略） =====
  const detailWithValue = {
    ...detail,
    estimated_value: '5000.00',
  }

  const changeAssetName = async (wrapper: ReturnType<typeof mountForm>) => {
    const inputs = wrapper.findAll('input')
    const assetNameInput = inputs.find((i) => (i.element as HTMLInputElement).value === '测试资产')
    expect(assetNameInput).toBeTruthy()
    await assetNameInput!.setValue('测试资产-改')
    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('保存修改'))
    expect(submitBtn).toBeTruthy()
    await submitBtn!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())
  }

  it('[BF-251-SYS] system_admin 编辑态：始终带 estimated_value 键（可修改/提交 null 清空）', async () => {
    permState.isAdmin = true
    permState.isAssetAdmin = true
    currentQuery.value = { code: 'UR-001' }
    mockGetById.mockResolvedValue(detailWithValue)
    const wrapper = mountForm()
    await flushPromises()
    await changeAssetName(wrapper)
    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>
    expect(payload).toHaveProperty('estimated_value')
  })

  it('[BF-251-SYS-NULL] system_admin 清空输入框：提交 null（EP valueOnClear 默认 null 数据层语义）', async () => {
    permState.isAdmin = true
    permState.isAssetAdmin = true
    currentQuery.value = { code: 'UR-001' }
    mockGetById.mockResolvedValue(detailWithValue)
    const wrapper = mountForm()
    await flushPromises()
    // 清空预估价值（回填值 5000 → null，模拟全选删除；EP valueOnClear 默认 null）
    const form = wrapper.vm as unknown as { formData: { estimated_value: number | null } }
    form.formData.estimated_value = null
    await changeAssetName(wrapper)
    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>
    expect(payload).toHaveProperty('estimated_value', null)
  })

  it('[BF-251-AA] asset_admin 编辑态：未填写（回填恒空）→ 省略 estimated_value 键保库值', async () => {
    permState.isAdmin = false
    permState.isAssetAdmin = true
    currentQuery.value = { code: 'UR-001' }
    // 后端对非管理员剔除响应字段 → getById 返回无 estimated_value 键
    mockGetById.mockResolvedValue(detail)
    const wrapper = mountForm()
    await flushPromises()
    await changeAssetName(wrapper)
    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>
    expect(payload).not.toHaveProperty('estimated_value')
  })

  it('[BF-251-AA-FILLED] asset_admin 编辑态：主动填写 → 带键发送', async () => {
    permState.isAdmin = false
    permState.isAssetAdmin = true
    currentQuery.value = { code: 'UR-001' }
    mockGetById.mockResolvedValue(detail)
    const wrapper = mountForm()
    await flushPromises()
    const form = wrapper.vm as unknown as { formData: { estimated_value: number | null } }
    form.formData.estimated_value = 1234
    await changeAssetName(wrapper)
    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>
    expect(payload).toHaveProperty('estimated_value', 1234)
  })

  it('[BF-251-DEPT-MGR] dept_manager：不显示预估价值输入框（canMaintainUnregistered false）', async () => {
    permState.isAdmin = false
    permState.isAssetAdmin = false
    currentQuery.value = {}
    mockGetById.mockResolvedValue(detail)
    const wrapper = mountForm()
    await flushPromises()
    // 显示门槛 = canMaintainUnregistered（sys ∪ aa）；dept_manager 两者皆假 → 输入框不渲染
    expect(wrapper.text()).not.toContain('预估价值')
  })
})
