import { describe, it, expect, vi, beforeEach } from 'vitest'
import { MemoryCache, namespaceOf } from '@/api/cache'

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

import { invalidateAssetCache, invalidateAssetListCache } from '@/api/assetCache'
import { repairAssetAPI } from '@/api/repairAsset'
import { damagedAssetAPI } from '@/api/damagedAsset'

describe('MemoryCache', () => {
  let cache: MemoryCache

  beforeEach(() => {
    vi.useFakeTimers()
    cache = new MemoryCache(5)
  })

  it('stores and retrieves a value', () => {
    cache.set('key1', 'value1')
    expect(cache.get('key1')).toBe('value1')
  })

  it('returns undefined for missing key', () => {
    expect(cache.get('nonexistent')).toBeUndefined()
  })

  it('returns undefined for expired entry', () => {
    cache.set('key1', 'value1', 1000)
    vi.advanceTimersByTime(1001)
    expect(cache.get('key1')).toBeUndefined()
  })

  it('clears all entries', () => {
    cache.set('key1', 'value1')
    cache.set('key2', 'value2')
    cache.clear()
    expect(cache.get('key1')).toBeUndefined()
    expect(cache.get('key2')).toBeUndefined()
  })

  it('clears expired entries', () => {
    cache.set('key1', 'value1', 1000)
    cache.set('key2', 'value2', 5000)
    vi.advanceTimersByTime(1500)
    cache.clearExpired()
    expect(cache.get('key1')).toBeUndefined()
    expect(cache.get('key2')).toBe('value2')
  })

  it('clears by URL pattern', () => {
    cache.set('/assets/assets/?page=1', 'data1')
    cache.set('/assets/contracts/?page=1', 'data2')
    cache.set('/assets/assets/?page=2', 'data3')
    cache.clearByPattern('/assets/assets/')
    expect(cache.get('/assets/assets/?page=1')).toBeUndefined()
    expect(cache.get('/assets/assets/?page=2')).toBeUndefined()
    expect(cache.get('/assets/contracts/?page=1')).toBe('data2')
  })

  it('pattern "/assets/assets/?" hits only list keys, not detail/statistics (AUD-47 三点式)', () => {
    cache.set('/assets/assets/?page=1', 'list1')
    cache.set('/assets/assets/?page=2', 'list2')
    cache.set('/assets/assets/A999/', 'other-detail')
    cache.set('/assets/assets/statistics/?page=1', 'stats')
    cache.clearByPattern('/assets/assets/?')
    // ① 列表 key 全被清
    expect(cache.get('/assets/assets/?page=1')).toBeUndefined()
    expect(cache.get('/assets/assets/?page=2')).toBeUndefined()
    // ② 他资产详情 key 保留 (不误清)
    expect(cache.get('/assets/assets/A999/')).toBe('other-detail')
    // ③ statistics 等聚合端点 key 保留 (不放大 AUD-55 过宽面)
    expect(cache.get('/assets/assets/statistics/?page=1')).toBe('stats')
  })

  it('evicts oldest entry when maxSize is reached', () => {
    const smallCache = new MemoryCache(2)
    smallCache.set('a', 1)
    smallCache.set('b', 2)
    smallCache.set('c', 3) // should evict 'a'
    expect(smallCache.get('a')).toBeUndefined()
    expect(smallCache.get('b')).toBe(2)
    expect(smallCache.get('c')).toBe(3)
  })

  it('uses default TTL of 5 minutes', () => {
    cache.set('key1', 'value1')
    vi.advanceTimersByTime(299_999)
    expect(cache.get('key1')).toBe('value1')
    vi.advanceTimersByTime(1)
    expect(cache.get('key1')).toBeUndefined()
  })

  // ---------- [M-13] 失效代际与竞态安全写入（[P1/A-4] 全局/命名空间双代际语义） ----------

  // [P1/A-4] 改写：getEpoch() 只反映 clear()（登出全废）；clearByPattern 自增的是
  // pattern 所属 namespace 的代际（getGeneration），不再触碰全局 epoch
  it('[M-13/A-4] 代际自增边界：clear 增全局代际；clearByPattern 只增所属 namespace 代际；clearExpired 与过期 get 不增', () => {
    cache.set('a', 1)
    expect(cache.getEpoch()).toBe(0)
    cache.clearByPattern('a')
    expect(cache.getEpoch()).toBe(0) // 全局代际不变（局部失效）
    expect(cache.getGeneration('a')).toBe(1) // namespaceOf('a')='a' 代际 +1
    cache.set('b', 2)
    cache.clear()
    expect(cache.getEpoch()).toBe(1) // clear 全废：全局代际 +1
    expect(cache.getGeneration('a')).toBe(2) // 全局+namespace 叠加（登出全废语义保持）
    cache.set('c', 3, 1000)
    vi.advanceTimersByTime(1001)
    cache.clearExpired()
    expect(cache.get('c')).toBeUndefined()
    expect(cache.getEpoch()).toBe(1) // 过期删除非正确性失效，代际不变
    expect(cache.getGeneration('c')).toBe(1)
  })

  it('[M-13/A-4] setIfFresh 代际不符 → 拒绝写入，条目不得回填', () => {
    const g0 = cache.getGeneration('k')
    cache.clearByPattern('k') // namespace 'k' 代际 +1（模拟在途期间的写后失效）
    expect(cache.setIfFresh('k', 'stale', g0, Date.now(), 'k')).toBe(false)
    expect(cache.get('k')).toBeUndefined()
  })

  it('[M-13/A-4] setIfFresh 存在更新鲜条目 → 拒绝写入，保留先至值', () => {
    cache.set('k', 'fresh') // 先至条目（timestamp = now）
    const g = cache.getGeneration('k')
    expect(cache.setIfFresh('k', 'stale', g, Date.now() - 1000, 'k')).toBe(false)
    expect(cache.get('k')).toBe('fresh')
  })

  it('[M-13/A-4] setIfFresh 条目已过期 → 允许写入新值', () => {
    cache.set('k', 'old', 1000)
    vi.advanceTimersByTime(1001)
    const g = cache.getGeneration('k')
    expect(cache.setIfFresh('k', 'new', g, Date.now(), 'k')).toBe(true)
    expect(cache.get('k')).toBe('new')
  })

  // ---------- [P1/A-4] 命名空间代际隔离（三条验收用例） ----------

  it('[A-4·1] 写 A 资源不废 B 资源在途 GET（命名空间隔离）', () => {
    // B 资源在途 GET 发起时取快照
    const gB = cache.getGeneration('assets/contracts')
    // A 资源写请求触发失效（不同 namespace）
    cache.clearByPattern('/assets/assets/RC-1/mark-broken/')
    expect(cache.getGeneration('assets/assets')).toBe(1) // A 的 namespace 已自增
    // B 的在途回填不受影响
    expect(
      cache.setIfFresh(
        '/assets/contracts/?page=1',
        'b-data',
        gB,
        Date.now() - 10,
        'assets/contracts',
      ),
    ).toBe(true)
    expect(cache.get('/assets/contracts/?page=1')).toBe('b-data')
  })

  it('[A-4·2] namespace 首次写入前发生写请求，在途 GET 仍被拒（补正5：从 pattern 推导，不依赖现有 key）', () => {
    // 缓存为空（该 namespace 尚无任何 key）时发起在途 GET
    const g = cache.getGeneration('assets/assets')
    expect(cache.get('/assets/assets/?page=1')).toBeUndefined() // 确认无 key
    // 写请求到达：clearByPattern 找不到任何匹配 key，但代际必须自增
    cache.clearByPattern('/assets/assets/')
    // 在途旧 GET 的回填被拒（旧实现因无 key 可命中而漏废——本用例锁死修复）
    expect(
      cache.setIfFresh('/assets/assets/?page=1', 'stale', g, Date.now() - 10, 'assets/assets'),
    ).toBe(false)
    expect(cache.get('/assets/assets/?page=1')).toBeUndefined()
  })

  it('[A-4·3] clearByPattern 列表 pattern：同 namespace 在途 GET 被拒，他记录详情 key 不被删（对齐 :82-95 删除语义）', () => {
    cache.set('/assets/assets/?page=1', 'list1')
    cache.set('/assets/assets/RC-2/?', 'detail-other')
    const g = cache.getGeneration('assets/assets') // 列表 GET 在途快照
    cache.clearByPattern('/assets/assets/?') // 只清列表 pattern
    // 删除语义：列表 key 被清，详情 key 保留
    expect(cache.get('/assets/assets/?page=1')).toBeUndefined()
    expect(cache.get('/assets/assets/RC-2/?')).toBe('detail-other')
    // 代际语义：同 namespace（assets/assets）在途 GET 回填被拒
    expect(
      cache.setIfFresh('/assets/assets/?page=2', 'stale', g, Date.now() - 10, 'assets/assets'),
    ).toBe(false)
  })

  // ---------- [P1/A-4] namespaceOf 纯函数规则 ----------

  it('[A-4] namespaceOf：去 query/首尾斜杠取前两段；0 段空串；1 段取该段', () => {
    expect(namespaceOf('/assets/assets/?page=1')).toBe('assets/assets')
    expect(namespaceOf('/assets/assets/RC-1/mark-broken/')).toBe('assets/assets') // 与列表同族
    expect(namespaceOf('/users/employees/')).toBe('users/employees')
    expect(namespaceOf('/users/departments/')).toBe('users/departments') // 与 employees 分离
    expect(namespaceOf('/notifications/')).toBe('notifications') // 1 段取该段
    expect(namespaceOf('?')).toBe('') // 0 段 → 空串（由全局 epoch 覆盖）
    expect(namespaceOf('')).toBe('')
    expect(namespaceOf('/assets/assets')).toBe('assets/assets') // 无 query 无尾斜杠
  })
})

