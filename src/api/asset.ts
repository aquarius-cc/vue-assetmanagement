/**
 * @file 资产管理 API，提供资产的增删改查、状态变更、批量操作等接口
 * @module api/asset
 * @exports
 *   - assetAPI: 资产管理 API 对象（包含所有资产相关方法）
 *   - AssetBatchCreateResult: 批量创建资产响应类型
 * @callers
 *   - stores/assetStore: 资产状态管理
 *   - composables/useAssetListConfig: 资产列表配置
 *   - composables/useScrapableAssets: 可报废资产列表
 *   - composables/useWastedAssets: 已报废资产列表
 *   - composables/useExportableAssets: 可导出资产列表
 *   - composables/useGroupedAssetList: 资产分组展开表格列表状态
 *   - views/AssetLogsView: 资产日志视图
 *   - views/ScanAssetView: 资产扫描视图
 *   - views/RepairDoneView: 维修完成视图
 *   - views/RepairFailedView: 维修失败视图
 * @dependsOn
 *   - api/request.ts: 使用 request 实例
 *   - types/asset: 资产相关类型定义
 *   - types/contract: 合同相关类型定义
 *   - stores/createEntityStore: 批量删除结果类型
 *   - axios: 错误处理
 */
import { request, unwrapResponse, getBlob } from '@/api/index'
import { invalidateAssetCache, invalidateAssetListCache, writeThenInvalidate } from './assetCache'
import type { BlobDownload } from '@/api/request'
import { BASE_URL } from '@/api/config'
import { isAxiosError } from 'axios'
import type {
  Asset,
  AssetDetail,
  AssetCreateForm,
  AssetUpdateForm,
  AssetStatistics,
  AssetListResponse,
  AssetQueryParams,
  AssetListSimpleResponse,
  AssetGroupQueryParams,
  AssetGroupChildQueryParams,
  AssetGroupedListResponse,
  AssetGroupChildListResponse,
  AssetTimelineItem,
  SearchAvailableAssetsParams,
} from '@/types/asset'
import type { Contract } from '@/types/contract'
import type { BatchDeleteResult } from '@/stores/createEntityStore'
import type { BatchCreateResult } from '@/types/common'

/**
 * 批量创建资产响应
 * 对应后端 AssetViewSet.batch_create action 返回格式
 * fail_items 格式与后端BatchOperationMixin.batch_execute 对齐
 */
export type AssetBatchCreateResult = BatchCreateResult<AssetDetail, AssetCreateForm>

/**
 * [LR-01] 资产操作历史记录页
 * 对应 GET /api/v1/assets/assets/{asset_code}/history/ 返回的每条记录
 */
interface AssetHistoryItem {
  id: number
  operation_type: string
  operator_jobcode: string
  operator_name: string
  operation_time: string
  details: Record<string, unknown>
}

/**
 * 后端 AssetStatusTimelineView 的原始条目。
 * 来源：operation_log_selector.get_asset_status_timeline（operation_log_selector.py:88-96），
 * 返回键为 time / operation / operator / description / before_status / after_status。
 * 仅作 API 层映射源，禁止视图层直接消费。
 */
interface RawTimelineItem {
  time: string
  operation: string
  operator: string
  description: string | null
  before_status: string | null
  after_status: string | null
}

/**
 * 资产管理 API
 */
