/**
 * @file 内存缓存模块，提供通用的内存缓存功能
 * @module api/cache
 * @exports
 *   - namespaceOf: URL/模式 → 命名空间（前两段路径，DR-1 单一真源，cache/request 共用）
 *   - MemoryCache: 泛型内存缓存类
 * @callers
 *   - api/request.ts: 请求缓存
 * @dependsOn
 *   - 无外部依赖
 */

interface CacheEntry<T> {
  data: T
  timestamp: number
  ttl: number
}

/**
 * [P1/A-4] URL 或失效模式 → 命名空间（代际隔离粒度）。
 * 规则：去 `?` 及之后 → 去首尾 `/` → 按 `/` 切分去空 → 取前两段拼接。
 *   - `/assets/assets/?` 与 `/assets/assets/{rc}/mark-broken/` 同归 `assets/assets`
 *     （写 action 能废同族在途列表 GET）；
 *   - `/users/employees/` 与 `/users/departments/` 分离（避免写部门废掉在途员工列表）；
 *   - 0 段 → `''`（由全局 epoch 覆盖，clear() 全废语义）；1 段 → 该段；≥2 段 → 前两段。
 * 与 clearByPattern 的 pattern 同为 URL 路径形态，杜绝子串匹配错配。
 */
export function namespaceOf(path: string): string {
  const q = path.indexOf('?')
  const clean = (q >= 0 ? path.slice(0, q) : path).replace(/^\/+|\/+$/g, '')
  return clean.split('/').filter(Boolean).slice(0, 2).join('/')
}

export class MemoryCache<T = unknown> {
  private store = new Map<string, CacheEntry<T>>()
  private maxSize: number
  /**
   * [M-13] 全局失效代际：**仅 clear() 自增**（登出/换号全废语义，getEpoch 读取）。
   * [P1/A-4] 命名空间级失效改由 namespaceEpochs 承担（clearByPattern 按 pattern 所属
   * namespace 自增），避免「任一写请求作废所有在途 GET」导致缓存命中率接近 0。
   */
  private epoch = 0
  /** [P1/A-4] 命名空间级代际：namespace → 累计自增次数（clearByPattern 触发） */
  private namespaceEpochs = new Map<string, number>()

  constructor(maxSize = 100) {
    this.maxSize = maxSize
  }

  /** [M-13] 读取全局代际（仅 clear() 自增；命名空间代际请用 getGeneration） */
  getEpoch(): number {
    return this.epoch
  }

  /**
   * [P1/A-4] 读取某命名空间的当前代际 = 全局代际 + 该 namespace 的累计自增次数。
   * 读取方在发起请求前取快照，回填时比对；不一致说明该响应可能是失效前的快照。
   * ⚠️ 括号必需：`+` 优先级高于 `??`，缺括号会算成 (epoch + undefined) ?? 0 = NaN。
   */
  getGeneration(namespace: string): number {
    return this.epoch + (this.namespaceEpochs.get(namespace) ?? 0)
  }

  /** 设置缓存项，ttl 单位毫秒，默认 5 分钟 */
  set(key: string, data: T, ttl = 300_000): void {
    if (this.store.size >= this.maxSize) {
      const firstKey = this.store.keys().next().value
      if (firstKey !== undefined) {
        this.store.delete(firstKey)
      }
    }
    this.store.set(key, { data, timestamp: Date.now(), ttl })
  }

  /** 获取缓存项，过期返回 undefined */
  get(key: string): T | undefined {
    const item = this.store.get(key)
    if (!item) return undefined
    if (Date.now() - item.timestamp >= item.ttl) {
      this.store.delete(key)
      return undefined
    }
    return item.data
  }

  /** 清除全部缓存（全局代际自增，登出/换号全废；见 getEpoch/getGeneration） */
  clear(): void {
    this.epoch += 1
    this.store.clear()
  }

  /** 清除过期缓存 */
  clearExpired(): void {
    const now = Date.now()
    for (const [key, item] of this.store.entries()) {
      if (now - item.timestamp >= item.ttl) {
        this.store.delete(key)
      }
    }
  }

  /**
   * 按 URL 模式清除缓存。
   * [P1/A-4] 代际自增口径变更：
   *   - **无条件**对 pattern 所属 namespace 自增（从 pattern 本身推导，不依赖现有 key——
   *     修复「缓存为空时写请求找不到 key → 代际未自增 → 在途旧 GET 仍回填」的竞态）；
   *   - 不再自增全局 epoch（clearByPattern 是局部失效，非登出全废）。
   * 删除语义不变：仍按 `key.includes(pattern)` 精确清除匹配条目。
   */
  clearByPattern(pattern: string): void {
    const ns = namespaceOf(pattern)
    this.namespaceEpochs.set(ns, (this.namespaceEpochs.get(ns) ?? 0) + 1)
    for (const key of this.store.keys()) {
      if (key.includes(pattern)) {
        this.store.delete(key)
      }
    }
  }

  /**
   * [M-13] 竞态安全写入：仅当「请求期间未发生失效」且「无更新鲜条目」时落盘。
   * `>=` 为保守判定：同毫秒无法区分新旧时放弃写入（最坏多一次未命中，绝不写入旧数据）。
   * [P1/A-4] namespace 设为**必填**第 5 参：漏改的调用点会被 type-check 强制暴露，
   * 而非静默用空 namespace 比对导致测试假绿（fail-fast）。
   * @param requestGeneration 请求发起时的 getGeneration(namespace) 快照
   * @param requestStartedAt 请求发起时刻 Date.now()
   * @param namespace 该请求所属命名空间（namespaceOf(url) 结果，必填）
   * @returns 是否真正写入
   */
  setIfFresh(
    key: string,
    data: T,
    requestGeneration: number,
    requestStartedAt: number,
    namespace: string,
    ttl = 300_000,
  ): boolean {
    if (requestGeneration !== this.getGeneration(namespace)) return false
    const existing = this.store.get(key)
    if (existing !== undefined && existing.timestamp >= requestStartedAt) return false
    this.set(key, data, ttl)
    return true
  }
}
