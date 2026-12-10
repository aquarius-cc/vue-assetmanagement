/** [FR-9-EDIT-CASE] StorageForm 编辑态契约（模式键 + 回填 + payload 定位键） */
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const currentQuery: { value: Record<string, string> } = { value: {} }

const { mockGetById, mockUpdate, mockCreate, mockPush, elMessage } = vi.hoisted(() => ({
  mockGetById: vi.fn(async () => null),
  mockUpdate: vi.fn(async () => ({})),
  mockCreate: vi.fn(async () => ({})),
  mockPush: vi.fn(),
  elMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: currentQuery.value, path: '/', params: {}, matched: [] }),
  useRouter: () => ({ push: mockPush, go: vi.fn() }),
}))

vi.mock('element-plus', () => ({
  ElMessage: elMessage,
  ElMessageBox: { confirm: vi.fn(() => Promise.resolve('confirm')) },
}))

vi.mock('@element-plus/icons-vue', () => ({
  Edit: { template: '<span />' },
  Plus: { template: '<span />' },
}))

vi.mock('@/stores/storageStore', () => ({
  useStorageStore: () => ({
    getById: mockGetById,
    update: mockUpdate,
    create: mockCreate,
    setRefreshFlag: vi.fn(),
    loading: false,
  }),
}))

// [S9 生成式补测] 中和传递性 API 调用（组件→composable→store 链），禁真实请求（T12）
vi.mock('@/api/request', () => ({
  get: vi.fn(() => Promise.resolve({ code: 200, data: { count: 0, results: [] }, message: 'ok' })),
  post: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  put: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  patch: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  delete: vi.fn(() => Promise.resolve({ code: 200, data: {}, message: 'ok' })),
  buildLoginRedirectUrl: vi.fn(() => '/login'),
  clearCacheByPattern: vi.fn(),
  degradedCacheKeys: new Set(),
}))

vi.mock('@/api/index', () => {
  const payload = { count: 0, results: [] as unknown[], page: 1, page_size: 20, total_pages: 0 }
  const mk = () => vi.fn(() => Promise.resolve(payload))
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

import Component from '../StorageForm.vue'

const stubs = {
  'el-button': {
    template: '<button class="el-button" @click="$emit(\'click\')"><slot /></button>',
    props: ['type', 'loading'],
    emits: ['click'],
  },
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-col': { template: '<div class="el-col"><slot /></div>' },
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
  'el-input': {
    template: '<input :value="modelValue ?? \'\'" />',
    props: ['modelValue', 'disabled'],
  },
  'el-option': { template: '<div />' },
  'el-row': { template: '<div class="el-row"><slot /></div>' },
  'el-select': { template: '<select />', props: ['modelValue'] },
}

const mountForm = () =>
  mount(Component, {
    shallow: true,
    global: { plugins: [createPinia()], stubs },
  })

const storageDetail = {
  id: 1,
  recordcode: 'ST-001',
  storage_code: 'WH-A',
  storage_name: 'A区仓库',
  storage_address: '园区1号',
  storage_type: 'newasset',
  storage_description: '主仓',
}

describe('StorageForm 编辑态契约（FR-9）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentQuery.value = {}
    mockGetById.mockResolvedValue(storageDetail)
  })

  it('浅挂载渲染不抛错', () => {
    expect(mountForm().exists()).toBe(true)
  })

  it('[FR-9-EDIT-CASE] 编辑模式：query.code 触发编辑态、回填字段、payload 含定位键', async () => {
    currentQuery.value = { code: 'ST-001' }
    const wrapper = mountForm()
    await flushPromises()

    // 编辑态识别：标题为「仓库信息编辑」
    expect(wrapper.text()).toContain('仓库信息编辑')
    expect(mockGetById).toHaveBeenCalledWith('ST-001')

    // 回填：业务编码与定位键不同源
    const inputs = wrapper.findAll('input')
    expect(inputs.some((i) => (i.element as HTMLInputElement).value === 'WH-A')).toBe(true)

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('提交'))
    expect(submitBtn).toBeTruthy()
    await submitBtn!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())

    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>
    expect(payload).toHaveProperty('recordcode', 'ST-001')
    expect(payload).toHaveProperty('storage_code', 'WH-A')
    expect(payload.storage_code).not.toBe(payload.recordcode)
  })

  it('[FR-9-EDIT-CASE] 新增模式：空 query 不请求详情、提交走 create', async () => {
    const wrapper = mountForm()
    await flushPromises()
    expect(wrapper.text()).toContain('仓库录入')
    expect(mockGetById).not.toHaveBeenCalled()

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('提交'))
    await submitBtn!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(mockCreate).toHaveBeenCalled())
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})
