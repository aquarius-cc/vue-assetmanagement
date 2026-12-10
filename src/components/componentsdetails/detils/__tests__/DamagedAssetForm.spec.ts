/** [FR-9-EDIT-CASE] DamagedAssetForm 编辑态契约（模式键 + 回填 + payload recordcode） */
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const currentQuery: { value: Record<string, string> } = { value: {} }

const { mockGetById, mockUpdate, mockCreate, mockPush, elMessage } = vi.hoisted(() => ({
  mockGetById: vi.fn(async () => null),
  mockUpdate: vi.fn(async () => ({})),
  // [P5] 新增态提交断言需取 create 入参（组件无 defineExpose，只能走 payload 路线）
  mockCreate: vi.fn(async (_payload?: unknown) => ({})),
  mockPush: vi.fn(),
  elMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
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

vi.mock('@/stores/damagedAssetStore', () => ({
  useDamagedAssetStore: () => ({
    getById: mockGetById,
    update: mockUpdate,
    create: mockCreate,
    setRefreshFlag: vi.fn(),
  }),
}))

vi.mock('@/stores/assetStore', () => ({
  useAssetStore: () => ({ getById: vi.fn(async () => null), getByName: vi.fn(async () => []) }),
}))
vi.mock('@/stores/contractStore', () => ({
  useContractStore: () => ({ getById: vi.fn(async () => null), getByName: vi.fn(async () => []) }),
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

import Component from '../DamagedAssetForm.vue'

const stubs = {
  'el-autocomplete': {
    // [P5] 透传 disabled 到 <input>（fixture 保真：编辑态名称框业务 disabled，桩应如实反映）
    template:
      '<input :value="modelValue ?? \'\'" :disabled="disabled" @input="$emit(\'update:modelValue\', $event.target.value); $emit(\'change\', $event.target.value)" />',
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue', 'change'],
  },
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
  'el-input': {
    template:
      '<input :value="modelValue ?? \'\'" @input="$emit(\'update:modelValue\', $event.target.value)" />',
    props: ['modelValue', 'disabled'],
    emits: ['update:modelValue'],
  },
  'el-input-number': { template: '<input />', props: ['modelValue'] },
  'el-row': { template: '<div class="el-row"><slot /></div>' },
}

const mountForm = () =>
  mount(Component, {
    shallow: true,
    global: { plugins: [createPinia()], stubs, directives: { loading: {} } },
  })

const detail = {
  recordcode: 'DM-001',
  asset_recordcode: 'ASSET-001',
  damaged_asset_number: 'DAM-001',
  damaged_date: '2026-01-01',
  approval_status: 'pending',
  approver: null,
  damaged_asset_name: '报废测试资产',
  damaged_asset_contract_code: null,
  damaged_asset_storage_code: 'WH-A',
  damaged_asset_description: '损坏',
}

describe('DamagedAssetForm 编辑态契约（FR-9）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentQuery.value = {}
    mockGetById.mockResolvedValue(detail)
  })

  it('浅挂载渲染不抛错', () => {
    expect(mountForm().exists()).toBe(true)
  })

  it('[FR-9-EDIT-CASE] 编辑态：回填 + payload 含 recordcode 定位键', async () => {
    currentQuery.value = { code: 'DM-001' }
    const wrapper = mountForm()
    await flushPromises()

    expect(wrapper.text()).toContain('待报废资产编码')
    expect(mockGetById).toHaveBeenCalledWith('DM-001')

    // 制造一次变更，越过 hasEdits() 无变更守卫
    // [P5] .at(-1) 取模板末位 input（描述 el-input，:169-180 后无追加 input）；
    // 不用名称联想框——编辑态该框业务 disabled，手改会触发 useFormLinkage.handleNameChange 清码
    const lastInput = wrapper.findAll('input').at(-1)!
    await lastInput.setValue('损坏-CHANGED')

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('保存修改'))
    expect(submitBtn).toBeTruthy()
    await submitBtn!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())

    const payload = mockUpdate.mock.calls[0][0] as Record<string, unknown>
    expect(payload).toHaveProperty('recordcode', 'DM-001')
    expect(payload).toHaveProperty('asset_recordcode', 'ASSET-001')
  })

  it('[FR-9-EDIT-CASE] 新增态：空 query 不请求详情、走 create', async () => {
    const wrapper = mountForm()
    await flushPromises()
    expect(wrapper.text()).toContain('待报废资产录入')
    expect(mockGetById).not.toHaveBeenCalled()

    // [P5] 兑现标题「走 create」：触发提交 → 断言 create 被调且 update 未被调
    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('提交报废'))
    expect(submitBtn).toBeTruthy()
    await submitBtn!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(mockCreate).toHaveBeenCalled())
    expect(mockUpdate).not.toHaveBeenCalled()
  })
})
