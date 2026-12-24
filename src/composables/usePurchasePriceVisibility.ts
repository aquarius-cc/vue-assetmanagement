/**
 * @file 采购单价字段级可见性判定（BF-237 口径①，前端单源）
 * @module composables/usePurchasePriceVisibility
 * @exports
 *   - usePurchasePriceVisibility: 采购单价可见性 composable（对称后端 core.permissions.can_view_asset_purchase_price）
 *   - PURCHASE_PRICE_FIELD_KEYS: 采购单价及其派生面的字段键白名单（剔除面唯一声明）
 *   - filterPurchasePriceColumns: 按可见性过滤列/卡片配置数组（纯函数，可注入判定值）
 * @callers
 *   - composables/useAssetListConfig（列表导出列 + 单价列）
 *   - components/componentsdetails/AssetContentDetails.vue（详情单价列）
 *   - composables/useAssetInfoCards（详情「资产单价」卡片）
 *   - components/componentsdetails/detils/basicAssetDetailExport.ts（客户端导出单价列）
 *   - composables/useGroupedAssetColumns（分组 price_display 列）
 * @dependsOn
 *   - composables/usePermission: isAdmin（isSuperuser 短路，与后端 get_user_role:80-81 对称）
 */
import { computed } from 'vue'
import { usePermission } from '@/composables/usePermission'

/**
 * 采购单价及其派生面的字段键（剔除面唯一声明，DR-1）。
 * 与后端 core/field_visibility.py 的 PURCHASE_PRICE_FIELDS 对称：
 * asset_purchase_price（列表/详情/导出/卡片）+ price_display（分组汇总派生展示串）
 * + estimated_value（BF-251 扩展：未登记资产预估价值，为 asset_purchase_price
 * 审批前同义字段，handlers.py:83 S1 审批直接写入，随口径①一并纳入剔除面）。
 */
export const PURCHASE_PRICE_FIELD_KEYS: readonly string[] = [
  'asset_purchase_price',
  'price_display',
  'estimated_value',
]

/**
 * 采购单价可见性（BF-237 口径①，2026-12-21 拍板）。
 *
 * 仅 system_admin 可见（含 is_superuser）；auditor / dept_manager / asset_admin /
 * regular_user 四角色在列表列、详情列、信息卡、客户端导出列、分组列一律不渲染。
 * 判定单源 usePermission().isAdmin（isSuperuser 短路），与后端
 * core.permissions.can_view_asset_purchase_price 严格对称——后端剔除响应字段，
 * 前端不渲染列/卡片，两侧同批拍板、不得各自解释。
 *
 * 测试友好：本 composable 是唯一读 authStore 的入口，spec 层统一 mock 本模块
 * （而非各消费方分别 mock usePermission），生产代码不为测试让路。
 */
export function usePurchasePriceVisibility() {
  const { isAdmin } = usePermission()
  const canViewPurchasePrice = computed(() => isAdmin.value)
  return { canViewPurchasePrice }
}

/**
 * 按可见性过滤列/卡片配置数组（纯函数）。
 *
 * 泛型约束为 `object` 而非 `Record<string, unknown>`：TableColumn / ColumnConfig /
 * InfoField 等接口无索引签名，强约束会令消费方被迫 `as unknown` 掩盖（type-check 红）。
 * 字段访问用类型安全的 `in` 判定，无需索引签名。
 *
 * @param items 列/卡片配置数组（含 prop/key/label 任一标识键）
 * @param canView 可见性判定值（由调用方从 usePurchasePriceVisibility 注入，
 *                便于 spec 层直接传布尔而无需 mock Pinia）
 * @returns 授权角色原数组；非授权角色剔除 PURCHASE_PRICE_FIELD_KEYS 命中的项
 *
 * 剔除而非掩码：威胁模型 §3.2/§3.3 与 backend-business-rules §4.6 已明确
 * 「遮罩仍属暴露，直接不返回」——前端同口径，非授权角色不渲染该列/卡片。
 */
export function filterPurchasePriceColumns<T extends object>(items: T[], canView: boolean): T[] {
  if (canView) return items
  return items.filter((item) => {
    const raw =
      'prop' in item && typeof (item as { prop?: unknown }).prop === 'string'
        ? (item as { prop: string }).prop
        : 'key' in item && typeof (item as { key?: unknown }).key === 'string'
          ? (item as { key: string }).key
          : 'label' in item && typeof (item as { label?: unknown }).label === 'string'
            ? (item as { label: string }).label
            : undefined
    return raw === undefined || !PURCHASE_PRICE_FIELD_KEYS.includes(raw)
  })
}
