/**
 * @file 资产分组展开表格列表状态 Composable
 * @module composables/useGroupedAssetList
 * @description
 *   F2 主入口：承载「汇总分页」并组合明细缓存与级联三态两个子职责。
 *   按 FR-6（Composable ≤200 逻辑行）拆为：
 *     - composables/useGroupChildrenCache  —— 展开态 + 组内明细分页缓存
 *     - composables/useGroupedAssetSelection —— 组级三态 ↔ 明细行选择
 *
 *   核心契约：
 *   - I-1 数量语义：`asset_count` ≡ `asset_codes.length` ≡ 组内明细条数，前端零计算
 *   - R-1 组键透传：`group_key` 原样回传，前端不解析、不重建、不补 null
 *   - 重置语义：筛选变更 / 汇总翻页 → 清空明细缓存 + 展开态；选中集按 asset_code 平铺留存
 *   - 单条组：`asset_count === 1` **同样默认折叠**（BF-078 取消 F2 自动展开，一律由用户手动展开）
 *
 * @callers
 *   - components/assetmanagement/AssetGroupedExpandTable.vue（F3 表格组件，待落地）
 * @dependsOn
 *   - api/asset: getGroupedAssets / getGroupChildren（FR-3 API 收敛唯一入口）
 *   - composables/useGroupChildrenCache: 组内明细懒加载缓存
 *   - composables/useGroupedAssetSelection: 级联三态选择
 */
import { ref, type ComputedRef, type Ref } from 'vue'
import { assetAPI } from '@/api/asset'
import { logError } from '@/utils/logger'
import { notifyCallerError } from '@/utils/errorHandler'
import { useGroupChildrenCache } from './useGroupChildrenCache'
import { useGroupedAssetSelection } from './useGroupedAssetSelection'
import type { AssetDetail, AssetGroupQueryParams, AssetGroupSummary } from '@/types/asset'
import { createRequestSequence } from '@/utils/requestSequence'

/** 可配置的组尺寸（缺省值与后端分页默认值一致） */
export interface GroupedAssetListOptions {
  /** 汇总每页条数，默认 20 */
  pageSize?: number
  /** 组内每页条数，默认 20 */
  childPageSize?: number
}

/** Composable 返回值 */
export interface GroupedAssetListReturn {
  summaries: Ref<AssetGroupSummary[]>
  summaryTotal: Ref<number>
  summaryLoading: Ref<boolean>
  currentPage: Ref<number>
  pageSize: Ref<number>
  childPageSize: Ref<number>
  expandedKeys: Ref<string[]>
  selectedCodes: Ref<string[]>
  selectedGroupKeys: ComputedRef<string[]>
  search: (filters?: AssetGroupQueryParams) => Promise<void>
  reload: () => Promise<void>
  changePage: (page: number) => Promise<void>
  isExpanded: (groupKey: string) => boolean
  setExpanded: (groupKey: string, expanded: boolean) => Promise<void>
  toggleExpand: (groupKey: string) => Promise<void>
  childrenOf: (groupKey: string) => AssetDetail[]
  childrenPage: (groupKey: string) => number
  isLoadingChildren: (groupKey: string) => boolean
  hasMoreChildren: (groupKey: string) => boolean
  loadMoreChildren: (groupKey: string) => Promise<void>
  goToChildPage: (groupKey: string, page: number) => Promise<void>
  isGroupChecked: (groupKey: string) => boolean
  isGroupIndeterminate: (groupKey: string) => boolean
  toggleGroupSelection: (groupKey: string) => void
  setGroupSelection: (groupKey: string, assetCodes: string[]) => void
  isRowSelected: (assetCode: string) => boolean
  toggleRowSelection: (assetCode: string) => void
  clearSelection: () => void
}

/**
 * 资产分组展开表格列表状态 Composable
 *
 * @example
 * ```ts
 * const {
 *   summaries,
 *   search,
 *   toggleExpand,
 *   toggleGroupSelection,
 * } = useGroupedAssetList({ pageSize: DEFAULT_PAGE_SIZE })
 * ```
 */
