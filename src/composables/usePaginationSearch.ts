/**
 * @file 通用分页搜索编排层，桥接 Store 与 usePaginationSearchState
 * @module composables/usePaginationSearch
 * @exports
 *   - usePaginationSearch: 分页搜索 composable
 *   - PaginationData: 分页数据类型
 *   - PaginationSearchConfig: 分页搜索配置类型
 * @callers
 *   - composables/useAssetListConfig: 资产列表配置
 *   - components/commoncomponents/SmartListContainer.vue
 * @dependsOn
 *   - composables/usePaginationSearchState: 搜索状态管理
 *   - utils/reactiveAccess: 3-way 响应式读写工具
 *   - stores/createEntityStore: PaginationQuery 类型
 */
import { ref, computed, nextTick, watch } from 'vue'
import type { Ref, ComputedRef } from 'vue'
import { ElMessage } from 'element-plus'
import { readReactive, writeReactive } from '@/utils/reactiveAccess'
import { PAGE_SIZE_OPTIONS, normalizePageSize } from '@/utils/pagination'
import { usePaginationSearchState, type SearchConfig } from './usePaginationSearchState'
import type { PaginationQuery } from '@/stores/createEntityStore'
import { logError } from '@/utils/logger'
import { notifyCallerError } from '@/utils/errorHandler'

// ======================== 常量定义 ========================

/**
 * [BF-268/DR-1] 关键词态查询参数默认键名（单源）。
 * 后端 DRF SearchFilter 与 useSmartListConfig 默认口径为 'search'；
 * 后端手读 ?keyword= 的页面（资产平铺、出库记录）显式设 searchParamName: 'keyword'。
 */
export const DEFAULT_SEARCH_PARAM_NAME = 'search'

// ======================== 类型定义 ========================

export interface PaginationData {
  page: number
  page_size: number
  total: number
  [key: string]: unknown
}

export interface PaginationSearchConfig<T> {
  store: {
    getList: (params: PaginationQuery) => Promise<
      | {
          count: number
          results: T[]
          total_pages?: number
          next?: string | null
          previous?: string | null
          /** [P4/D-3] stale 透传：底层 store 判定响应过期（返回 undefined）时置 true，
           * 消费方跳过 total/list 写回，保留现有数据（与 usePagedList.skipWrite 同契约） */
          skipWrite?: boolean
        }
      | undefined
    >
    pagination: PaginationRef
    list: ComputedRef<T[]> | T[] | (() => T[])
    loading: ComputedRef<boolean> | boolean | (() => boolean)
    refreshFlag?: boolean | Ref<boolean> | (() => boolean)
    setRefreshFlag?: (flag: boolean) => void
  }
  defaultPageSize?: number
  search?: SearchConfig<T>
  pageSizeOptions?: readonly number[]
  messages?: Partial<{ loadFailed?: string; searchFailed?: string; invalidPage?: string }>
  /**
   * [BF-268] 关键词态查询参数键名，列表搜索与导出取参共用（单源）。
   * 默认 'search'（DRF SearchFilter 与 useSmartListConfig 口径）；
   * 后端手读 ?keyword= 的页面（资产平铺、出库记录）显式设 'keyword'。
   */
  searchParamName?: string
}

interface PaginationRef {
  page: Ref<number> | number | { get: () => number; set: (val: number) => void }
  page_size: Ref<number> | number | { get: () => number; set: (val: number) => void }
  total: Ref<number> | number | { get: () => number; set: (val: number) => void }
}

// ======================== 主 Composable ========================

