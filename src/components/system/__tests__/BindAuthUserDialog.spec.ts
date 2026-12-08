import { describe, it, expect, vi, beforeEach } from 'vitest'
import { mount, flushPromises } from '@vue/test-utils'
import BindAuthUserDialog from '../BindAuthUserDialog.vue'
import { useDebouncedSearch } from '@/composables/useDebouncedSearch'

const { mockStore } = vi.hoisted(() => ({
  mockStore: {
    searchEmployees: vi.fn(),
    getBoundEmployee: vi.fn(),
    bindAuthUser: vi.fn(),
    unbindAuthUser: vi.fn(),
    replaceAuthUser: vi.fn(),
    // [S3] from-employee 候选源（authUserStore.getList + {silent:true}，M-05 契约）
    getList: vi.fn(),
  },
}))

vi.mock('@/stores/authUserStore', () => ({
  useAuthUserStore: () => mockStore,
}))

vi.mock('@/composables/useDebouncedSearch', () => ({
  useDebouncedSearch: vi.fn(),
}))

vi.mock('element-plus', () => ({
  ElMessage: { success: vi.fn(), error: vi.fn() },
  ElMessageBox: { confirm: vi.fn() },
}))

const stubs = {
  'el-dialog': { template: '<div><slot /><slot name="footer" /></div>', props: ['modelValue'] },
  'el-descriptions': { template: '<div><slot /></div>' },
  'el-descriptions-item': { template: '<div><slot /></div>', props: ['label'] },
  'el-button': { template: '<button><slot /></button>' },
  'el-input': { name: 'el-input', template: '<input />', props: ['modelValue'] },
  'v-loading': { template: '<div><slot /></div>' },
  StatusTag: { template: '<span />' },
}

const mountDialog = async (authUser: { id: number; username: string } | null) => {
  const wrapper = mount(BindAuthUserDialog, {
    props: { visible: false, mode: 'from-authuser', authUser },
    global: { stubs },
  })
  await wrapper.setProps({ visible: true })
  await flushPromises()
  return wrapper
}

describe('BindAuthUserDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
    mockStore.getBoundEmployee.mockResolvedValue({
      employee_jobcode: 'EMP001',
      employee_name: '张三',
      employee_status: 'active',
      auth_user: 1,
    })
  })

  it('已绑定时显示真实绑定用户名（来自 authUser props，非后端不存在的 auth_user_username）', async () => {
    const wrapper = await mountDialog({ id: 1, username: 'admin' })

    expect(mockStore.getBoundEmployee).toHaveBeenCalledWith(1)
    expect(wrapper.text()).toContain('admin')
  })

  it('authUser 为 null 时不查询绑定员工且不渲染 undefined', async () => {
    const wrapper = await mountDialog(null)

    expect(mockStore.getBoundEmployee).not.toHaveBeenCalled()
    expect(wrapper.text()).not.toContain('undefined')
  })

  it('选中员工后抑制紧随的防抖检索且不显示空态 [BF-095/M-8]', async () => {
    mockStore.getBoundEmployee.mockResolvedValue(null)
    const employee = {
      employee_jobcode: 'EMP002',
      employee_name: '张三',
      employee_status: 'active',
      auth_user: null,
    }
    mockStore.searchEmployees.mockResolvedValue([employee])
    const wrapper = await mountDialog({ id: 1, username: 'admin' })

    // 捕获组件注册的防抖回调，模拟用户输入触发一次检索
    const registered = vi.mocked(useDebouncedSearch).mock.calls[0][1] as (
      value: string,
    ) => Promise<void>
    await registered('张')
    await flushPromises()
    expect(mockStore.searchEmployees).toHaveBeenCalledTimes(1)

    // 点击选中员工（程序化回填 "张三 (EMP002)"）
    await wrapper.find('.search-item').trigger('click')
    expect(wrapper.findComponent({ name: 'el-input' }).props('modelValue')).toBe('张三 (EMP002)')

    // 回填关键词触发的防抖回调被 suppress，不再发起检索
    await registered('张三 (EMP002)')
    expect(mockStore.searchEmployees).toHaveBeenCalledTimes(1)

    // 已选中状态下不显示 "无匹配结果" 空态
    expect(wrapper.text()).not.toContain('无匹配结果')
  })
})

// ===== [S3] from-employee 绑定通道（修复前必红：from-employee 模式无任何绑定
// 按钮、候选源误走员工搜索；修复后：BindCandidate 统一候选 + mode 分流提交 +
// silent 候选源）=====
describe('BindAuthUserDialog · from-employee 绑定通道（S3）', () => {
  // [S3] 本 describe 独立于主 describe 的 beforeEach（其位于 describe('BindAuthUserDialog')
  // 内部），必须自行清空调用记录：否则 ① 会误判前序用例遗留的 getBoundEmployee(1)，
  // ③ 的 mock.calls[0] 亦会捕到前序用例的注册回调（闭包为旧实例引用）。
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('绑定按钮在场 + silent 候选源 + 提交载荷(employeeJobcode, auth_username) + saved 事件链', async () => {
    mockStore.getList.mockResolvedValue([
      { auth_id: 9, auth_username: 'newuser', email: 'n@x.com', bound_employee: null },
    ])

    const wrapper = mount(BindAuthUserDialog, {
      props: {
        visible: false,
        mode: 'from-employee',
        employeeJobcode: 'EMP001',
        employeeName: '张三',
      },
      global: { stubs },
    })
    await wrapper.setProps({ visible: true })
    await flushPromises()

    // ① from-employee 不查绑定状态（loadBindStatus 分支维持不调 getBoundEmployee）
    expect(mockStore.getBoundEmployee).not.toHaveBeenCalled()

    // ② 绑定按钮在场（修复前必红：footer 仅 from-authuser 渲染提交按钮）
    const bindBtn = wrapper.findAll('button').find((b) => b.text() === '绑定')
    expect(bindBtn, 'from-employee 应渲染绑定按钮').toBeDefined()

    // ③ 候选源：silent + search 入参，过滤未绑定账号，渲染 auth_username
    const registered = vi.mocked(useDebouncedSearch).mock.calls[0] as unknown as [
      { value: string },
      (value: string) => void,
    ]
    registered[0].value = 'new'
    registered[1]('new')
    await flushPromises()
    expect(mockStore.getList).toHaveBeenCalledWith(
      expect.objectContaining({ page: 1, page_size: 20, search: 'new' }),
      { silent: true },
    )
    const item = wrapper.find('.search-item')
    expect(item.exists()).toBe(true)
    expect(item.text()).toContain('newuser')

    // ④ 选候选 → 点绑定：载荷=(employeeJobcode, auth_username)，事件链 saved + update:visible
    await item.trigger('click')
    await bindBtn!.trigger('click')
    await flushPromises()
    expect(mockStore.bindAuthUser).toHaveBeenCalledWith('EMP001', 'newuser')
    expect(wrapper.emitted('saved')).toHaveLength(1)
    expect(wrapper.emitted('update:visible')).toContainEqual([false])
  })
})
