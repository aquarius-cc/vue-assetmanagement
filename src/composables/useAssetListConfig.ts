/**
 * @file 资产列表页搜索字段、分页 store 配置与 Excel 导出列配置
 * @module composables/useAssetListConfig
 * @exports
 *   - useAssetListConfig: 资产列表页完整配置工厂
 * @callers
 *   - components/componentsdetails/AssetContentDetails.vue
 * @dependsOn
 *   - composables/usePaginationSearch: 分页搜索框架
 *   - composables/useExcelExport: Excel 导出列配置引用
 *   - composables/useAssetSearchOptions: 搜索栏下拉选项数据源
 *   - constants/assetGroupedFilters: 分组筛选键白名单与字段剔除口径
 *   - stores/assetStore: 资产数据与搜索 API
 *   - utils/excelExporter: 列配置类型
 *   - utils/Format: 状态/类型映射
 *   - types/common: 搜索字段配置类型
 */
import { computed } from 'vue'
import type { PaginationSearchConfig } from '@/composables/usePaginationSearch'
import type { ColumnConfig } from '@/utils/excelExporter'
import type { SearchFieldConfig } from '@/types/common'
import { useAssetStore } from '@/stores/assetStore'
import type { AssetDetail } from '@/types/asset'
import { assetCurrentStatusMapping } from '@/utils/Format'
import { useAssetSearchOptions } from '@/composables/useAssetSearchOptions'
import { isGroupedFieldDropped } from '@/constants/assetGroupedFilters'
import { DEFAULT_PAGE_SIZE } from '@/utils/pagination'
import {
  filterPurchasePriceColumns,
  usePurchasePriceVisibility,
} from '@/composables/usePurchasePriceVisibility'

/** 资产列表配置入参 */
export interface AssetListConfigOptions {
  /**
   * 分组展开模式开关（缺省 false，与组件 prop 同口径）
   *
   * true 时才加载仓库下拉选项：平铺主列表无仓库筛选字段，无条件加载等于
   * 每次进入资产页多一次无用请求。
   */
  enableGrouping?: boolean
}