export const assetAPI = {
  /**
   * 获取资产列表
   * GET /api/v1/assets/assets/
   * 查询参数: page, page_size, status, asset_type, asset_storage_code, keyword, ordering
   */
  getAssets: (params?: AssetQueryParams): Promise<AssetListResponse> => {
    return unwrapResponse(request.get<AssetListResponse>('/assets/assets/', params))
  },

  /**
   * 创建资产
   * POST /api/assets/assets/
   *
   * 后端规则：
   * - asset_code 由后端自动生成
   * - 当 asset_purchase_number > 1 时，后端创建多条 Asset 记录
   * - 返回 List[AssetDetail]，单条时数组长度为 1
   *
   * 字段映射（前端 AssetCreateForm → 后端 AssetCreateSerializer）：
   * - asset_type → SlugRelatedField(slug_field='asset_type_code')
   * - asset_contract → SlugRelatedField(slug_field='contract_code')
   * - asset_storage → SlugRelatedField(slug_field='storage_code')
   * - asset_entry_person → SlugRelatedField(slug_field='employee_jobcode')
   * - asset_applicant → SlugRelatedField(slug_field='employee_jobcode')
   * - asset_manager → SlugRelatedField(slug_field='employee_jobcode')
   */
  createAsset: (data: AssetCreateForm): Promise<AssetDetail[]> => {
    return unwrapResponse(request.post<AssetDetail[]>('/assets/assets/', data))
  },

  /**
   * 获取资产详情
   * GET /api/assets/assets/{recordcode}/
   * 包含嵌套的关联对象（如 asset_type, asset_contract, asset_storage 等）
   *
   * 【ID-2/取键契约】后端 AssetViewSet lookup_field="recordcode"（asset_view.py:57），
   * detail 路由只认 recordcode 或数字 pk；函数名保留 getAssetByCode 以兼容 8+ 调用方，
   * 入参实为 recordcode。
   *
   * @param options 缓存选项（可选）：缺省 useCache=true / cacheTTL=5 分钟（行为不变）；
   *   传 { useCache: false } 时 request 层缓存读写双跳（getByIdFresh 止血链：编辑页打开即打网）
   */
  getAssetByCode: async (
    recordcode: string,
    options?: { useCache?: boolean; cacheTTL?: number },
  ): Promise<AssetDetail | null> => {
    try {
      return unwrapResponse(
        request.get<AssetDetail>(
          `/assets/assets/${recordcode}/`,
          undefined,
          options?.useCache ?? true, // 使用缓存（缺省）
          options?.cacheTTL ?? 300000, // 缓存时间 5 分钟
        ),
      )
    } catch (error) {
      // 使用 isAxiosError 守卫进行类型安全的错误处理
      if (isAxiosError(error) && error.response?.status === 404) {
        return null
      }
      throw error
    }
  },

  /**
   * 更新资产
   * PUT /api/assets/assets/{recordcode}/
   *
   * 【ID-2/取键契约】路由定位键为 recordcode（后端 lookup_field="recordcode"），
   * 必填校验与 URL 拼装均使用 data.recordcode，payload 剥离 recordcode 后发送。
   * 字段映射同 createAsset
   */
  updateAsset: (data: AssetUpdateForm): Promise<AssetDetail> => {
    if (!data.recordcode) {
      throw new Error('recordcode is required for update')
    }
    const { recordcode, ...payload } = data
    // [M-13] 详情 + 列表均在写成功后失效（原同步清列表，与写完成存在时序窗口）
    // 详情 pattern 为显式化新增：生产中该 key 此前由拦截器按写 URL 清，行为等价
    return writeThenInvalidate(
      request.put<AssetDetail>(`/assets/assets/${recordcode}/`, payload),
      () => invalidateAssetCache(recordcode),
    )
  },

  /**
   * 删除资产（软删除）
   * DELETE /api/assets/assets/{recordcode}/
   * 【ID-2/取键契约】路由定位键为 recordcode，入参实为 recordcode
   */
  deleteAsset: (recordcode: string): Promise<void> =>
    // [M-13] 同 updateAsset：详情 pattern 显式化 + 失效移入写完成后
    writeThenInvalidate(request.delete<void>(`/assets/assets/${recordcode}/`), () =>
      invalidateAssetCache(recordcode),
    ),

  /**
   * 按名称搜索资产
   * GET /api/assets/assets/get_asset_by_name/{name}/
   */
  getAssetByName: async (name: string): Promise<AssetListResponse | null> => {
    try {
      return unwrapResponse(
        request.get<AssetListResponse>(
          `/assets/assets/get_asset_by_name/${encodeURIComponent(name)}/`,
        ),
      )
    } catch (error) {
      // 使用 isAxiosError 守卫进行类型安全的错误处理
      if (isAxiosError(error) && error.response?.status === 404) {
        return null
      }
      throw error
    }
  },

  /**
   * 获取可用资产（状态为 in_store）
   * GET /api/assets/assets/search_available/
   *
   * 【BF-261 5-9】参数类型扩至后端 6 个运行时消费键（SearchAvailableAssetsParams，
   * 单源派生自 build_search_available_schema() 白名单）；此前仅 page/page_size 窄于运行时。
   * 【BF-271 R3】6 键运行时均按模糊匹配（icontains，asset_selector.py:232-244）——
   * 含 asset_contract_code（与 combineSearch 同名键的精确 recordcode 语义不同）。
   */
  searchAvailableAssets: (
    params?: SearchAvailableAssetsParams,
  ): Promise<AssetListSimpleResponse> => {
    return unwrapResponse(
      request.get<AssetListSimpleResponse>('/assets/assets/search_available/', params),
    )
  },

  /**
   * 全局搜索资产（使用后端search_assets action）
   * GET /api/assets/assets/search/
   *
   * 后端 AssetSelector.search_assets() 会：
   * - 过滤 is_deleted=False
   * - 预加载关联信息（asset_type, storage, contract 等）
   * - 支持多条件组合搜索
   *
   * @param params 搜索参数
   *   - keyword: 搜索关键词（匹配资产名称、编码等）
   *   - status: 资产状态筛选（in_store / in_use / recycled_pending / broken /
   *     repairing / lost / damaged / scrapped，取值见 statusMapping.ASSET_STATUS_MAP）
   *   - asset_type: 资产类型编码筛选
   *   - storage_code: 仓库编码筛选
   *   - contract_code: 合同编码筛选
   *   - page: 页码 （默认 1）
   *   - page_size: 每页条数 （默认 10）
   */
  searchAssets: (params: {
    keyword?: string
    status?: string
    asset_type?: string
    storage_code?: string
    contract_code?: string
    page?: number
    page_size?: number
  }): Promise<AssetListResponse> => {
    return unwrapResponse(request.get<AssetListResponse>('/assets/assets/search/', params))
  },

  /**
   * 联合搜索资产（多条件组合搜索）
   * GET /api/assets/assets/combine_search/
   *
   * 后端 CombineSearchSerializer 支持的参数：
   * - asset_name: 资产名称（模糊匹配）
   * - asset_specification: 型号规格（模糊匹配）
   * - asset_brand: 品牌（模糊匹配）
   * - asset_current_status: 当前状态（精确匹配）
   * - asset_type: 资产类型编码（精确匹配）
   * - asset_type_category: 资产分类（精确匹配）
   * - asset_storage: 仓库编码（精确匹配）
   * - asset_contract: 合同编码（模糊匹配）
   *
   * @param params 搜索参数
   */
  combineSearch: (params: {
    asset_code?: string
    asset_name?: string
    asset_specification?: string
    asset_brand?: string
    asset_current_status?: string
    asset_type?: string
    asset_type_category?: string
    asset_storage?: string
    /** 仓库名称（模糊匹配，ScrapableAssetsSearch「仓库」搜索框；与 asset_storage 精确编码语义不同） */
    asset_storage_name?: string
    asset_contract?: string
    /** 合同编码（精确匹配，ContractSelector 转 recordcode；与 asset_contract 模糊语义不同，两键并存不互斥） */
    asset_contract_code?: string
    /** 多状态过滤（逗号分隔字符串，如 'in_use,recycled_pending,broken,lost'；非法值被后端丢弃，全非法时返回空集） */
    asset_current_status__in?: string
    page?: number
    page_size?: number
  }): Promise<AssetListResponse> => {
    return unwrapResponse(request.get<AssetListResponse>('/assets/assets/combine_search/', params))
  },

  /**
   * 获取资产合同详情
   * GET /api/assets/assets/{asset_code}/contract/
   */
  getContractByAssetCode: (asset_code: string): Promise<Contract> => {
    return unwrapResponse(request.get<Contract>(`/assets/assets/contract_by_asset/${asset_code}/`))
  },

  /**
   * 标记资产为已损坏
   * POST /api/v1/assets/assets/{recordcode}/mark-broken/
   * 对应后端 AssetViewSet.mark_broken action
   * 注意：asset 由 URL 中的 recordcode 标识（lookup_field="recordcode"）
   */
  markAssetAsBroken: async (
    recordcode: string,
    data: {
      broken_reason?: string
      broken_description?: string
      broken_date?: string
    },
  ): Promise<Asset> =>
    // 存量已 await，纯收敛（[M-19]/[AUD-47] 语义保留）：产出 pattern（详情 + 列表，含顺序）
    // 与现状完全一致——mark-broken 是 action 端点，拦截器仅按写 URL 清缓存够不到详情/列表 key
    writeThenInvalidate(
      request.post<Asset>(`/assets/assets/${recordcode}/mark-broken/`, data),
      () => invalidateAssetCache(recordcode),
    ),

  /**
   * 获取资产组合详情
   * GET /api/assets/assets/combined_details/
   * 查询参数: asset_code (必填)
   */
  getCombinedDetails: (asset_code: string): Promise<AssetDetail> => {
    return unwrapResponse(
      request.get<AssetDetail>('/assets/assets/combined_details/', { asset_code }),
    )
  },

  /**
   * 获取资产统计信息
   * GET /api/assets/assets/statistics/
   */
  getAssetStatistics: (): Promise<AssetStatistics> => {
    return unwrapResponse(request.get<AssetStatistics>('/assets/assets/statistics/'))
  },

  /**
   * 获取资产操作历史
   * 对应 spec.md: GET /api/assets/assets/{code}/history/
   * @param asset_code 资产编码
   * @returns 操作历史列表
   */
  getAssetHistory: (asset_code: string): Promise<AssetHistoryItem[]> => {
    return unwrapResponse(request.get<AssetHistoryItem[]>(`/assets/assets/${asset_code}/history/`))
  },

  /**
   * 获取资产状态变更时间线
   * 对应 spec.md: GET /api/assets/assets/{code}/timeline/
   *
   * 【字段映射收敛于此（DR-1 唯一出口）】后端返回 raw 键（time/operator/before_status/
   * after_status），视图层消费 AssetTimelineItem（timestamp/operator_name/status），
   * 映射仅在本函数做一次，避免各调用点散改。
   * @param asset_code 资产编码（与 detail 路由的 recordcode 取键契约不同，勿混用）
   * @returns 状态时间线数据；data 非数组时降级为空数组
   */
  getAssetTimeline: async (asset_code: string): Promise<AssetTimelineItem[]> => {
    const items = await unwrapResponse(
      request.get<RawTimelineItem[]>(`/assets/assets/${asset_code}/timeline/`),
    )
    return (Array.isArray(items) ? items : []).map((item) => ({
      status: item.after_status ?? item.before_status ?? '',
      timestamp: item.time,
      description: item.description ?? '',
      operator_name: item.operator ?? '',
    }))
  },

  /**
   * 批量删除资产
   * POST /api/assets/assets/batch-delete/
   * 对应后端 AssetViewSet.batch_delete action
   *
   * 【双约定】ids 传 asset_code（业务编码）：后端显式按
   * asset_code__in=ids 过滤并做 RBAC 范围校验（asset_view.py:357-367），
   * 与 detail 路由的 recordcode 约定不同，勿统一。
   */
  batchDeleteAssets: (assetCodes: string[]): Promise<BatchDeleteResult> =>
    // 入参是 asset_code 非 recordcode，无法逐条精确 → 宽失效（仅未命中重取）
    // 存量已 await，纯收敛（[M-19] 语义保留）：产出 pattern 与现状一致
    writeThenInvalidate(
      request.post<BatchDeleteResult>('/assets/assets/batch-delete/', { ids: assetCodes }),
      () => invalidateAssetCache(),
    ),

  /**
   * 批量创建资产
   * POST /api/assets/assets/batch-create/
   * 对应后端 AssetViewSet.batch_create action
   * 一次性提交多条资产数据，后端逐条处理并返回成功和失败明细
   */
  batchCreateAssets: (items: AssetCreateForm[]): Promise<AssetBatchCreateResult> =>
    // [M-13] 只新增记录，既有详情仍有效 → 只清列表，禁止宽失效
    writeThenInvalidate(
      request.post<AssetBatchCreateResult>('/assets/assets/batch-create/', { items }),
      () => invalidateAssetListCache(),
    ),

  /**
   * 获取资产二维码图片 URL
   * GET /api/v1/assets/assets/{recordcode}/qr-code-image/
   * 二维码由 <img src> 直接加载，不经 request 实例，故此处仅构造 URL 字符串
   * 注：双 assets 段 = config 挂载点(api/v1/assets/) + router 注册前缀(^assets/)，
   *     与 reverse('assets-qr-code-image') 及本文件其余 /assets/assets/ 端点一致
   * @param recordcode 资产记录码
   * @returns 二维码图片的完整 URL
   */
  getQrCodeImageUrl: (recordcode: string): string => {
    return `${BASE_URL}/assets/assets/${recordcode}/qr-code-image/`
  },

  /**
   * 获取资产分组汇总列表（F1）
   * GET /api/v1/assets/grouped/
   * 对应后端 AssetViewSet.grouped action
   *
   * 【R-1】`group_key` 由本接口下发，前端不得解析/重建/补 null；
   * 需取明细时经 getGroupChildren 原样回传，解码侧唯一实现在后端
   * `asset_grouped_selector.parse_group_key`。
   *
   * 【数量语义】`asset_count` ≡ 组内实物条数（非录入倍数 N），零计算。
   *
   * @param params page / page_size / asset_current_status / asset_type_recordcode
   *               / asset_storage_recordcode / contract_code / no_contract
   */
  getGroupedAssets: (params?: AssetGroupQueryParams): Promise<AssetGroupedListResponse> => {
    return unwrapResponse(request.get<AssetGroupedListResponse>('/assets/grouped/', params))
  },

  /**
   * 获取单个分组的组内明细（F1）
   * GET /api/v1/assets/group_children/
   * 对应后端 AssetViewSet.group_children action
   *
   * 【R-1】`group_key` 必须原样回传汇总端点下发的字符串（含 JSON null 位），
   * 前端零解析、零拼装。后端错误契约：非法 group_key → 400、
   * 合法但无命中 → 200/count=0、页码越界 → 404。
   *
   * 【透传筛选】contract_code / no_contract 已在 group_key 内表达，
   * 此处只应传状态/类型/仓库三个非组键筛选（后端 PASS_THROUGH_FILTER_PATHS）。
   *
   * @param params group_key（必填）+ 透传筛选 + page / page_size（组内默认 20）
   */
  getGroupChildren: (params: AssetGroupChildQueryParams): Promise<AssetGroupChildListResponse> => {
    return unwrapResponse(
      request.get<AssetGroupChildListResponse>('/assets/group_children/', params),
    )
  },

  /**
   * 服务端 Excel 导出（P2-04）
   * 省略 limit/offset 时全量导出，总行数超 EXPORT_MAX_ROWS 会被后端拒绝（400）。
   */
  exportExcel: (params?: Record<string, unknown>): Promise<BlobDownload> => {
    return getBlob('/assets/assets/export/', params, 'assets.xlsx')
  },
}
