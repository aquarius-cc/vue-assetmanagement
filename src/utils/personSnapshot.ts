/**
 * @file 人员快照 fallback 工具（DR-1 单源）
 * @module utils/personSnapshot
 * @exports
 *   - pickWithSnapshot: 活数据优先、快照兜底；两侧皆空落 ''
 * @callers
 *   - components/componentsdetails/detils/basicAssetDetailExport.ts
 *   - composables/useAssetInfoCards.ts
 *   - composables/useAssetExtendedInfoCards.ts
 * @dependsOn
 *   （无）
 * @note
 *   前端 helper 末级 ''（导出/卡片展示语义）；与后端 _person_name_with_snapshot
 *   末级 None（SerializerMethodField schema 语义）保持分离，勿合并。
 */

/**
 * 活数据优先、快照兜底；两侧皆空落 ''。
 * 参数显式含 undefined：ColumnConfig<AssetDetail>.formatter 的 row 虽为 AssetDetail，
 * 但可选链取值在严格模式下推断为 string | null | undefined。
 */
export const pickWithSnapshot = (
  live: string | null | undefined,
  snapshot: string | null | undefined,
): string => live || snapshot || ''
