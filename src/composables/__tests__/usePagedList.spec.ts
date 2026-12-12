/** [P6-1] usePagedList 三场景加固（S1/S4 回归锚，零正则、零快照）。
 *
 * 断言纪律：mock 必须捕获型——fetcher 为 vi.fn，断言从 mock.calls 取回参数；
 * 裸 vi.fn() 正是原假绿成因（调用在但参数错也判绿）。
 * 三场景：① changePage 保留筛选（lastExtraParams 沿用）② 同页不发请求（等值守卫）
 * ③ search 省略参数清空旧词回第 1 页（S4 修复语义）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

vi.mock('@/utils/logger', () => ({ logError: vi.fn(), logWarn: vi.fn() }))
vi.mock('@/utils/errorHandler', () => ({ notifyCallerError: vi.fn() }))

import { usePagedList } from '../usePagedList'

type Item = { id: number }

const makeItem = (id: number): Item => ({ id })

/** 捕获型 fetcher：调用记录即断言素材，响应固定成功。 */
function makeFetcher() {
  return vi.fn(async (params: Record<string, unknown>) => ({
    results: [makeItem(1)],
    count: 25,
    params,
  }))
}

describe('usePagedList 三场景（P6-1）', () => {
  let fetcher: ReturnType<typeof makeFetcher>

  beforeEach(() => {
    vi.clearAllMocks()
    fetcher = makeFetcher()
  })

  const setup = (fixedParams: Record<string, unknown> = {}) =>
    usePagedList<Item>({ fixedParams, fetcher, errorMessage: '加载失败', tag: 'test' })

  it('changePage 保留筛选：翻页请求携带 search 时设置的 extraParams', async () => {
    const { search, changePage } = setup()
    await search({ keyword: '资产', status: 'in_use' })
    fetcher.mockClear()

    await changePage(2)

    expect(fetcher).toHaveBeenCalledTimes(1)
    const lastCall = fetcher.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(lastCall.page).toBe(2)
    // 筛选保留：翻页不丢 search 设置的参数（lastExtraParams 沿用）
    expect(lastCall.keyword).toBe('资产')
    expect(lastCall.status).toBe('in_use')
  })

  it('同页不发请求：changePage 当前页码被等值守卫拦截', async () => {
    const { changePage } = setup()

    // 初始 currentPage=1，changePage(1) 命中守卫（page === currentPage.value）
    await changePage(1)

    expect(fetcher).not.toHaveBeenCalled()
  })

  it('search 省略参数清空旧词回第 1 页（S4）：翻页后 search() 回第 1 页且不带旧 keyword', async () => {
    const { search, changePage } = setup()
    await search({ keyword: '资产' })
    await changePage(2) // 先翻到第 2 页，带 keyword
    fetcher.mockClear()

    // S4 修复语义：search() 省略 extraParams = 清空条件（缓存重置为空对象）
    await search()

    expect(fetcher).toHaveBeenCalledTimes(1)
    const lastCall = fetcher.mock.calls.at(-1)?.[0] as Record<string, unknown>
    expect(lastCall.page).toBe(1)
    // 旧词已清：keyword 不在请求参数中（buildFilterParams 形态：空值不传键）
    expect(lastCall.keyword).toBeUndefined()
    // 翻页后新搜索重置锚：currentPage 回 1
    expect(lastCall.page_size).toBe(20)
  })
})
