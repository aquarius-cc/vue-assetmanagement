/**
 * [第6批 G-④/A-68] AssetListCell 四 kind 单测
 *
 * 覆盖：status 真值/缺值（— 占位 + 零 Invalid status 告警）、type 有值/无值、
 * contract 三形态（对象/字符串/缺省）、quantity 恒 1（【D-2】常数语义）。
 * StatusTag/AssetTypeTag 用真实组件（el-tag 桩），告警断言经 logger logWarn spy。
 */
import { mount } from '@vue/test-utils'
import { describe, expect, it, vi, beforeEach } from 'vitest'

const { mockLogWarn } = vi.hoisted(() => ({ mockLogWarn: vi.fn() }))

// logger 部分 mock：logWarn 收敛为 spy（断言 Invalid status 告警），其余导出保持真实
vi.mock('@/utils/logger', async (importOriginal) => {
  const actual = await importOriginal<typeof import('@/utils/logger')>()
  return { ...actual, logWarn: mockLogWarn }
})

import AssetListCell from '../AssetListCell.vue'
import StatusTag from '@/components/commoncomponents/StatusTag.vue'
import type { AssetDetail } from '@/types/asset'

const globalMount = {
  stubs: {
    'el-tag': { template: '<span class="el-tag"><slot /></span>' },
  },
}

/** 最小行夹具（AssetDetail 必填字段多，单元格各 kind 只消费自身字段） */
const rowOf = (fields: Record<string, unknown>): AssetDetail =>
  ({ recordcode: 'RC-1', asset_code: 'ZC001', ...fields }) as AssetDetail

const mountCell = (kind: 'status' | 'type' | 'contract' | 'quantity', row: AssetDetail) =>
  mount(AssetListCell, { props: { kind, row }, global: globalMount })

const expectNoInvalidStatusWarn = () => {
  expect(mockLogWarn).not.toHaveBeenCalledWith(
    expect.any(String),
    expect.stringContaining('Invalid status'),
  )
}

beforeEach(() => {
  mockLogWarn.mockClear()
})

describe('AssetListCell · status kind', () => {
  it('真值：StatusTag 实例化并渲染映射文本，零 Invalid status 告警', () => {
    const wrapper = mountCell('status', rowOf({ asset_current_status: 'in_store' }))
    expect(wrapper.findAllComponents(StatusTag)).toHaveLength(1)
    expect(wrapper.findComponent(StatusTag).props('status')).toBe('in_store')
    expect(wrapper.text()).toContain('在库')
    expectNoInvalidStatusWarn()
  })

  it('缺值：渲染 — 占位、StatusTag 不实例化、零 Invalid status 告警（v-if 语义保留）', () => {
    const wrapper = mountCell('status', rowOf({ asset_current_status: undefined }))
    expect(wrapper.findAllComponents(StatusTag)).toHaveLength(0)
    expect(wrapper.find('.status-empty').exists()).toBe(true)
    expect(wrapper.find('.status-empty').text()).toBe('—')
    expectNoInvalidStatusWarn()
  })
})

describe('AssetListCell · type kind', () => {
  it('有值：渲染分类名称（【A-9】asset_type_name 反规范输出）', () => {
    const wrapper = mountCell('type', rowOf({ asset_type_name: '笔记本电脑' }))
    expect(wrapper.text()).toContain('笔记本电脑')
  })

  it('无值：AssetTypeTag 内部 fallback 渲染 -', () => {
    const wrapper = mountCell('type', rowOf({ asset_type_name: undefined }))
    expect(wrapper.text()).toBe('-')
  })
})

describe('AssetListCell · contract kind', () => {
  it('对象形态：取 contract_code 字段（DRF 嵌套序列化）', () => {
    const wrapper = mountCell('contract', rowOf({ contract_code: { contract_code: 'HT-001' } }))
    expect(wrapper.text()).toContain('HT-001')
  })

  it('字符串形态：原样透传', () => {
    const wrapper = mountCell('contract', rowOf({ contract_code: 'HT-002' }))
    expect(wrapper.text()).toContain('HT-002')
  })

  it('空串与缺省：归一为 -', () => {
    expect(mountCell('contract', rowOf({ contract_code: '' })).text()).toBe('-')
    expect(mountCell('contract', rowOf({})).text()).toBe('-')
  })
})

describe('AssetListCell · quantity kind', () => {
  it('恒渲染 1（【D-2】常数语义，与行数据无关）', () => {
    // 行携 asset_purchase_number=3 仍渲染 1（绑字段则录入 3 台会每行显 3）
    const wrapper = mountCell('quantity', rowOf({ asset_purchase_number: 3 }))
    expect(wrapper.text()).toBe('1')
  })
})
