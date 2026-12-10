/**
 * @file 资产编码 → recordcode 解析（仪表盘告警跳转与快速扫码共用的单一实现，DR-1/DR-2）
 * @module composables/useAssetCodeResolver
 * @exports
 *   - useAssetCodeResolver: resolve(assetCode) → recordcode | null
 * @callers
 *   - components/DashboardPage.vue: 到期/维护提醒跳转（P3/C-1）
 *   - components/commoncomponents/AssetQuickScan.vue: 扫码直达（原内部两态助手收编）
 * @dependsOn
 *   - stores/assetStore: getById（recordcode 直查）/ combineSearch（asset_code 精确组合搜索）
 * @description
 *   背景（P3/C-1）：后端 dashboard_selector 的到期/维护提醒只返回物理 asset_code，
 *   而 BasicAssetDetails 以 query.code 作 recordcode 取数（ID-2 取键契约）——直接
 *   携带 asset_code 跳转会查无此资产。本 composable 复用 AssetQuickScan 既有解析链：
 *   ① 入参按 recordcode 直查（getById）；② 未命中按 asset_code 精确组合搜索取唯一
 *   结果的 recordcode；多条/零条返回 null 由调用方提示，不猜测。
 */
import { useAssetStore } from '@/stores/assetStore'

export function useAssetCodeResolver() {
  const assetStore = useAssetStore()

  /**
   * 解析资产编码为 recordcode。
   * @param assetCode 物理资产编码（或已是 recordcode 的输入）
   * @returns recordcode；未解析出唯一结果时 null（调用方负责提示）
   */
  const resolve = async (assetCode: string): Promise<string | null> => {
    // 态 1：按 recordcode 直查（ID-2：getById 入参实为 recordcode）
    const direct = await assetStore.getById(assetCode)
    if (direct) return assetCode

    // 态 2：按 asset_code 精确组合搜索，取唯一结果的 recordcode
    const resp = await assetStore.combineSearch({ asset_code: assetCode, page_size: 10 })
    const results = resp?.results ?? []
    if (results.length === 1) return results[0].recordcode
    // 多条/零条：不猜测，交调用方提示
    return null
  }

  return { resolve }
}
