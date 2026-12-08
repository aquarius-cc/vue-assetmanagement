/**
 * @file AuthUserManage 挂载测试（M-27 空态/弹性容器 + M-25 组件层挂载覆盖）
 *
 * 背景同 RoleManage.spec：fixed="right" 操作列 + 整页滚动错位 → M-27 改表格区
 * 弹性自滚容器。锁定：① 零数据表格常驻 + 分页隐藏（空态）、② 弹性容器在场、
 * ③ fixed 列在场、④ 有数据分页恢复。
 */
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { getListMock, totalRef } = vi.hoisted(() => ({
  getListMock: vi.fn(),
  totalRef: { total: 0 },
}))

vi.mock('@/stores/authUserStore', () => ({
  useAuthUserStore: () => ({ getList: getListMock, pagination: totalRef }),
}))
vi.mock('@/composables/usePermission', () => ({
  usePermission: () => ({ isAdmin: true }),
}))
vi.mock('@/composables/useDebouncedSearch', () => ({ useDebouncedSearch: vi.fn() }))
vi.mock('@/utils/errorHandler', () => ({ notifyCallerError: vi.fn() }))
vi.mock('element-plus', () => ({
  ElMessage: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

import AuthUserManage from '../AuthUserManage.vue'
import { useDebouncedSearch } from '@/composables/useDebouncedSearch'

const stubs = {
  'el-card': { template: '<div class="el-card"><slot name="header" /><slot /></div>' },
  'el-icon': { template: '<span class="el-icon"><slot /></span>' },
  'el-input': { template: '<input class="el-input" />' },
  'el-button': {
    name: 'ElButton',
    template: '<button class="el-button"><slot /></button>',
    emits: ['click'],
  },
  'el-table': { template: '<div class="el-table"><slot /></div>' },
  'el-table-column': {
    name: 'ElTableColumn',
    props: ['fixed', 'label', 'prop', 'width'],
    // 不渲染默认插槽：行作用域插槽（{ row }）无数据行时为 undefined，真实 el-table
    // 空数据不渲染行插槽，stub 须同行为
    template: '<div class="tcol" :data-fixed="fixed || \'\'">{{ label }}</div>',
  },
  'el-tag': { template: '<span class="el-tag"><slot /></span>' },
  'el-popconfirm': { template: '<div class="el-popconfirm"><slot name="reference" /></div>' },
  'el-pagination': { name: 'ElPagination', template: '<div class="el-pagination" />' },
  'el-dialog': { template: '<div class="el-dialog" v-if="modelValue"><slot /></div>' },
  'el-form': { template: '<form class="el-form"><slot /></form>' },
  'el-form-item': { template: '<div class="el-form-item">{{ label }}<slot /></div>' },
  'el-input-number': { template: '<input class="el-input-number" />' },
  BindAuthUserDialog: { template: '<div />' },
  UserRoleAssignDialog: { template: '<div />' },
}

function mountPage(extraStubs: Record<string, unknown> = {}) {
  return mount(AuthUserManage, {
    global: { stubs: { ...stubs, ...extraStubs }, directives: { loading: {} } },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  totalRef.total = 0
})

describe('AuthUserManage [M-27/M-25]', () => {
  it('零数据：表格常驻 + 分页隐藏（空态）+ 弹性容器在场', async () => {
    getListMock.mockResolvedValue([])

    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.find('.table-container').exists()).toBe(true)
    expect(wrapper.find('.el-table').exists()).toBe(true)
    expect(wrapper.findComponent({ name: 'ElPagination' }).exists()).toBe(false)
    expect(getListMock).toHaveBeenCalledTimes(1)
  })

  it('fixed="right" 操作列在场（布局不回归）', async () => {
    getListMock.mockResolvedValue([])

    const wrapper = mountPage()
    await flushPromises()

    const fixedCols = wrapper.findAll('.tcol').filter((c) => c.attributes('data-fixed') === 'right')
    expect(fixedCols.length).toBe(1)
    expect(fixedCols[0].text()).toContain('操作')
  })

  it('有数据（total>0）：分页显示', async () => {
    getListMock.mockResolvedValue([{ auth_id: 1, auth_username: 'alice', email: 'a@x.com' }])
    totalRef.total = 1

    const wrapper = mountPage()
    await flushPromises()

    expect(wrapper.findComponent({ name: 'ElPagination' }).exists()).toBe(true)
  })

  // 回归屏障（CT-4）：首载完成后补一次表格布局重算
  it('首载完成后调用一次 el-table doLayout', async () => {
    getListMock.mockResolvedValue([])
    const doLayout = vi.fn()
    const tableStub = {
      name: 'ElTable',
      template: '<div class="el-table"><slot /></div>',
      methods: { doLayout },
    }

    mountPage({ 'el-table': tableStub })
    await flushPromises()

    expect(doLayout).toHaveBeenCalledTimes(1)
  })

  // [S4] 捕获型实现：原全量 vi.fn() 为盲区——组件回调从不执行、搜索参数装配
  // 语义无人测试（照 BindAuthUserDialog.spec 的 mock.calls 捕获先例）。
  // 修复前必红：清空后旧语义沿用旧词，最后一次 getList 仍带 search 键。
  it('[S4] 输入关键词携带 search，清空后最后一次请求无 search 键', async () => {
    getListMock.mockResolvedValue([])
    mountPage()
    await flushPromises()

    // 捕获组件 setup 期注册的 (source ref, callback)
    const registered = vi.mocked(useDebouncedSearch).mock.calls[0] as unknown as [
      { value: string },
      (value: string) => void,
    ]

    registered[0].value = 'alice'
    registered[1]('alice')
    await flushPromises()
    expect(getListMock).toHaveBeenLastCalledWith(expect.objectContaining({ search: 'alice' }))

    // 清空：修复前 undefined 沿用旧词（红）；修复后显式 {} 清空（绿）
    registered[0].value = ''
    registered[1]('')
    await flushPromises()
    const lastParams = getListMock.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(lastParams).toMatchObject({ page: 1 })
    expect('search' in lastParams).toBe(false)
  })
})
