/** [FR-9-EDIT-CASE] HardDiskSNForm 编辑态契约（模式键 harddiskSnCode + batch payload 每条带 recordcode） */
import { mount, flushPromises } from '@vue/test-utils'
import { createPinia } from 'pinia'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const currentQuery: { value: Record<string, string> } = { value: {} }

const { mockGetByAsset, mockSaveBatch, mockPush, elMessage } = vi.hoisted(() => ({
  mockGetByAsset: vi.fn(async () => ({ results: [] })),
  mockSaveBatch: vi.fn(async () => ({})),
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

vi.mock('@/stores/harddiskSnStore', () => ({
  useHardDiskSnStore: () => ({ setRefreshFlag: vi.fn() }),
  getHardDiskSNsByAsset: mockGetByAsset,
  saveHardDiskSNBatch: mockSaveBatch,
}))

vi.mock('@/stores/assetStore', () => ({
  useAssetStore: () => ({ getByName: vi.fn(async () => []) }),
}))

vi.mock('@/composables/useSuggestionFetcher', () => ({
  createSuggestionFetcher: () => vi.fn(),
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

import Component from '../HardDiskSNForm.vue'

const stubs = {
  'el-autocomplete': { template: '<input />' },
  'el-button': {
    template: '<button class="el-button" @click="$emit(\'click\')"><slot /></button>',
    props: ['type', 'loading'],
    emits: ['click'],
  },
  'el-card': { template: '<div><slot name="header" /><slot /></div>' },
  'el-col': { template: '<div class="el-col"><slot /></div>' },
  'el-divider': { template: '<div />' },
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
  'el-input-number': { template: '<input />', props: ['modelValue'] },
  'el-option': { template: '<div />' },
  'el-row': { template: '<div class="el-row"><slot /></div>' },
  'el-select': { template: '<select />', props: ['modelValue'] },
}

const mountForm = () =>
  mount(Component, {
    shallow: true,
    global: {
      plugins: [createPinia()],
      stubs,
      directives: { loading: {} },
    },
  })

describe('HardDiskSNForm 编辑态契约（FR-9）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    currentQuery.value = {}
    mockGetByAsset.mockResolvedValue({
      results: [
        {
          recordcode: 'HD-001',
          harddisk_sn_code: 'SN-001',
          harddisk_no: 1,
          harddisk_type: 'HDD',
          harddisk_status: 'active',
          harddisk_description: '系统盘',
          asset_recordcode: 'ASSET-001',
        },
      ],
    })
  })

  it('浅挂载渲染不抛错', () => {
    expect(mountForm().exists()).toBe(true)
  })

  it('[FR-9-EDIT-CASE] 编辑态：harddiskSnCode 进入编辑、回填 disks、batch payload 每条带 recordcode', async () => {
    currentQuery.value = { assetCode: 'ASSET-001', harddiskSnCode: 'SN-001' }
    const wrapper = mountForm()
    await flushPromises()

    expect(wrapper.text()).toContain('硬盘序列号编码')
    expect(mockGetByAsset).toHaveBeenCalledWith('ASSET-001')
    const inputs = wrapper.findAll('input').map((i) => (i.element as HTMLInputElement).value)
    expect(inputs).toContain('SN-001')

    const submitBtn = wrapper.findAll('button').find((b) => b.text().includes('保存修改'))
    expect(submitBtn).toBeTruthy()
    await submitBtn!.trigger('click')
    await flushPromises()
    await vi.waitFor(() => expect(mockSaveBatch).toHaveBeenCalled())

    const payload = mockSaveBatch.mock.calls[0][0] as {
      asset_recordcode: string
      disks: Array<Record<string, unknown>>
    }
    expect(payload.asset_recordcode).toBe('ASSET-001')
    expect(payload.disks[0]).toHaveProperty('recordcode', 'HD-001')
    // 铁律：batch 表单不在 payload 顶层加表单级 recordcode
    expect(payload).not.toHaveProperty('recordcode')
  })

  it('[FR-9-EDIT-CASE] 新增态：仅 assetCode 不进入编辑、不请求详情', async () => {
    currentQuery.value = { assetCode: 'ASSET-001' }
    const wrapper = mountForm()
    await flushPromises()

    expect(wrapper.text()).toContain('硬盘序列号录入')
    expect(mockGetByAsset).not.toHaveBeenCalled()
  })
})