describe('M-RC-08 状态写后失效', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('repair 成功后精确失效详情+列表 key（getAssetByCode 二次调用打网）', async () => {
    await repairAssetAPI.repairAsset('RC-1', {} as never)
    expect(mockClearCacheByPattern).toHaveBeenCalledWith('/assets/assets/RC-1/')
    expect(mockClearCacheByPattern).toHaveBeenCalledWith('/assets/assets/?')
  })

  it('表单 asset_recordcode 为空 → 降级宽失效，不得静默跳过（damaged 可选字段常态）', async () => {
    await damagedAssetAPI.createDamagedAsset({
      asset_recordcode: null,
      damaged_asset_number: 1,
    } as never)
    expect(mockClearCacheByPattern).toHaveBeenCalledWith('/assets/assets/')
    expect(mockClearCacheByPattern).not.toHaveBeenCalledWith('/assets/assets/RC-1/')
  })

  it('invalidateAssetCache 空值（undefined/空串/null）均走宽失效', () => {
    invalidateAssetCache(undefined)
    invalidateAssetCache('')
    invalidateAssetCache(null)
    expect(mockClearCacheByPattern).toHaveBeenCalledTimes(3)
    expect(mockClearCacheByPattern).toHaveBeenNthCalledWith(1, '/assets/assets/')
    expect(mockClearCacheByPattern).toHaveBeenNthCalledWith(2, '/assets/assets/')
    expect(mockClearCacheByPattern).toHaveBeenNthCalledWith(3, '/assets/assets/')
  })

  it('[M-13] invalidateAssetListCache() 恰产列表 pattern（P0-3 同构，禁止宽清）', () => {
    invalidateAssetListCache()
    expect(mockClearCacheByPattern).toHaveBeenCalledTimes(1)
    expect(mockClearCacheByPattern).toHaveBeenCalledWith('/assets/assets/?')
  })

  it('打网语义（MemoryCache 模式实证）：repair 精确两 pattern 联合清空详情与列表 key', () => {
    const c = new MemoryCache()
    c.set('/assets/assets/RC-1/?', 'detail-old')
    c.set('/assets/assets/?page=1', 'list-old')
    c.set('/assets/assets/RC-2/?', 'other-detail')
    c.clearByPattern('/assets/assets/RC-1/')
    c.clearByPattern('/assets/assets/?')
    // 详情 key 被清 → 二次 getAssetByCode cache miss 打网
    expect(c.get('/assets/assets/RC-1/?')).toBeUndefined()
    // 列表 key 被清
    expect(c.get('/assets/assets/?page=1')).toBeUndefined()
    // 他资产详情不误伤
    expect(c.get('/assets/assets/RC-2/?')).toBe('other-detail')
  })
})
