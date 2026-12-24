/**
 * @file 可报废资产列表管理（状态为 in_use/recycled_pending/broken/lost）
 * @module composables/useScrapableAssets
 * @callers
 *   - components/componentsdetails/detils/detilschildcomponents/ScrapableAssetsSearch.vue
 * @dependsOn
 *   - composables/usePagedList: 通用分页逻辑
 *   - stores/assetStore: combineSearch API
 */
import { useAssetStore } from '@/stores/assetStore'
import { AssetCurrentStatus, type AssetDetail } from '@/types/asset'
import { usePagedList, type PagedListReturn } from './usePagedList'

/** 保留类型别名以兼容外部引用 */
export type UseScrapableAssetsReturn = PagedListReturn<AssetDetail>

/** 【BF-252/2.4】可报废四态单源枚举组合（线格式仍为逗号串，键面收敛至 AssetCurrentStatus） */
const SCRAPABLE_STATUSES = [
  AssetCurrentStatus.IN_USE,
  AssetCurrentStatus.RECYCLED_PENDING,
  AssetCurrentStatus.BROKEN,
  AssetCurrentStatus.LOST,
]

/**
 * 可报废资产列表 Composable
 * 查询资产状态为 in_use / recycled_pending / broken / lost 的资产
 */
export function useScrapableAssets(): UseScrapableAssetsReturn {
  const assetStore = useAssetStore()

  return usePagedList<AssetDetail>({
    tag: 'useScrapableAssets',
    errorMessage: '加载可报废资产列表失败',
    fixedParams: { asset_current_status__in: SCRAPABLE_STATUSES.join(',') },
    fetcher: (params) =>
      assetStore.combineSearch(params as unknown as Record<string, string | number>),
  })
}
