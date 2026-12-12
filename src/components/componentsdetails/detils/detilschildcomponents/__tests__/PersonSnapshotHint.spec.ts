/**
 * 【BF-223/3-2】PersonSnapshotHint 挂载覆盖（DR-2 原子组件，.vue 棘轮分母锚）
 * 三态：有快照姓名→渲染角色文案；空串/undefined→不渲染（v-if 隐藏）。
 */
import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import Component from '../PersonSnapshotHint.vue'

describe('PersonSnapshotHint 快照只读提示', () => {
  it('有快照姓名 → 渲染「原{角色}：{姓名}（已删除…）」', () => {
    const wrapper = mount(Component, {
      props: { snapshotName: '已删入库人', roleLabel: '录入人' },
    })
    expect(wrapper.find('.person-snapshot-hint').exists()).toBe(true)
    expect(wrapper.text()).toContain('原录入人：已删入库人')
    expect(wrapper.text()).toContain('已删除')
  })

  it('快照姓名为空串 → 不渲染（v-if 隐藏）', () => {
    const wrapper = mount(Component, {
      props: { snapshotName: '', roleLabel: '申请人' },
    })
    expect(wrapper.find('.person-snapshot-hint').exists()).toBe(false)
    expect(wrapper.text()).toBe('')
  })

  it('快照姓名为 undefined → 不渲染', () => {
    const wrapper = mount(Component, {
      props: { roleLabel: '保管人' },
    })
    expect(wrapper.find('.person-snapshot-hint').exists()).toBe(false)
  })

  it('不同角色标签 → 文案随 roleLabel 变化', () => {
    const wrapper = mount(Component, {
      props: { snapshotName: '张三', roleLabel: '保管人' },
    })
    expect(wrapper.text()).toContain('原保管人：张三')
  })
})