export function usePaginationSearch<T>(config: PaginationSearchConfig<T>) {
  const {
    store,
    search: searchConfig,
    pageSizeOptions = PAGE_SIZE_OPTIONS,
    searchParamName = DEFAULT_SEARCH_PARAM_NAME,
  } = config
  const messages = {
    loadFailed: '加载数据失败',
    searchFailed: '搜索失败',
    invalidPage: '页码超出范围，已跳转至最后一页',
    ...config.messages,
  }

  // ===== 分页状态（3-way 类型访问） =====
  const currentPage = computed({
    get: () => readReactive<number>(store.pagination.page) || 1,
    set: (val: number) => writeReactive(store.pagination.page, val),
  })
  const pageSize = computed({
    // [M-23] 就近吸附归一化：URL/残留态（经 createEntityStore:162 进入）可能携带
    // 已下线的非法档位（如 200/500），直接消费会产生「选了没生效」的请求与首帧
    // 显示异常。向下吸附至最近合法项（500→100、40→20），无合法项兜底 20。
    // [M-20] 归一化逻辑唯一实现下沉 utils/pagination.normalizePageSize（DR-1）
    get: () =>
      normalizePageSize(readReactive<number>(store.pagination.page_size) || 20, pageSizeOptions),
    set: (val: number) => writeReactive(store.pagination.page_size, val),
  })
  const total = computed(() => readReactive<number>(store.pagination.total) || 0)
  const loading = ref(false)
  const error = ref<string | null>(null)

  // ===== 数据获取（必须在 usePaginationSearchState 之前声明） =====
  const updateTotal = (count: number) => writeReactive(store.pagination.total, count)

  const getStoreList = (): T[] => readReactive<T[]>(store.list) || []

  const loadList = async (page: number, page_size: number) => {
    try {
      loading.value = true
      error.value = null
      const response = await store.getList({ page, page_size })
      // [P4/D-3] stale 透传：response 为 undefined 或 skipWrite=true 时跳过 total 写回，
      // 保留现有 pagination.total（避免「过期响应 → count 取共享 total → 空列表配非零总数」）
      if (response && !response.skipWrite && typeof response === 'object' && 'count' in response) {
        updateTotal(response.count)
      }
    } catch (err) {
      logError('composables/usePaginationSearch', '[usePaginationSearch] Load list failed:', err)
      // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
      // [M-05] 修复双 toast：原先 notifyCallerError 之后又无条件 ElMessage.error，此处收敛
      notifyCallerError(err, messages.loadFailed)
      throw err
    } finally {
      loading.value = false
    }
  }

  // ===== 搜索状态（委托给 usePaginationSearchState） =====
  const {
    search,
    isSearching,
    searchResults,
    searchTotal,
    searchParams,
    performSearch,
    performSearchWithParams,
    clearSearch,
  } = usePaginationSearchState<T>({
    searchConfig,
    currentPage,
    pageSize,
    updateTotal,
    loadList,
    messages,
  })

  // ===== 搜索态路由（BF-083：参数态 / 关键词态 / 列表态唯一分流） =====
  // searchParams 与 search 互斥由入口保证：performSearch 清参、performSearchWithParams 全量覆写。
  const hasParamsSearch = () => Object.values(searchParams.value).some((v) => v && v.trim())

  /**
   * [BF-262] 当前生效的**筛选参数**单源（导出透传用，与搜索态分流同口径）。
   *
   * 合并规则与 ``runActiveSearch`` 一致：多参数态取 ``searchParams``（含 keyword 键
   * 时一并带出，performSearchWithParams :174-175 已把 keyword 写入两处）；否则
   * 关键词态取 ``search`` 并以 ``searchParamName`` 键承载（与列表搜索键同源，默认
   * 'search'）。空串/空白值剔除（与后端
   * ``_exact_filter_args`` 的「空串视为未传」口径对齐，asset_grouped_selector.py:177-181）。
   * 只读、不触发请求——供「导出当前筛选结果」取参与列表当前展示集对称。
   */
  const getCurrentFilterParams = (): Record<string, string> => {
    const out: Record<string, string> = {}
    const source = hasParamsSearch() ? searchParams.value : { [searchParamName]: search.value }
    for (const [key, value] of Object.entries(source)) {
      if (value && value.trim()) out[key] = value
    }
    return out
  }

  const runActiveSearch = async () => {
    if (hasParamsSearch()) {
      await performSearchWithParams({ ...searchParams.value })
    } else if (search.value.trim() && searchConfig) {
      await performSearch(search.value)
    } else {
      await loadList(currentPage.value, pageSize.value)
    }
  }

  /**
   * [M-37] EP 事件入口吞错：loadList/performSearch 失败时已 logError + ElMessage 统一提示，
   * 此处兜底捕获仅为阻断 unhandled rejection——EP 事件处理器与 void 调用不消费 rejection。
   */
  const swallowEntryRejection = (action: () => Promise<unknown>): Promise<void> =>
    action().then(
      () => undefined,
      () => undefined,
    ) // 入口吞错（M-37）：用户提示已由内层统一发出

  // ===== 表格数据 =====
  const tableData = computed(() => {
    const hasSearch =
      search.value.trim() || Object.values(searchParams.value).some((v) => v && v.trim())
    if (hasSearch && isSearching.value) return []
    if (hasSearch && !isSearching.value) return searchResults.value
    return getStoreList()
  })

  // ===== 分页操作 =====
  const handleSizeChange = (newSize: number) =>
    swallowEntryRejection(async () => {
      pageSize.value = newSize
      // [M-3] 统一语义：改每页条数回第 1 页（业界惯例，消解 EP size-change/current-change 双触发）
      currentPage.value = 1
      await nextTick()
      await runActiveSearch()
    })

  const handleCurrentChange = (newPage: number) =>
    swallowEntryRejection(async () => {
      currentPage.value = newPage
      await nextTick()
      const useSearchResults = hasParamsSearch() || (!!search.value.trim() && !!searchConfig)
      await runActiveSearch()
      const totalPages = Math.ceil(
        (useSearchResults ? searchTotal.value : total.value) / pageSize.value,
      )
      if (newPage > totalPages && totalPages > 0) {
        ElMessage.warning(`${messages.invalidPage}（${totalPages}）`)
        currentPage.value = totalPages
        await nextTick()
        await runActiveSearch()
      }
    })

  const resetToFirstPage = async () => {
    currentPage.value = 1
    clearSearch()
    // [I-2] 重置后必须真实加载第 1 页数据，否则表格停留在旧数据/空态
    await loadList(1, pageSize.value)
  }

  /**
   * [M-2] 搜索入口置 1 薄包装（用户触发的搜索必须从第 1 页开始）
   *
   * 仅置 1 + 委托 performSearchWithParams；翻页/刷新路径仍走 performSearchWithParams
   * 原型（不复位），避免破坏 BF-083 搜索态路由与 routing.spec 的翻页契约。
   */
  const searchWithReset = (params: Record<string, string>) => {
    currentPage.value = 1
    return swallowEntryRejection(() => performSearchWithParams(params))
  }

  const refreshCurrentPage = () => swallowEntryRejection(() => runActiveSearch())

  // ===== store loading =====
  const storeLoading = computed(() => readReactive<boolean>(store.loading) || false)

  // ===== refreshFlag 监听 =====
  if (store.refreshFlag !== undefined) {
    let isRefreshing = false
    watch(
      () => readReactive<boolean>(store.refreshFlag!),
      async (flag) => {
        if (!flag || isRefreshing) return
        isRefreshing = true
        try {
          await refreshCurrentPage()
        } catch (e) {
          logError('composables/usePaginationSearch', '[usePaginationSearch] refresh failed:', e)
        } finally {
          isRefreshing = false
          store.setRefreshFlag?.(false)
        }
      },
      { immediate: false },
    )
  }

  // ===== 返回 API（保持原有签名不变） =====
  return {
    currentPage,
    pageSize,
    search,
    searchParams,
    getCurrentFilterParams,
    total,
    isSearching,
    tableData,
    searchResults,
    searchTotal,
    storeLoading,
    handleSizeChange,
    handleCurrentChange,
    performSearch,
    performSearchWithParams,
    searchWithReset,
    loadList,
    resetToFirstPage,
    refreshCurrentPage,
    pageSizeOptions,
  }
}
