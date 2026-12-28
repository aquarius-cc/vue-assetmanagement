import { describe, it, expect, vi, beforeEach } from 'vitest'

const { mockRequest, mockUnwrapResponse, mockClearCacheByPattern } = vi.hoisted(() => ({
  mockRequest: {
    get: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    post: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    put: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    patch: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
    delete: vi.fn().mockResolvedValue({ code: 0, data: {}, message: '' }),
  },
  mockUnwrapResponse: vi.fn(
    async (promise: Promise<{ code: number; data: unknown; message: string }>) => {
      const res = await promise
      if (res.code !== 0) throw new Error(res.message || '请求失败')
      return res.data
    },
  ),
  mockClearCacheByPattern: vi.fn(),
}))

vi.mock('@/api/index', () => ({
  request: mockRequest,
  unwrapResponse: mockUnwrapResponse,
  clearCacheByPattern: mockClearCacheByPattern,
}))

vi.mock('axios', () => ({
  isAxiosError: vi.fn((err: unknown) => err instanceof Error && 'response' in err),
}))

vi.mock('@/api/config', () => ({
  BASE_URL: 'https://api.test/api/v1',
}))

import { assetAPI } from '@/api/asset'

describe('assetAPI', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('getAssets calls GET /assets/assets/', async () => {
    await assetAPI.getAssets({ page: 1 })
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/', { page: 1 })
  })

  it('createAsset calls POST /assets/assets/', async () => {
    await assetAPI.createAsset({ asset_name: 'Test' } as never)
    expect(mockRequest.post).toHaveBeenCalledWith('/assets/assets/', { asset_name: 'Test' })
  })

  // 【ID-2/取键契约】入参实为 recordcode（后端 AssetViewSet lookup_field="recordcode"）
  it('getAssetByCode calls GET /assets/assets/{recordcode}/', async () => {
    await assetAPI.getAssetByCode('Asset-20260101-ABC12345')
    expect(mockRequest.get).toHaveBeenCalledWith(
      '/assets/assets/Asset-20260101-ABC12345/',
      undefined,
      true,
      300000,
    )
  })

  it('getAssetByCode 传 useCache:false 时透传 request.get 第三参（读写双跳，getByIdFresh 止血链）', async () => {
    await assetAPI.getAssetByCode('Asset-20260101-ABC12345', { useCache: false })
    expect(mockRequest.get).toHaveBeenCalledWith(
      '/assets/assets/Asset-20260101-ABC12345/',
      undefined,
      false,
      300000,
    )
  })

  it('updateAsset calls PUT /assets/assets/{recordcode}/ and strips recordcode from payload', async () => {
    await assetAPI.updateAsset({
      recordcode: 'Asset-20260101-ABC12345',
      asset_name: 'Updated',
    } as never)
    expect(mockRequest.put).toHaveBeenCalledWith('/assets/assets/Asset-20260101-ABC12345/', {
      asset_name: 'Updated',
    })
    // [AUD-55/BF-152] 写后列表精确失效（详情由拦截器按写 URL 覆盖）
    expect(mockClearCacheByPattern).toHaveBeenCalledWith('/assets/assets/?')
  })

  it('updateAsset throws when recordcode is missing', () => {
    expect(() => assetAPI.updateAsset({ asset_name: 'Test' } as never)).toThrow(
      'recordcode is required',
    )
  })

  it('deleteAsset calls DELETE /assets/assets/{recordcode}/', async () => {
    await assetAPI.deleteAsset('Asset-20260101-ABC12345')
    expect(mockRequest.delete).toHaveBeenCalledWith('/assets/assets/Asset-20260101-ABC12345/')
    // [AUD-55/BF-152] 写后列表精确失效（详情由拦截器按写 URL 覆盖）
    expect(mockClearCacheByPattern).toHaveBeenCalledWith('/assets/assets/?')
  })

  it('getAssetByName calls GET /assets/assets/get_asset_by_name/{name}/', async () => {
    await assetAPI.getAssetByName('Test Asset')
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/get_asset_by_name/Test%20Asset/')
  })

  it('searchAvailableAssets calls GET /assets/assets/search_available/', async () => {
    await assetAPI.searchAvailableAssets({ page: 1 })
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/search_available/', { page: 1 })
  })

  // 【BF-271 R4】完整 6 过滤键 + page 运行时透传（键集与后端 build_search_available_schema 白名单对齐）
  it('searchAvailableAssets 透传完整 6 过滤键', async () => {
    const params = {
      page: 1,
      asset_code: 'ZC001',
      asset_name: '测试资产',
      asset_specification: '规格A',
      asset_brand: '品牌B',
      asset_contract_code: 'HT001',
      asset_contract_name: '测试合同',
    }

    await assetAPI.searchAvailableAssets(params)

    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/search_available/', params)
  })

  it('searchAssets calls GET /assets/assets/search/', async () => {
    await assetAPI.searchAssets({ keyword: 'laptop' })
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/search/', { keyword: 'laptop' })
  })

  it('combineSearch calls GET /assets/assets/combine_search/', async () => {
    await assetAPI.combineSearch({ asset_name: 'laptop' })
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/combine_search/', {
      asset_name: 'laptop',
    })
  })

  it('getContractByAssetCode calls GET /assets/assets/contract_by_asset/{code}/', async () => {
    await assetAPI.getContractByAssetCode('A001')
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/contract_by_asset/A001/')
  })

  it('markAssetAsBroken calls POST /assets/assets/{code}/mark-broken/', async () => {
    await assetAPI.markAssetAsBroken('A001', { broken_reason: 'crack' })
    expect(mockRequest.post).toHaveBeenCalledWith('/assets/assets/A001/mark-broken/', {
      broken_reason: 'crack',
    })
  })

  it('markAssetAsBroken invalidates detail + list cache precisely (AUD-47)', async () => {
    await assetAPI.markAssetAsBroken('A001', { broken_reason: 'crack' })
    const patterns = mockClearCacheByPattern.mock.calls.map((c) => c[0] as string)
    // 现有详情失效
    expect(patterns).toContain('/assets/assets/A001/')
    // 新增列表精确失效 (先红锚: 修复前只清详情, 列表 key 5min 旧状态)
    expect(patterns).toContain('/assets/assets/?')
    // 未用宽前缀 /assets/assets/ (避免放大 AUD-55 过宽面)
    expect(patterns).not.toContain('/assets/assets/')
  })

  it('getCombinedDetails calls GET /assets/assets/combined_details/', async () => {
    await assetAPI.getCombinedDetails('A001')
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/combined_details/', {
      asset_code: 'A001',
    })
  })

  it('getAssetStatistics calls GET /assets/assets/statistics/', async () => {
    await assetAPI.getAssetStatistics()
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/statistics/')
  })

  it('getAssetHistory calls GET /assets/assets/{code}/history/', async () => {
    await assetAPI.getAssetHistory('A001')
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/A001/history/')
  })

  it('getAssetTimeline calls GET /assets/assets/{code}/timeline/', async () => {
    mockRequest.get.mockResolvedValueOnce({ code: 0, data: [], message: '' })
    await assetAPI.getAssetTimeline('A001')
    expect(mockRequest.get).toHaveBeenCalledWith('/assets/assets/A001/timeline/')
  })

  // 【A2 映射回归】后端 operation_log_selector.get_asset_status_timeline 返回
  // time/operation/operator/description/before_status/after_status，
  // 前端 AssetTimelineItem 消费 status/timestamp/operator_name —— 映射必须收敛在 API 层唯一出口
  it('getAssetTimeline 将后端 raw 字段映射为 AssetTimelineItem', async () => {
    mockRequest.get.mockResolvedValueOnce({
      code: 0,
      message: '',
      data: [
        {
          time: '2026-10-04T10:00:00+08:00',
          operation: '创建',
          operator: '张三',
          description: '新增资产',
          before_status: null,
          after_status: 'in_store',
        },
      ],
    })

    await expect(assetAPI.getAssetTimeline('A001')).resolves.toEqual([
      {
        status: 'in_store',
        timestamp: '2026-10-04T10:00:00+08:00',
        description: '新增资产',
        operator_name: '张三',
      },
    ])
  })

  it('getAssetTimeline after_status 为空时回退 before_status', async () => {
    mockRequest.get.mockResolvedValueOnce({
      code: 0,
      message: '',
      data: [
        {
          time: '2026-10-05T09:00:00+08:00',
          operation: '出库',
          operator: '李四',
          description: '领用出库',
          before_status: 'in_store',
          after_status: null,
        },
      ],
    })

    const res = await assetAPI.getAssetTimeline('A001')
    expect(res[0].status).toBe('in_store')
    expect(res[0].timestamp).toBe('2026-10-05T09:00:00+08:00')
    expect(res[0].operator_name).toBe('李四')
  })

  it('getAssetTimeline data 非数组时降级为空数组（Array.isArray 兜底）', async () => {
    mockRequest.get.mockResolvedValueOnce({ code: 0, data: {}, message: '' })
    await expect(assetAPI.getAssetTimeline('A001')).resolves.toEqual([])
  })

  it('batchDeleteAssets calls POST /assets/assets/batch-delete/', async () => {
    await assetAPI.batchDeleteAssets(['A001', 'A002'])
    expect(mockRequest.post).toHaveBeenCalledWith('/assets/assets/batch-delete/', {
      ids: ['A001', 'A002'],
    })
  })

  it('batchCreateAssets calls POST /assets/assets/batch-create/', async () => {
    await assetAPI.batchCreateAssets([{ asset_name: 'X' } as never])
    expect(mockRequest.post).toHaveBeenCalledWith('/assets/assets/batch-create/', {
      items: [{ asset_name: 'X' }],
    })
    // [AUD-55/BF-152] 写后列表精确失效（拦截器按写 URL 够不到列表 key）
    expect(mockClearCacheByPattern).toHaveBeenCalledWith('/assets/assets/?')
  })

  it('getQrCodeImageUrl returns BASE_URL-prefixed image URL without HTTP call', () => {
    expect(assetAPI.getQrCodeImageUrl('RC001')).toBe(
      'https://api.test/api/v1/assets/assets/RC001/qr-code-image/',
    )
    expect(mockRequest.get).not.toHaveBeenCalled()
  })
})
