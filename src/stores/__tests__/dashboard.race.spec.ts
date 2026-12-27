/**
 * @file dashboard Store 趋势请求竞态行为锁（C-21 补漏专项，2026-12-27）
 * @module stores/__tests__/dashboard.race
 * @description
 *   独立行为锁，不触碰带 TECHNICAL_DEBT 标记的 dashboard.spec.ts。
 *   与 dashboard.lifecycle.spec.ts 的「趋势请求竞态」两用例存在部分重叠（场景①），
 *   本文件净新增覆盖：
 *   - 场景②：新请求先返回、旧请求后返回不覆盖（lifecycle 未覆盖此方向）
 *   - 场景③：过期错误不触发 ElMessage.error 且不关闭新请求 loading，随后新请求成功落地
 *     （lifecycle 仅断言 logError 未调用，未断言 ElMessage.error，未覆盖后续新请求成功）
 *   断言面差异如实登记于 complete-patterns.md C-21 补漏段。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'
import { setActivePinia, createPinia } from 'pinia'
import { useDashboardStore } from '../dashboard'

vi.mock('@/api/dashboard', () => ({
  dashboardAPI: {
    getDashboardOverview: vi.fn(),
    getRecentOutAssets: vi.fn(),
    getRecentRecycleAssets: vi.fn(),
    getAssetTrend: vi.fn(),
    getDepartmentDistribution: vi.fn(),
    getAssetTypeDistribution: vi.fn(),
    getExpiringAssets: vi.fn(),
    getMaintenanceReminders: vi.fn(),
  },
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}))

vi.mock('@/utils/logger', () => ({
  logError: vi.fn(),
  logWarn: vi.fn(),
}))

/** deferred helper：控制异步请求的返回顺序 */
function createDeferred<T>() {
  let resolve!: (v: T) => void
  let reject!: (e: unknown) => void
  const promise = new Promise<T>((res, rej) => {
    resolve = res
    reject = rej
  })
  return { promise, resolve, reject }
}

describe('DashboardStore 趋势请求竞态行为锁（C-21 补漏）', () => {
  let store: ReturnType<typeof useDashboardStore>

  beforeEach(() => {
    vi.resetAllMocks()
    setActivePinia(createPinia())
    store = useDashboardStore()
  })

  it('场景①：旧请求先返回不写旧数据、不关闭新请求 loading；新请求返回后写新数据并清 loading', async () => {
    const { dashboardAPI } = await import('@/api/dashboard')
    const d1 = createDeferred<never>()
    const d2 = createDeferred<never>()
    vi.mocked(dashboardAPI.getAssetTrend)
      .mockReturnValueOnce(d1.promise)
      .mockReturnValueOnce(d2.promise)

    const p1 = store.fetchAssetTrend()
    const p2 = store.fetchAssetTrend()
    expect(store.trendLoading).toBe(true)

    // 旧请求（d1）先返回：不写数据、不关 loading
    d1.resolve([{ date: '2026-01-01', count: 1 }] as never)
    await p1
    expect(store.assetTrend).toEqual([])
    expect(store.trendLoading).toBe(true)

    // 新请求（d2）返回：写新数据、清 loading
    const latestData = [{ date: '2026-01-02', count: 2 }] as never
    d2.resolve(latestData)
    await p2
    expect(store.assetTrend).toEqual(latestData)
    expect(store.trendLoading).toBe(false)
  })

  it('场景②（净新增）：新请求先返回、旧请求后返回不覆盖新结果', async () => {
    const { dashboardAPI } = await import('@/api/dashboard')
    const d1 = createDeferred<never>()
    const d2 = createDeferred<never>()
    vi.mocked(dashboardAPI.getAssetTrend)
      .mockReturnValueOnce(d1.promise)
      .mockReturnValueOnce(d2.promise)

    const p1 = store.fetchAssetTrend()
    const p2 = store.fetchAssetTrend()

    // 新请求（d2）先返回：写新数据、清 loading
    const latestData = [{ date: '2026-01-02', count: 2 }] as never
    d2.resolve(latestData)
    await p2
    expect(store.assetTrend).toEqual(latestData)
    expect(store.trendLoading).toBe(false)

    // 旧请求（d1）后返回：不覆盖新结果、loading 保持 false
    d1.resolve([{ date: '2026-01-01', count: 1 }] as never)
    await p1
    expect(store.assetTrend).toEqual(latestData)
    expect(store.trendLoading).toBe(false)
  })

  it('场景③（净新增）：旧请求先失败不触发 ElMessage.error、不关闭新请求 loading；随后新请求成功落地', async () => {
    const { dashboardAPI } = await import('@/api/dashboard')
    const { ElMessage } = await import('element-plus')
    const d1 = createDeferred<never>()
    const d2 = createDeferred<never>()
    vi.mocked(dashboardAPI.getAssetTrend)
      .mockReturnValueOnce(d1.promise)
      .mockReturnValueOnce(d2.promise)

    const p1 = store.fetchAssetTrend()
    const p2 = store.fetchAssetTrend()

    // 旧请求（d1）先失败：不触发 ElMessage.error、不关新 loading
    // .rejects 先挂避免未处理拒绝；旧 Promise 仍按现有契约拒绝
    d1.reject(new Error('stale'))
    await expect(p1).rejects.toThrow('stale')
    expect(ElMessage.error).not.toHaveBeenCalled()
    expect(store.trendLoading).toBe(true)

    // 随后新请求（d2）成功落地：写数据、清 loading
    const latestData = [{ date: '2026-01-02', count: 2 }] as never
    d2.resolve(latestData)
    await p2
    expect(store.assetTrend).toEqual(latestData)
    expect(store.trendLoading).toBe(false)
  })
})