export function useGroupedAssetList(options: GroupedAssetListOptions = {}): GroupedAssetListReturn {
  const summaries = ref<AssetGroupSummary[]>([])
  const summaryTotal = ref(0)
  const summaryLoading = ref(false)
  const currentPage = ref(1)
  const pageSize = ref(options.pageSize ?? 20)
  const childPageSize = ref(options.childPageSize ?? 20)

  /** 当前筛选条件（闭包持有，翻页时复用；不作为响应式暴露） */
  let lastFilters: AssetGroupQueryParams = {}

  // [M-22] 汇总请求序号：仅最新请求的响应写入状态，丢弃慢响应防止翻页/筛选竞态覆盖
  // 范式同 createEntityStore listRequestSeq
  const summaryRequestSeq = createRequestSequence()

  // [AUD-48] 回滚锚：最近一次成功加载的页码；新查询前重置为 1（失败回 1 而非旧页）
  let lastLoadedPage = 1

  const cache = useGroupChildrenCache({ childPageSize, getFilters: () => lastFilters })
  const selection = useGroupedAssetSelection(summaries)

  /** 拉取汇总分页 */
  const fetchSummaries = async (): Promise<void> => {
    const seq = summaryRequestSeq.next()
    summaryLoading.value = true
    try {
      const response = await assetAPI.getGroupedAssets({
        ...lastFilters,
        page: currentPage.value,
        page_size: pageSize.value,
      })
      if (!summaryRequestSeq.isCurrent(seq)) return // 过期响应：被更新请求取代，跳过状态写回
      summaries.value = response.results
      summaryTotal.value = response.count
      lastLoadedPage = currentPage.value // [AUD-48] 成功锚定
    } catch (error) {
      if (!summaryRequestSeq.isCurrent(seq)) return // 过期响应：跳过错误清空
      logError('composables/useGroupedAssetList', '[分组汇总]', error)
      // [M-RC-09] 单出口：AxiosError 由拦截器已提示，仅非 AxiosError 弹一次
      notifyCallerError(error, '加载资产分组汇总失败')
      summaries.value = []
      summaryTotal.value = 0
      // [AUD-48] 回滚乐观写的页码到最近成功页：失败页不被早退守卫锁死, 可重试
      currentPage.value = lastLoadedPage
    } finally {
      if (summaryRequestSeq.isCurrent(seq)) summaryLoading.value = false
    }
  }

  /** 执行筛选查询（回到第 1 页 + 清空明细缓存与展开态） */
  const search = async (filters?: AssetGroupQueryParams): Promise<void> => {
    lastFilters = filters ?? {}
    currentPage.value = 1
    lastLoadedPage = 1 // [AUD-48] 新查询重置锚：搜索失败回第 1 页
    cache.reset()
    await fetchSummaries()
  }

  /**
   * 保当前筛选刷新：回到第 1 页 + 清空明细缓存与展开态，不改写 lastFilters。
   * M-04/AUD-22：refresh 出口专用——fetchSummaries/cache 经闭包读现值，
   * 避免复用 search() 的清筛选重置语义（lastFilters 唯一写入口仍是 search）
   */
  const reload = async (): Promise<void> => {
    currentPage.value = 1
    lastLoadedPage = 1 // [AUD-48] 刷新回第 1 页，重置锚
    cache.reset()
    await fetchSummaries()
  }

  /** 切换汇总页码（清空明细缓存与展开态；选中集按 asset_code 平铺留存） */
  const changePage = async (page: number): Promise<void> => {
    // [S1 契约] 调用方分页器必须单向绑定（:page / :current-page）：EP 先 emit
    // update:current-page 再 emit current-change（pagination.mjs:168-171），双向绑定
    // 会让 ref 在守卫前被写回 → 本函数早退、请求不发出、cache.reset() 不执行。
    // 单向绑定使守卫与 emit 时序解耦，两种顺序均成立。
    if (page === currentPage.value) return
    currentPage.value = page
    cache.reset()
    await fetchSummaries()
  }

  return {
    summaries,
    summaryTotal,
    summaryLoading,
    currentPage,
    pageSize,
    childPageSize,
    expandedKeys: cache.expandedKeys,
    selectedCodes: selection.selectedCodes,
    selectedGroupKeys: selection.selectedGroupKeys,
    search,
    reload,
    changePage,
    isExpanded: cache.isExpanded,
    setExpanded: cache.setExpanded,
    toggleExpand: cache.toggleExpand,
    childrenOf: cache.childrenOf,
    childrenPage: cache.childrenPage,
    isLoadingChildren: cache.isLoadingChildren,
    hasMoreChildren: cache.hasMoreChildren,
    loadMoreChildren: cache.loadMoreChildren,
    goToChildPage: cache.goToChildPage,
    isGroupChecked: selection.isGroupChecked,
    isGroupIndeterminate: selection.isGroupIndeterminate,
    toggleGroupSelection: selection.toggleGroupSelection,
    setGroupSelection: selection.setGroupSelection,
    isRowSelected: selection.isRowSelected,
    toggleRowSelection: selection.toggleRowSelection,
    clearSelection: selection.clearSelection,
  }
}
