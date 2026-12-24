import { describe, it, expect, vi } from 'vitest'
import { mount } from '@vue/test-utils'
import { logWarn } from '@/utils/logger'
import StatusTag from '../StatusTag.vue'

vi.mock('@/utils/logger', () => ({ logWarn: vi.fn() }))

describe('StatusTag', () => {
  const stubs = { 'el-tag': { template: '<span class="el-tag"><slot /></span>' } }

  it('renders correct label for known asset status', () => {
    const wrapper = mount(StatusTag, { props: { status: 'in_store' }, global: { stubs } })
    expect(wrapper.text()).toContain('在库')
  })

  it('renders tag element', () => {
    const wrapper = mount(StatusTag, { props: { status: 'in_use' }, global: { stubs } })
    expect(wrapper.find('.el-tag').exists()).toBe(true)
  })

  it('shows raw status value for unknown status', () => {
    const wrapper = mount(StatusTag, { props: { status: 'unknown_status' }, global: { stubs } })
    expect(wrapper.text()).toContain('unknown_status')
  })

  // 【CT-4/C-2 收口】出库资产状态渲染锚:8 态经 asset 分支全部命中中文映射,
  // 任一状态回退原始值即失败(原 mapType='outasset' 弱断言已删,OUTASSET_STATUS_MAP 别名与 asset 同源)
  it('renders all 8 asset statuses for out-asset current status (CT-4)', () => {
    vi.mocked(logWarn).mockClear()
    const expectedLabels: Record<string, string> = {
      in_store: '在库',
      in_use: '在用',
      recycled_pending: '已回收待发放',
      broken: '已损坏',
      repairing: '维修中',
      lost: '已遗失',
      damaged: '待报废',
      scrapped: '已报废',
    }
    for (const [status, label] of Object.entries(expectedLabels)) {
      const wrapper = mount(StatusTag, { props: { status }, global: { stubs } })
      expect(wrapper.text()).toContain(label)
      expect(logWarn).not.toHaveBeenCalled()
    }
  })

  it('supports custom map override', () => {
    const customMap = {
      active: { label: '自定义激活', type: 'success' },
    }
    const wrapper = mount(StatusTag, {
      props: { status: 'active', customMap },
      global: { stubs },
    })
    expect(wrapper.text()).toContain('自定义激活')
  })

  it('falls back to raw value for invalid custom map entry', () => {
    const customMap = {
      active: { label: '激活', type: 'success' },
    }
    const wrapper = mount(StatusTag, {
      props: { status: 'not_in_map', customMap },
      global: { stubs },
    })
    expect(wrapper.text()).toContain('not_in_map')
  })

  it('【CT-4】空值归一为未知且不告警', () => {
    vi.mocked(logWarn).mockClear()
    const emptyStatuses = ['', undefined as unknown as string, null as unknown as string]
    for (const status of emptyStatuses) {
      const wrapper = mount(StatusTag, { props: { status }, global: { stubs } })
      expect(wrapper.text()).toContain('未知')
    }
    expect(logWarn).not.toHaveBeenCalled()
  })
})
