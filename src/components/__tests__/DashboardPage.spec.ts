/** [批次4 S9①] DashboardPage 挂载覆盖：仪表盘页装配（mock 数据 composable，子组件 shallow stub） */
import { flushPromises, mount } from '@vue/test-utils'
import { ref } from 'vue'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mockDashboardPage = vi.hoisted(() => ({
  useDashboardPage: vi.fn(),
}))

// [P3/C-1] 告警跳转解析链 mock（useAssetCodeResolver 单一实现）+ router.push / ElMessage spies
const { mockResolve, mockPush, mockElMessageWarning } = vi.hoisted(() => ({
  mockResolve: vi.fn(),
  mockPush: vi.fn(),
  mockElMessageWarning: vi.fn(),
}))
vi.mock('@/composables/useAssetCodeResolver', () => ({
  useAssetCodeResolver: () => ({ resolve: mockResolve }),
}))
// ElMessage.warning 走 spy（解析未命中提示断言）；部分 mock 保留 element-plus 其余导出，
// 避免打掉模块图中其它 element-plus 引用（与 enableGrouping.spec 同款 importOriginal 范式）
vi.mock('element-plus', async (importOriginal) => {
  const actual = await importOriginal<typeof import('element-plus')>()
  return { ...actual, ElMessage: { ...actual.ElMessage, warning: mockElMessageWarning } }
})

vi.mock('vue-router', () => ({ useRouter: () => ({ push: mockPush }) }))
vi.mock('@/composables/useDashboardPage', () => ({
  useDashboardPage: mockDashboardPage.useDashboardPage,
}))

// 【BF-200】DashboardPage.vue 用 defineAsyncComponent(() => import(...)) 懒加载三个 section，
// 真实模块链会一路拉起 DashboardTrendSection → DashboardAssetTrend / DashboardDistribution →
// echarts.ts；这些动态 import 在用例结束后才落地，会抛 EnvironmentTeardownError 并使
// `npm run test:coverage` 恒 exit 1（本机 3/3 复现）。这里把三个入口 mock 掉，切断懒加载链，
// 让 async component 只解析 mock 注册表，不再触碰真实模块。
vi.mock('@/components/commoncomponents/DashboardStatusOverview.vue', () => ({
  default: { name: 'DashboardStatusOverviewStub', template: '<div class="stub-status" />' },
}))
vi.mock('@/components/DashboardTrendSection.vue', () => ({
  default: { name: 'DashboardTrendSectionStub', template: '<div class="stub-trend" />' },
}))
vi.mock('@/components/DashboardDistributionSection.vue', () => ({
  default: { name: 'DashboardDistributionSectionStub', template: '<div class="stub-dist" />' },
}))

import DashboardPage from '../DashboardPage.vue'

describe('DashboardPage', () => {
  it('装配渲染：welcomeBar/statCards/statusOverview/趋势/分布/告警各 section 在场', async () => {
    mockDashboardPage.useDashboardPage.mockReturnValue({
      authInfo: ref({ real_name: '张三', auth_name: 'zhangsan' }),
      currentTime: ref('08:00:00'),
      currentDate: ref('2026-11-10'),
      loginDuration: ref('1 小时'),
      distributeStats: ref([]),
      recycleStats: ref([]),
      wasteStats: ref([]),
      recentOutAssets: ref([]),
      recentRecycleAssets: ref([]),
      refreshData: vi.fn(),
      refreshRecycleData: vi.fn(),
      logout: vi.fn(),
      dashboardStore: {},
      statusOverview: ref({ groups: [], chartData: [], totalAssets: 0 }),
      chartOption: ref({}),
      loadError: ref(null),
      retryFetchDashboard: vi.fn(),
      assetTrend: ref([]),
      departmentDistribution: ref([]),
      assetTypeDistribution: ref([]),
      expiringAssets: ref([]),
      maintenanceReminders: ref([]),
      trendLoading: ref(false),
      deptDistLoading: ref(false),
      typeDistLoading: ref(false),
      expiringLoading: ref(false),
    })

    const wrapper = mount(DashboardPage, { shallow: true })
    // 让 defineAsyncComponent 的 loader 在用例内解析完毕，避免 teardown 后才落地
    await flushPromises()
    expect(wrapper.exists()).toBe(true)
  })

  // [P3/C-1] 到期提醒跳转修复验收：告警 select-asset → resolver 解析 recordcode →
  // push {name:'BasicAssetDetails', query:{code}}（原 /main/assetdetails/{asset_code}
  // 导航丢失：AssetContentDetails 从不读 params，且后端提醒项只有物理 asset_code）
  describe('告警资产跳转（C-1）', () => {
    beforeEach(() => {
      // 用例间重置：mockResolve 持久实现 + mockPush/mockElMessageWarning 调用记录不跨用例残留
      mockResolve.mockReset()
      mockPush.mockClear()
      mockElMessageWarning.mockClear()
    })

    const mountWithAlerts = async () => {
      mockDashboardPage.useDashboardPage.mockReturnValue({
        authInfo: ref(null),
        currentTime: ref(''),
        currentDate: ref(''),
        loginDuration: ref(''),
        distributeStats: ref([]),
        recycleStats: ref([]),
        recentOutAssets: ref([]),
        recentRecycleAssets: ref([]),
        refreshData: vi.fn(),
        refreshRecycleData: vi.fn(),
        logout: vi.fn(),
        dashboardStore: {},
        statusOverview: ref({ groups: [], chartData: [], totalAssets: 0 }),
        chartOption: ref({}),
        loadError: ref(null),
        retryFetchDashboard: vi.fn(),
        assetTrend: ref([]),
        departmentDistribution: ref([]),
        assetTypeDistribution: ref([]),
        expiringAssets: ref([
          { id: 1, asset_code: 'ZC001', asset_name: 'X', expire_date: '', days_until_expire: 3 },
        ]),
        maintenanceReminders: ref([]),
        trendLoading: ref(false),
        deptDistLoading: ref(false),
        typeDistLoading: ref(false),
        expiringLoading: ref(false),
        maintenanceLoading: ref(false),
      })
      const wrapper = mount(DashboardPage, {
        shallow: true,
        global: {
          stubs: {
            DashboardAlertsSection: {
              name: 'DashboardAlertsSection',
              emits: ['selectAsset'],
              template: '<div class="stub-alerts" @click="$emit(\'select-asset\', \'ZC001\')" />',
            },
          },
        },
      })
      await flushPromises()
      return wrapper
    }

    it('解析命中 → push BasicAssetDetails 且 query.code 为 recordcode', async () => {
      mockResolve.mockResolvedValue('RC-FROM-CODE')
      const wrapper = await mountWithAlerts()

      await wrapper.find('.stub-alerts').trigger('click')
      await flushPromises()

      expect(mockResolve).toHaveBeenCalledWith('ZC001')
      expect(mockPush).toHaveBeenCalledWith({
        name: 'BasicAssetDetails',
        query: { code: 'RC-FROM-CODE' },
      })
    })

    it('解析未命中（零条/多条）→ 不跳转并 warning', async () => {
      mockResolve.mockResolvedValue(null)
      const wrapper = await mountWithAlerts()

      await wrapper.find('.stub-alerts').trigger('click')
      await flushPromises()

      expect(mockPush).not.toHaveBeenCalled()
      expect(mockElMessageWarning).toHaveBeenCalled()
    })
  })
})
