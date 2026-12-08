/**
 * @file RoleManage 挂载测试（M-27 空态/弹性容器 + M-25 组件层挂载覆盖）
 *
 * 背景：RoleManage 表格用 fixed="right" 操作列，原整页滚动（overflow-y:auto）致
 * fixed 列错位；M-27 改表格区弹性自滚容器（.table-container）。本套件锁定三条：
 *  ① 零数据时 el-table 常驻（不被 v-if 摘除）+ 分页隐藏（total=0 → 空态），
 *  ② .table-container 弹性容器在场（fixed 列自滚锚点），
 *  ③ fixed="right" 操作列在场（布局不回归），有数据时分页恢复显示。
 *
 * 环境约束同 AssetLogsView.spec：vitest 独立 plugins:[vue()]，el-* 需显式 stub。
 */
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { mount, flushPromises } from '@vue/test-utils'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { getListMock, removeMock, totalRef } = vi.hoisted(() => ({
  getListMock: vi.fn(),
  removeMock: vi.fn(),
  totalRef: { total: 0 },
}))

vi.mock('@/stores/roleStore', () => ({
  useRoleStore: () => ({ getList: getListMock, remove: removeMock, pagination: totalRef }),
}))
// 部分 mock：仅替换 logError，保留其余日志能力（usePagedList 等依赖 logWarn/logger 实例）
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>()
  return { ...actual, logError: vi.fn() }
})
vi.mock('@/composables/usePermission', () => ({
  usePermission: () => ({ isAdmin: true }),
}))
vi.mock('@/composables/useDebouncedSearch', () => ({ useDebouncedSearch: vi.fn() }))
vi.mock('@/utils/errorHandler', () => ({ notifyCallerError: vi.fn() }))
vi.mock('element-plus', () => ({
  ElMessage: { error: vi.fn(), success: vi.fn(), warning: vi.fn() },
}))

import RoleManage from '../RoleManage.vue'
import { useDebouncedSearch } from '@/composables/useDebouncedSearch'
import { notifyCallerError } from '@/utils/errorHandler'
import { logError } from '@/utils/logger'
import { ElMessage } from 'element-plus'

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
  RolePermDialog: { template: '<div />' },
}

const ROW = {
  id: 9,
  role_code: 'test_role',
  role_name: '测试角色',
  role_level: 1,
  description: '',
  sort_order: 0,
  is_system: false,
}

// B-30 用例专用：列 stub 渲染带 row 的默认插槽（其余用例保持原「空数据不渲染行插槽」行为）
const rowStubs = {
  ...stubs,
  'el-table-column': {
    name: 'ElTableColumn',
    props: ['fixed', 'label', 'prop', 'width'],
    data: () => ({ ROW }),
    template: '<div class="tcol"><slot :row="ROW" /></div>',
  },
  'el-popconfirm': {
    name: 'ElPopconfirm',
    emits: ['confirm'],
    template: '<div class="el-popconfirm"><slot name="reference" /></div>',
  },
}

function mountPage(extraStubs: Record<string, unknown> = {}) {
  return mount(RoleManage, {
    global: { stubs: { ...stubs, ...extraStubs }, directives: { loading: {} } },
  })
}

beforeEach(() => {
  vi.clearAllMocks()
  removeMock.mockReset()
  totalRef.total = 0
})

describe('RoleManage [M-27/M-25]', () => {
  it('零数据：表格常驻 + 分页隐藏（空态）+ 弹性容器在场', async () => {
    getListMock.mockResolvedValue([])

    const wrapper = mountPage()
    await flushPromises()

    // 弹性自滚容器在场（fixed 列自滚锚点，M-27）
    expect(wrapper.find('.table-container').exists()).toBe(true)
    // 表格常驻（不被 v-if 摘除）
    expect(wrapper.find('.el-table').exists()).toBe(true)
    // 零数据 → total=0 → 分页隐藏（空态，v-if="total>0"）
    expect(wrapper.findComponent({ name: 'ElPagination' }).exists()).toBe(false)
    // getList 已被 onMounted 触发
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
    getListMock.mockResolvedValue([{ id: 1, role_code: 'system_admin', role_name: '管理员' }])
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

  it('[B-30] 删除失败：不直弹后端原文，收编 notifyCallerError + logError', async () => {
    getListMock.mockResolvedValue([])
    const axiosError = {
      isAxiosError: true,
      message: '服务器内部错误',
      response: { status: 500, data: { message: '数据库连接失败' } },
    }
    removeMock.mockRejectedValue(axiosError)

    const wrapper = mountPage(rowStubs)
    await flushPromises()

    const popconfirm = wrapper.findComponent({ name: 'ElPopconfirm' })
    expect(popconfirm.exists()).toBe(true)
    await popconfirm.vm.$emit('confirm')
    await flushPromises()

    // AxiosError 已由拦截器提示 → 组件侧不得再弹（原三级提取直弹即双弹）
    expect(vi.mocked(ElMessage.error)).not.toHaveBeenCalled()
    expect(vi.mocked(notifyCallerError)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(notifyCallerError)).toHaveBeenCalledWith(axiosError, '删除失败')
    // B-29 同构：显式 logError 保留，补非 AxiosError 观测面
    expect(vi.mocked(logError)).toHaveBeenCalledTimes(1)
    expect(vi.mocked(logError)).toHaveBeenCalledWith(
      'views/system/RoleManage',
      '删除角色失败',
      axiosError,
    )
    // 静态防回潮：组件源码不得再出现 ElMessage.error
    const source = readFileSync(resolve(process.cwd(), 'src/views/system/RoleManage.vue'), 'utf-8')
    expect(source).not.toContain('ElMessage.error')
  })

  // [S4] 捕获型实现：原全量 vi.fn() 为盲区——组件回调从不执行、搜索参数装配语义
  // 无人测试（照 BindAuthUserDialog.spec 的 mock.calls 捕获先例）。修复前必红：
  // 清空后旧语义沿用旧词，最后一次 getList 仍带 search 键。
  it('[S4] 输入关键词携带 search，清空后最后一次请求无 search 键', async () => {
    getListMock.mockResolvedValue([])
    mountPage()
    await flushPromises()

    // 捕获组件 setup 期注册的 (source ref, callback)
    const registered = vi.mocked(useDebouncedSearch).mock.calls[0] as unknown as [
      { value: string },
      (value: string) => void,
    ]

    // 输入关键词：组件回调读 searchKeyword.value → search({search:...})
    registered[0].value = '测试角色'
    registered[1]('测试角色')
    await flushPromises()
    expect(getListMock).toHaveBeenLastCalledWith(expect.objectContaining({ search: '测试角色' }))

    // 清空：修复前 undefined 沿用旧词（红）；修复后显式 {} 清空（绿）
    registered[0].value = ''
    registered[1]('')
    await flushPromises()
    const lastParams = getListMock.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(lastParams).toMatchObject({ page: 1 })
    expect('search' in lastParams).toBe(false)
  })
})
