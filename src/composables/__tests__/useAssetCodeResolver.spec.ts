/**
 * [BF-225/Step 2] useAssetCodeResolver 行为锚（P3/C-1 解析链锁定）
 *
 * 三态：① recordcode 直查命中原样返回；② 组合搜索唯一命中返回其 recordcode；
 * ③ 零条/多条不猜测返回 null（调用方提示）。
 */
import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockGetById, mockCombineSearch } = vi.hoisted(() => ({
  mockGetById: vi.fn(),
  mockCombineSearch: vi.fn(),
}))

vi.mock('@/stores/assetStore', () => ({
  useAssetStore: () => ({
    getById: mockGetById,
    combineSearch: mockCombineSearch,
  }),
}))

import { useAssetCodeResolver } from '../useAssetCodeResolver'

describe('useAssetCodeResolver', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('态1：recordcode 直查命中 → 原样返回入参，不再组合搜索', async () => {
    mockGetById.mockResolvedValueOnce({ recordcode: 'RC-001' })
    const { resolve } = useAssetCodeResolver()
    const result = await resolve('RC-001')
    expect(result).toBe('RC-001')
    expect(mockGetById).toHaveBeenCalledWith('RC-001')
    expect(mockCombineSearch).not.toHaveBeenCalled()
  })

  it('态2：直查未命中 → 组合搜索唯一命中返回其 recordcode', async () => {
    mockGetById.mockResolvedValueOnce(null)
    mockCombineSearch.mockResolvedValueOnce({
      results: [{ recordcode: 'RC-002' }],
      count: 1,
    })
    const { resolve } = useAssetCodeResolver()
    const result = await resolve('A-001')
    expect(result).toBe('RC-002')
    expect(mockCombineSearch).toHaveBeenCalledWith({ asset_code: 'A-001', page_size: 10 })
  })

  it('态3a：零条命中 → null（不猜测）', async () => {
    mockGetById.mockResolvedValueOnce(null)
    mockCombineSearch.mockResolvedValueOnce({ results: [], count: 0 })
    const { resolve } = useAssetCodeResolver()
    expect(await resolve('A-404')).toBeNull()
  })

  it('态3b：多条命中 → null（不猜测，交调用方提示）', async () => {
    mockGetById.mockResolvedValueOnce(null)
    mockCombineSearch.mockResolvedValueOnce({
      results: [{ recordcode: 'RC-A' }, { recordcode: 'RC-B' }],
      count: 2,
    })
    const { resolve } = useAssetCodeResolver()
    expect(await resolve('A-DUP')).toBeNull()
  })

  it('响应无 results 字段 → null（防御 undefined 解构）', async () => {
    mockGetById.mockResolvedValueOnce(null)
    mockCombineSearch.mockResolvedValueOnce(undefined)
    const { resolve } = useAssetCodeResolver()
    expect(await resolve('A-X')).toBeNull()
  })
})
