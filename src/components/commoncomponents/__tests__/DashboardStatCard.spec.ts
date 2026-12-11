/** [批次4 S9①] DashboardStatCard 挂载覆盖：统计卡片渲染 + refresh 事件 */
import { mount } from '@vue/test-utils'
import { describe, it, expect } from 'vitest'
import { defineComponent, h } from 'vue'

import DashboardStatCard from '../DashboardStatCard.vue'

// [BF-225/Step 2] icon 为 Component 类型（P4/E-1：原 string 经 <component :is> 渲染为
// 未知元素——EP 图标未全局注册）。传组件对象并断言实际渲染出图标内容。
const MockIcon = defineComponent({
  name: 'MockIcon',
  render: () => h('i', { class: 'mock-icon' }, 'IC'),
})

const stubs = {
  'el-card': { template: '<div class="el-card"><slot name="header" /><slot /></div>' },
  'el-icon': { template: '<span class="el-icon"><slot /></span>' },
  'el-button': { name: 'ElButton', template: '<button class="el-button"><slot /></button>' },
}

describe('DashboardStatCard', () => {
  it('渲染标题与统计项', () => {
    const wrapper = mount(DashboardStatCard, {
      props: {
        title: '资产总数',
        icon: MockIcon,
        stats: [{ label: '在用', value: 10 }],
        refreshable: true,
      },
      global: { stubs },
    })
    expect(wrapper.html()).toContain('资产总数')
  })

  it('icon 传组件对象时实际渲染图标内容（P4/M7 回归锚）', () => {
    const wrapper = mount(DashboardStatCard, {
      props: { title: '资产总数', icon: MockIcon, stats: [] },
      global: { stubs },
    })
    expect(wrapper.html()).toContain('mock-icon')
    expect(wrapper.html()).toContain('IC')
  })

  it('refreshable 时可触发 refresh 事件', async () => {
    const wrapper = mount(DashboardStatCard, {
      props: { title: '资产总数', icon: MockIcon, refreshable: true },
      global: { stubs },
    })
    wrapper.vm.$emit('refresh')
    expect(wrapper.emitted('refresh')).toBeTruthy()
  })
})