export function useAssetListConfig(options: AssetListConfigOptions = {}) {
  const assetStore = useAssetStore()
  // [BF-237 口径①] 采购单价可见性判定单源（对称后端 can_view_asset_purchase_price）。
  // spec 层统一 mock usePurchasePriceVisibility（而非各消费方分别 mock usePermission）。
  const { canViewPurchasePrice } = usePurchasePriceVisibility()
  const {
    assetTypeOptions,
    assetTypeRecordcodeOptions,
    storageOptions,
    loadAssetTypeOptions,
    loadStorageOptions,
  } = useAssetSearchOptions({ enableGrouping: options.enableGrouping ?? false })

  // ===== 搜索栏字段配置 =====
  const searchFields = computed<SearchFieldConfig[]>(() => [
    { key: 'asset_code', label: '编码', type: 'text', placeholder: '资产编码', span: 4 },
    { key: 'asset_name', label: '名称', type: 'text', placeholder: '资产名称', span: 4 },
    { key: 'asset_brand', label: '品牌', type: 'text', placeholder: '品牌名称', span: 4 },
    {
      key: 'asset_specification',
      label: '型号规格',
      type: 'text',
      placeholder: '型号规格',
      span: 4,
    },
    {
      key: 'asset_type_category',
      label: '资产分类',
      type: 'select',
      options: assetTypeOptions.value,
      span: 4,
    },
    {
      key: 'asset_current_status',
      label: '当前状态',
      type: 'select',
      options: Object.entries(assetCurrentStatusMapping).map(([value, label]) => ({
        label,
        value,
      })),
      span: 4,
    },
    {
      key: 'asset_contract_name',
      label: '合同名称',
      type: 'text',
      placeholder: '合同名称',
      span: 4,
    },
    { key: 'asset_contract', label: '合同编码', type: 'text', placeholder: '合同编码', span: 4 },
  ])

  /**
   * 分组展开模式的搜索字段集（9 项）
   *
   * 与平铺 `searchFields`（8 项）的差异只有两处，均为分组端点的值空间要求：
   *   ① 剔除 `asset_type_category`（见 constants/assetGroupedFilters 的剔除理由：
   *      与 `asset_type_recordcode` 同表近义，同屏两个下拉会选出矛盾组合得空集）
   *   ② 新增 `asset_type_recordcode` / `asset_storage_recordcode` 两个下拉
   * 其余 7 项**直接复用平铺定义**（不复制第二份字面量，DR-1）。
   */
  const groupedSearchFields = computed<SearchFieldConfig[]>(() => [
    ...searchFields.value.filter((field) => !isGroupedFieldDropped(field.key)),
    {
      key: 'asset_type_recordcode',
      label: '资产类型',
      type: 'select',
      options: assetTypeRecordcodeOptions.value,
      span: 4,
    },
    {
      key: 'asset_storage_recordcode',
      label: '仓库',
      type: 'select',
      options: storageOptions.value,
      span: 4,
    },
  ])

  // ===== SmartListContainer store 配置 =====
  const storeConfig: PaginationSearchConfig<AssetDetail> = {
    store: {
      getList: async (params) => {
        const response = await assetStore.getList(params)
        // [P4/D-3] 过期响应（createEntityStore [I-8]/M-16 返回 undefined）→ skipWrite 透传：
        // 旧实现 results 取 [] 而 count 仍取共享 assetStore.pagination.total → 空列表配非零总数。
        // 现与 ContactsView 同构：过期时 skipWrite:true + 空 results/count，消费方（loadList）
        // 跳过 total 写回，tableData 由 store.list computed 保留现有数据。
        if (response === undefined) return { skipWrite: true, results: [], count: 0 }
        return {
          count: assetStore.pagination.total,
          results: response,
          next: null,
          previous: null,
        }
      },
      pagination: {
        page: {
          get: () => assetStore.pagination.page,
          set: (val: number) => {
            assetStore.pagination.page = val
          },
        },
        page_size: {
          get: () => assetStore.pagination.page_size,
          set: (val: number) => {
            assetStore.pagination.page_size = val
          },
        },
        total: {
          get: () => assetStore.pagination.total,
          set: (val: number) => {
            assetStore.pagination.total = val
          },
        },
      },
      list: computed(() => assetStore.list),
      loading: computed(() => assetStore.loading),
      refreshFlag: computed(() => assetStore.refreshFlag),
      setRefreshFlag: (flag: boolean) => assetStore.setRefreshFlag(flag),
    },
    search: {
      performSearch: async (keyword: string, page: number, page_size: number) => {
        const response = await assetStore.searchAssets({ keyword, page, page_size })
        return {
          count: response.count,
          results: response.results as unknown as AssetDetail[],
        }
      },
      performSearchWithParams: async (
        params: Record<string, string>,
        page: number,
        page_size: number,
      ) => {
        const response = await assetStore.combineSearch({ ...params, page, page_size })
        return {
          count: response.count,
          results: response.results as unknown as AssetDetail[],
        }
      },
    },
    defaultPageSize: DEFAULT_PAGE_SIZE,
    // [BF-268] 资产平铺列表后端手读 ?keyword=（asset_view.py:151），
    // 显式设 searchParamName 使列表搜索键与导出取参键对齐（默认 'search' 会失配）。
    searchParamName: 'keyword',
    messages: {
      loadFailed: '加载资产列表失败',
      searchFailed: '搜索资产失败',
      invalidPage: '页码超出范围，已跳转至最后一页',
    },
  }

  // ===== Excel 导出列配置 =====
  // [BF-237 口径①] 单价列按可见性过滤：非 system_admin 不渲染「单价」导出列。
  // 基线数组保留全部列声明（与后端过声明同构），过滤只发生在 computed 求值时。
  const _allExportColumns: ColumnConfig<AssetDetail>[] = [
    { title: '资产编码', key: 'asset_code', default: '' },
    { title: '资产名称', key: 'asset_name', default: '' },
    { title: '型号规格', key: 'asset_specification', default: '' },
    { title: '品牌', key: 'asset_brand', default: '' },
    { title: '单位', key: 'asset_unit', default: '' },
    {
      title: '单价',
      key: 'asset_purchase_price',
      default: '',
      formatter: (v: unknown) => String(v ?? '0'),
    },
    { title: '实物数量', key: 'asset_purchase_number', default: '' },
    { title: '采购日期', key: 'asset_purchase_date', default: '' },
    { title: '质保期（年）', key: 'asset_warranty_period', default: '0' },
    { title: '录入日期', key: 'asset_entry_date', default: '' },
    { title: '当前使用状态', key: 'asset_current_status', default: '' },
    // 【A-9】列表行由 AssetListSerializer 输出，asset_type_code 不在字段内（导出恒为空）；
    // 改为反规范输出的 asset_type_name（分类名称）
    { title: '资产分类', key: 'asset_type_name', default: '' },
    // 【BF-081】以下 5 列对齐 AssetListSerializer 实际输出字段（原平铺 asset_*_code/*_jobcode
    // 不在列表行内，导出恒空）：合同/仓库取反规范编码列；列表行无工号数据（后端零改动前提），
    // 人员 3 列改为输出对应姓名列，标题随数据改为「XX人姓名」。
    { title: '录入人姓名', key: 'entry_person_name', default: '' },
    { title: '合同编码', key: 'contract_code', default: '' },
    { title: '申请人姓名', key: 'applicant_name', default: '' },
    { title: '保管人姓名', key: 'manager_name', default: '' },
    { title: '使用地点', key: 'asset_using_location', default: '' },
    { title: '仓库编码', key: 'storage_code', default: '' },
    { title: '资产描述', key: 'asset_description', default: '' },
  ]
  const exportColumns = computed(() =>
    filterPurchasePriceColumns(_allExportColumns, canViewPurchasePrice.value),
  )

  return {
    searchFields,
    /** 【B 批】分组展开模式的搜索字段集（9 项，剔除分类键、新增类型/仓库键） */
    groupedSearchFields,
    storeConfig,
    exportColumns,
    assetStore,
    /** 【A-9】资产分类下拉选项加载（页面 onMounted 自动调用，测试中可手动 await） */
    loadAssetTypeOptions,
    /** 【B 批】仓库下拉选项加载（仅 `enableGrouping=true` 时 onMounted 自动调用） */
    loadStorageOptions,
  }
}
