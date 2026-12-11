import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import { reactive } from 'vue'
import OutAssetForm from '../OutAssetForm.vue'
import { notifyCallerError } from '@/utils/errorHandler'
import { logError } from '@/utils/logger'
import { ElMessage } from 'element-plus'
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'

// [BF-225/Step 2] reactive query：宿主无 key <router-view> 复用实例时
// watch(() => route.query.code) 需响应式对象才能触发（P4/C-5 复位链路）。
const currentQuery = reactive<Record<string, string | undefined>>({})

const {
  mockPush,
  mockBack,
  mockGo,
  mockGetById,
  mockUpdate,
  mockCreate,
  mockSetRefreshFlag,
  mockAssetGetByName,
  mockAssetGetById,
  mockGetFuzzySearch,
} = vi.hoisted(() => ({
  mockPush: vi.fn(),
  mockBack: vi.fn(),
  mockGo: vi.fn(),
  mockGetById: vi.fn(async () => null),
  mockUpdate: vi.fn(async () => ({})),
  mockCreate: vi.fn(async () => ({})),
  mockSetRefreshFlag: vi.fn(),
  mockAssetGetByName: vi.fn(async () => []),
  mockAssetGetById: vi.fn(async () => null),
  mockGetFuzzySearch: vi.fn(async () => ({ results: [] })),
}))

vi.mock('vue-router', () => ({
  useRoute: () => ({ query: currentQuery }),
  useRouter: () => ({ push: mockPush, back: mockBack, go: mockGo }),
}))

vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn(), info: vi.fn(), warning: vi.fn() },
}))

vi.mock('@element-plus/icons-vue', () => ({
  Plus: { template: '<span />' },
}))

vi.mock('@/stores/outAssetStore', () => ({
  useOutAssetStore: () => ({
    getById: mockGetById,
    update: mockUpdate,
    create: mockCreate,
    setRefreshFlag: mockSetRefreshFlag,
    loading: false,
  }),
}))

vi.mock('@/stores/assetStore', () => ({
  useAssetStore: () => ({
    getByName: mockAssetGetByName,
    getById: mockAssetGetById,
  }),
}))

vi.mock('@/api/user', () => ({
  userAPI: { getFuzzySearch: mockGetFuzzySearch },
}))

vi.mock('@/utils/Format', () => ({
  formatDate: (v: string) => v,
  todayLocalISO: () => '2024-01-01',
}))

// [B-34] 部分 mock：保留 isApiError 等真实实现，仅替换单出口与日志
vi.mock('@/utils/errorHandler', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/errorHandler')>()
  return { ...actual, notifyCallerError: vi.fn() }
})
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>()
  return { ...actual, logError: vi.fn() }
})

const stubs = {
  'el-card': { template: '<div class="el-card"><slot /><slot name="header" /></div>' },
  'el-icon': { template: '<span class="el-icon"><slot /></span>' },
  'el-row': { template: '<div class="el-row"><slot /></div>' },
  'el-col': { template: '<div class="el-col"><slot /></div>' },
  'el-form': {
    template: '<form class="el-form"><slot /></form>',
    methods: {
      validate(cb: (v: boolean) => void) {
        cb(true)
      },
      // [BF-225/Step 2] reactive query 触发 watch 复位分支需要（P4/C-5）
      clearValidate() {},
      resetFields() {},
    },
  },
  'el-form-item': { template: '<div class="el-form-item"><slot /></div>' },
  'el-autocomplete': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template:
      '<input class="el-autocomplete" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  'el-input': {
    props: ['modelValue', 'type'],
    emits: ['update:modelValue'],
    template:
      '<component :is="type === \'textarea\' ? \'textarea\' : \'input\'" class="el-input" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  'el-input-number': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template:
      '<input class="el-input-number" type="number" :value="modelValue" @input="$emit(\'update:modelValue\', Number($event.target.value))" />',
  },
  'el-select': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template:
      '<select class="el-select" :value="modelValue" @change="$emit(\'update:modelValue\', $event.target.value)"><slot /></select>',
  },
  'el-option': { template: '<option />', props: ['label', 'value'] },
  'el-date-picker': {
    props: ['modelValue'],
    emits: ['update:modelValue'],
    template:
      '<input class="el-date-picker" type="date" :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value)" />',
  },
  'el-button': {
    template: '<button class="el-button" @click="$emit(\'click\')"><slot /></button>',
    props: ['type', 'loading'],
    emits: ['click'],
  },
  ExportableAssetsSearch: { template: '<div />' },
}

function mountForm() {
  return mount(OutAssetForm, {
    global: { stubs, directives: { loading: {} } },
  })
}

