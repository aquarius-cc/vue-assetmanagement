/**
 * @file 通用分页列表 Composable
 * @module composables/usePagedList
 * @description
 *   抽取「分页状态 + 搜索缓存 + 翻页 + 重置」的公共逻辑，
 *   消除 useScrapableAssets / useWastedAssets / useRecyclableOutAssets 之间的代码重复（DR-1）。
 *
 * @callers
 *   - composables/useScrapableAssets（薄包装）
 *   - composables/useWastedAssets（薄包装）
 *   - composables/useRecyclableOutAssets（薄包装）
 */
import { type Ref, ref } from 'vue'
import { logError } from '@/utils/logger'
import { notifyCallerError } from '@/utils/errorHandler'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'
import { createRequestSequence } from '@/utils/requestSequence'

/** 分页列表 Composable 的配置项 */
export interface PagedListOptions<TItem> {
  /** 固定查询参数（如状态过滤），运行时与分页/搜索参数合并，优先级最高 */
  fixedParams: Record<string, unknown>
  /**
   * 实际请求函数
   * 入参为 { ...searchParams, ...fixedParams } 合并后的完整参数对象
   */
  fetcher: (
    params: Record<string, unknown>,
  ) => Promise<{ results: TItem[]; count: number; skipWrite?: boolean }>
  /** 请求失败时的提示文案 */
  errorMessage: string
  /** 日志标签 */
  tag: string
}

/** 分页列表 Composable 的统一返回值 */
export interface PagedListReturn<TItem> {
  list: Ref<TItem[]>
  loading: Ref<boolean>
  total: Ref<number>
  currentPage: Ref<number>
  pageSize: Ref<number>
  search: (extraParams?: Record<string, unknown>) => Promise<void>
  changePage: (page: number) => Promise<void>
  reset: () => void
  /** 刷新当前页（保持页码与筛选；供写操作后重载） */
  refresh: () => Promise<void>
}

/**
 * 通用分页列表 Composable
 *
 * @example
 * ```ts
 * const { list, loading, search, changePage } = usePagedList({
 *   tag: 'myList',
 *   errorMessage: '加载失败',
 *   fixedParams: { status: 'active' },
 *   fetcher: (params) => myAPI.getList(params as MyQuery),
 * })
 * ```
 */
export function usePagedList<TItem>(options: PagedListOptions<TItem>): PagedListReturn<TItem> {
  const { fixedParams, fetcher, errorMessage, tag } = options

  const list = ref([]) as unknown as Ref<TItem[]>
  const loading = ref(false)
  const total = ref(0)
  const currentPage = ref(1)
  const pageSize = ref(DEFAULT_PAGE_SIZE)

  let lastExtraParams: Record<string, unknown> = {}

  // [M-14] 请求序号：仅最新请求的响应写入状态，丢弃慢响应防止覆盖新数据
  // 范式同 createEntityStore listRequestSeq / dashboard trendRequestId
  const listRequestSeq = createRequestSequence()

  // [AUD-48] 回滚锚：最近一次成功加载的页码；新搜索前重置为 1（失败回 1 而非旧页）
  let lastLoadedPage = 1

  /** 内部请求方法 */
  const fetchList = async (params: Record<string, unknown>) => {
    const seq = listRequestSeq.next()
    loading.value = true
    try {
      const response = await fetcher({ ...params, ...fixedParams })
      if (!listRequestSeq.isCurrent(seq)) return // 过期响应：被更新请求取代，跳过状态写回
      // [S10/M-RC-13] stale 透传：底层 store 判定本次响应过期（返回 skipWrite）时
      // 跳过写回，保留现有表格数据（不把 undefined 翻译成权威空集）
      if (response.skipWrite) return
      list.value = response.results
      total.value = response.count
      lastLoadedPage = params.page as number // [AUD-48] 成功锚定
    } catch (error) {
      if (!listRequestSeq.isCurrent(seq)) return // 过期响应：同样跳过错误清空
      logError('composables/usePagedList', `[${tag}]`, error)
      // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
      notifyCallerError(error, errorMessage)
      list.value = []
      total.value = 0
      // [AUD-48] 回滚乐观写的页码到最近成功页：失败页不被早退守卫锁死, 可重试
      currentPage.value = lastLoadedPage
    } finally {
      if (listRequestSeq.isCurrent(seq)) loading.value = false
    }
  }

  /** 执行搜索：undefined/省略 = 清空条件（缓存重置为空对象）；沿用当前条件请用 refresh()。
   * [S4] 旧语义「沿用上次参数」致清空搜索框后仍带旧词请求，无法恢复全量列表。 */
  const search = async (extraParams: Record<string, unknown> = {}) => {
    lastExtraParams = extraParams
    currentPage.value = 1
    lastLoadedPage = 1 // [AUD-48] 新查询重置锚：搜索失败回第 1 页
    await fetchList({ page: currentPage.value, page_size: pageSize.value, ...lastExtraParams })
  }

  /** 切换页码 */
  const changePage = async (page: number) => {
    // [S1 契约] 调用方分页器必须单向绑定（:page / :current-page）：EP 先 emit
    // update:current-page 再 emit current-change（pagination.mjs:168-171），双向绑定
    // 会让 ref 在守卫前被写回 → 本函数早退、请求不发出。单向绑定使守卫与 emit
    // 时序解耦，两种顺序均成立。
    if (page === currentPage.value) return
    currentPage.value = page
    await fetchList({ page: currentPage.value, page_size: pageSize.value, ...lastExtraParams })
  }

  /** 重置所有状态 */
  const reset = () => {
    currentPage.value = 1
    total.value = 0
    list.value = []
    lastExtraParams = {}
  }

  /** [S10/M-14] 刷新当前页（保持页码与筛选；供写操作后重载，search 会重置页码故单列） */
  const refresh = async () => {
    await fetchList({ page: currentPage.value, page_size: pageSize.value, ...lastExtraParams })
  }

  return { list, loading, total, currentPage, pageSize, search, changePage, reset, refresh }
}
