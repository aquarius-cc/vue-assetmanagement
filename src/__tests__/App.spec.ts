/** [批次4 S9①] App.vue 挂载覆盖（零测试资产补测）：根路由视图渲染 + 暗色模式初始化 */
import { mount } from '@vue/test-utils'
import { describe, it, expect, vi } from 'vitest'
import { createPinia } from 'pinia'

vi.mock('@/composables/useDarkMode', () => ({ useDarkMode: vi.fn() }))
// [P1/A-2] App.vue 现消费 auth store（authInitTransient 横幅状态）与 useRouter（重试跳转）：
// 根组件冒烟测试提供 Pinia（storeToRefs 依赖真实 store）与 router stub（importOriginal 保留
// 其余 vue-router 导出，仅覆盖 useRouter），避免 getActivePinia() 抛错与 useRouter 未注入告警
vi.mock('vue-router', async (importOriginal) => {
  const actual = await importOriginal<typeof import('vue-router')>()
  return { ...actual, useRouter: () => ({ replace: vi.fn(), push: vi.fn(), go: vi.fn() }) }
})

import { useDarkMode } from '@/composables/useDarkMode'
import App from '../App.vue'

describe('App', () => {
  it('挂载即初始化暗色模式并渲染路由视图', () => {
    const wrapper = mount(App, { shallow: true, global: { plugins: [createPinia()] } })
    expect(useDarkMode).toHaveBeenCalled()
    expect(wrapper.html()).toContain('router-view')
  })
})