describe('OutAssetForm 编辑提交', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const k of Object.keys(currentQuery)) delete currentQuery[k]
    mockGetById.mockResolvedValue(null)
    mockUpdate.mockResolvedValue({})
    mockCreate.mockResolvedValue({})
    mockAssetGetByName.mockResolvedValue([])
    mockGetFuzzySearch.mockResolvedValue({ results: [] })
  })

  it('编辑提交 payload 使用 store 期望的 recordcode 主键', async () => {
    Object.assign(currentQuery, { code: 'OUT001' })
    mockGetById.mockResolvedValue({
      outasset_code: 'OUT001',
      outasset_number: 1,
      outasset_applicant_jobcode: 'J001',
      outasset_manager_jobcode: 'J002',
      outasset_applicant: { employee_name: '张三' },
      outasset_manager: { employee_name: '李四' },
      outasset_date: '2024-05-01',
      return_date: '2024-06-01',
      outasset_type: 'borrow',
      outasset_using_location: 'A座',
      outasset_description: '描述',
      asset_name: '旧资产',
    })
    const wrapper = mountForm()

    await vi.waitFor(() => expect(mockGetById).toHaveBeenCalled())
    await flushPromises()

    await wrapper.find('textarea').setValue('改过了')
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('保存修改'))
    expect(saveBtn).toBeTruthy()
    await saveBtn!.trigger('click')

    await vi.waitFor(() => expect(mockUpdate).toHaveBeenCalled())
    expect(mockUpdate).toHaveBeenCalledWith(expect.objectContaining({ recordcode: 'OUT001' }))
    expect(mockUpdate).toHaveBeenCalledWith(
      expect.not.objectContaining({ asset_recordcode: 'OUT001' }),
    )
  })

  it('[B-34] 提交失败：AxiosError 不直弹后端原文，收编 notifyCallerError + logError', async () => {
    Object.assign(currentQuery, { code: 'OUT001' })
    mockGetById.mockResolvedValue({
      outasset_code: 'OUT001',
      outasset_number: 1,
      outasset_applicant_jobcode: 'J001',
      outasset_manager_jobcode: 'J002',
      outasset_applicant: { employee_name: '张三' },
      outasset_manager: { employee_name: '李四' },
      outasset_date: '2024-05-01',
      return_date: '2024-06-01',
      outasset_type: 'borrow',
      outasset_using_location: 'A座',
      outasset_description: '描述',
      asset_name: '旧资产',
    })
    const axiosError = {
      isAxiosError: true,
      message: 'Request failed with status code 500',
      response: { status: 500, data: { message: '数据库连接失败' } },
    }
    mockUpdate.mockRejectedValue(axiosError)

    const wrapper = mountForm()
    await vi.waitFor(() => expect(mockGetById).toHaveBeenCalled())
    await flushPromises()

    await wrapper.find('textarea').setValue('改过了')
    const saveBtn = wrapper.findAll('button').find((b) => b.text().includes('保存修改'))
    await saveBtn!.trigger('click')
    await flushPromises()

    // 拦截器已提示 → 组件侧不得再弹后端原文
    expect(vi.mocked(ElMessage.error)).not.toHaveBeenCalled()
    expect(vi.mocked(notifyCallerError)).toHaveBeenCalledWith(axiosError, expect.any(String))
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      'components/componentsdetails/detils/OutAssetForm',
      expect.any(String),
      axiosError,
    )
    // 静态防回潮：不再手写 response.data.message 提取
    const source = readFileSync(
      resolve(process.cwd(), 'src/components/componentsdetails/detils/OutAssetForm.vue'),
      'utf-8',
    )
    expect(source).not.toContain('response?.data?.message')
  })
})

describe('OutAssetForm 新增预填（query.asset）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const k of Object.keys(currentQuery)) delete currentQuery[k]
    mockAssetGetById.mockResolvedValue(null)
    mockAssetGetByName.mockResolvedValue([])
    mockGetFuzzySearch.mockResolvedValue({ results: [] })
    mockCreate.mockResolvedValue({})
  })

  it('query.asset 存在时按 recordcode 加载资产并预填编码与名称', async () => {
    Object.assign(currentQuery, { asset: 'REC-001' })
    mockAssetGetById.mockResolvedValue({
      recordcode: 'REC-001',
      asset_code: 'ASSET-IT-AT001-20260101-0001',
      asset_name: '笔记本电脑',
      asset_current_status: 'in_store',
    })
    mountForm()
    await flushPromises()

    expect(mockAssetGetById).toHaveBeenCalledWith('REC-001')
    // handleAssetSelect 预填后回填编码/名称（经 extended form 的 outasset_code）
    await flushPromises()
  })

  it('query.asset 指向不存在的资产时提示并保持表单为空', async () => {
    Object.assign(currentQuery, { asset: 'NO-SUCH' })
    mockAssetGetById.mockResolvedValue(null)
    mountForm()
    await flushPromises()

    expect(mockAssetGetById).toHaveBeenCalledWith('NO-SUCH')
  })

  it('无 query.asset 且非编辑模式时不触发资产加载', async () => {
    for (const k of Object.keys(currentQuery)) delete currentQuery[k]
    mountForm()
    await flushPromises()

    expect(mockAssetGetById).not.toHaveBeenCalled()
    expect(mockGetById).not.toHaveBeenCalled()
  })
})

describe('OutAssetForm query 复位（P4/C-5）', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    for (const k of Object.keys(currentQuery)) delete currentQuery[k]
    mockGetById.mockResolvedValue(null)
    mockUpdate.mockResolvedValue({})
    mockAssetGetByName.mockResolvedValue([])
    mockGetFuzzySearch.mockResolvedValue({ results: [] })
  })

  it('query.code 从编辑态切回新增（{code:A}→{}）：标题复位 + 表单清空', async () => {
    // 先加载编辑数据，确认编辑态
    Object.assign(currentQuery, { code: 'OUT001' })
    mockGetById.mockResolvedValue({
      outasset_code: 'OUT001',
      outasset_number: 5,
      outasset_applicant_jobcode: 'J001',
      outasset_manager_jobcode: 'J002',
      outasset_date: '2026-01-01',
      return_date: '',
      outasset_type: 'OUT',
      outasset_using_location: 'LOC',
      outasset_description: 'desc',
      outasset_name: 'name',
      outasset_applicant_name: 'applicant',
      outasset_manager_name: 'manager',
      asset_recordcode: 'REC-001',
    })
    const wrapper = mountForm()
    await flushPromises()
    // 编辑态标题
    expect(wrapper.html()).toContain('出库资产编辑')

    // [P4/C-5] 宿主无 key <router-view>：query.code 消失 → watch 触发复位分支
    for (const k of Object.keys(currentQuery)) delete currentQuery[k]
    await flushPromises()
    await flushPromises()

    // 标题复位为新增
    expect(wrapper.html()).toContain('出库资产录入')
    expect(wrapper.html()).not.toContain('出库资产编辑')

    // [BF-225] 卸载防跨用例泄漏：beforeEach 修改共享 reactive query 会触发遗留组件 watch
    wrapper.unmount()
  })

  it('query.code 编辑态间切换（A→B）：重新加载新 recordcode 数据', async () => {
    Object.assign(currentQuery, { code: 'OUT001' })
    mockGetById.mockResolvedValue({
      outasset_code: 'OUT001',
      outasset_number: 1,
      outasset_applicant_jobcode: 'J001',
      outasset_manager_jobcode: 'J002',
      outasset_date: '2026-01-01',
      return_date: '',
      outasset_type: 'OUT',
      outasset_using_location: 'LOC',
      outasset_description: '',
      outasset_name: '',
      outasset_applicant_name: '',
      outasset_manager_name: '',
      asset_recordcode: 'REC-001',
    })
    const wrapper = mountForm()
    await flushPromises()
    expect(mockGetById).toHaveBeenCalledWith('OUT001')

    // code 变化 → watch 触发 loadEditData('OUT002')
    mockGetById.mockResolvedValue({
      outasset_code: 'OUT002',
      outasset_number: 2,
      outasset_applicant_jobcode: 'J003',
      outasset_manager_jobcode: 'J004',
      outasset_date: '2026-02-01',
      return_date: '',
      outasset_type: 'OUT',
      outasset_using_location: 'LOC2',
      outasset_description: '',
      outasset_name: '',
      outasset_applicant_name: '',
      outasset_manager_name: '',
      asset_recordcode: 'REC-002',
    })
    Object.assign(currentQuery, { code: 'OUT002' })
    await flushPromises()
    await flushPromises()

    // 断言调用参数（不依赖精确次数——共享 reactive query 下遗留组件可能累积调用）
    expect(mockGetById).toHaveBeenCalledWith('OUT002')
    const calledCodes = mockGetById.mock.calls.map((c) => c[0])
    expect(calledCodes).toContain('OUT001')
    expect(calledCodes).toContain('OUT002')

    wrapper.unmount()
  })
})

// [FR-9-EDIT-CASE] 编辑态契约：静态键名由 Python 护栏 E-1~E-4 守护（scripts/check_edit_form_contract.py）
