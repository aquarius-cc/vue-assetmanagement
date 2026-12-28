/**
 * @file 资产数据模型定义，包括资产状态枚举、表单、详情等类型
 * @module types/asset
 * @exports
 *   - AssetCurrentStatus: 资产状态枚举
 *   - PhysicalGrade: 资产物理成色枚举
 *   - AssetCreateForm/AssetCreateFormExtended/AssetUpdateForm: 资产表单接口
 *   - AssetSimpleReturn/Asset/AssetDetail/AssetListItem: 资产数据接口
 *   - AssetQueryParams: 资产查询参数
 *   - AssetListResponse/AssetListSimpleResponse: 资产列表响应
 *   - AssetGroupQueryParams/AssetGroupChildQueryParams: 分组汇总/组内明细查询参数
 *   - AssetGroupSummary: 分组汇总行（8 字段，对齐 AssetGroupSummarySerializer）
 *   - AssetGroupedListResponse/AssetGroupChildListResponse: 分组汇总/组内明细分页响应
 *   - AssetStatistics: 资产统计接口
 *   - AssetImportForm/ValidatedAssetImportData: 业务表单接口
 * @callers
 *   - stores/assetStore（资产状态管理）
 *   - composables/*（组合式函数）
 *   - components/*（组件）
 */

import type { AssetType } from '@/types/assettype'
import type { EmployeeExtended } from '@/types/user'
import type { ContractBrief } from '@/types/contract'
import type { Storage } from '@/types/storage'
import type { HardDiskSN } from '@/types/harddisksn'
import type { PaginatedResponse } from '@/types/common'

// ==================== 枚举类型定义 ====================

/**
 * 资产状态枚举
 * 与后端 ASSET_STATUS_CHOICES 一致
 *
 * 状态流转：
 * - in_store → in_use: 新资产出库
 * - in_use → recycled_pending: 资产回收
 * - recycled_pending → in_use: 回收资产重新发放
 * - recycled_pending → damaged: 提交报废申请（in_use 不可直接报废，须先回收 —— V2.8 业务规则）
 * - damaged → scrapped: 审批通过，完成报废
 * - damaged → original_status: 审批拒绝，回退申请前状态
 *   （多态回退：目标 5 种可能 broken/lost/in_use/recycled_pending/repairing，由 original_status 字段决定，
 *    缺失/非法时兜底 recycled_pending；取消报废同规则）
 * - repairing → recycled_pending: 维修完成，转入待发放
 * - lost → recycled_pending: 遗失资产找回，转入待发放
 */
export enum AssetCurrentStatus {
  IN_STORE = 'in_store',
  RECYCLED_PENDING = 'recycled_pending',
  IN_USE = 'in_use',
  BROKEN = 'broken',
  REPAIRING = 'repairing',
  LOST = 'lost',
  DAMAGED = 'damaged',
  SCRAPPED = 'scrapped',
}

/**
 * 资产物理成色枚举
 * 与后端 Asset.PhysicalGrade 一致
 */
export enum PhysicalGrade {
  EXCELLENT = 'excellent',
  GOOD = 'good',
  FAIR = 'fair',
  POOR = 'poor',
}

// ==================== 基础接口定义 ====================

/**
 * 资产创建表单接口
 * 与后端创建接口请求参数一致
 *
 * 后端规则变更说明（2024年XX月）：
 * - asset_code 由后端自动生成，前端无需传递
 * - asset_purchase_number 是「录入倍数」：入参 N 表示一次录入 N 台，
 *   后端 fan-out 创建 N 条 Asset 记录并返回 List[AssetDetail]（长度 N）
 * - 每条落库记录的 asset_purchase_number 恒为 1（实物台数），
 *   因此返回值长度不可用入参 N 反推，需以返回数组实际长度为准
 * - 录入倍数仅创建时生效：编辑载荷必须剔除该字段，否则后端返回 FIELD_NOT_ALLOWED
 * - 同一批次的编码共享相同的随机字符串，序号连续递增
 *
 * 必填: asset_name, asset_purchase_price, asset_entry_date, asset_type_code
 * 可选: asset_code（新增时后端自动生成，编辑时需传递）, asset_contract_code, asset_storage_code 等
 */
export interface AssetCreateForm {
  /** 资产编码（新增时后端自动生成，编辑时作为唯一标识） */
  asset_code?: string
  /** 资产名称（必填） */
  asset_name: string
  /** 资产购买价格 */
  asset_purchase_price: number | string
  /** 购买日期 */
  asset_purchase_date?: string | null
  /** 入库日期 */
  asset_entry_date?: string | null
  /** 资产类型编码（FK→AssetType.recordcode，必填） */
  asset_type: string
  /** 合同编码（FK→Contract.recordcode，可选） */
  asset_contract?: string | null
  /** 仓库编码（FK→Storage.recordcode，可选） */
  asset_storage?: string | null
  /** 入库人工号（FK→Employee.employee_jobcode，可选） */
  asset_entry_person?: string | null
  /** 申请人工号（FK→Employee.employee_jobcode，可选） */
  asset_applicant?: string | null
  /** 管理人工号（FK→Employee.employee_jobcode，可选） */
  asset_manager?: string | null
  /** 资产品牌（可选） */
  asset_brand?: string | null
  /** 资产规格（可选） */
  asset_specification?: string | null
  /** 资产单位（可选） */
  asset_unit?: string | null
  /** 录入数量（默认1）：一次录入 N 台将生成 N 条记录；仅创建时生效，编辑须剔除 */
  asset_purchase_number?: number
  /** 保修期（年，默认0） */
  asset_warranty_period?: number | null
  /** 资产描述（可选） */
  asset_description?: string | null
  /** 资产使用地点（可选） */
  asset_using_location?: string | null
}

/**
 * 资产表单扩展接口（表单页面使用）
 * 在 AssetCreateForm 基础上增加关联对象的显示名称字段
 */
export interface AssetCreateFormExtended extends AssetCreateForm {
  /** 资产类型名称（显示用，下拉选择用） */
  asset_type_name?: string
  /** 合同名称（显示用，autocomplete） */
  asset_contract_name?: string
  /** 仓库名称（显示用，select） */
  asset_storage_name?: string
  /** 入库人姓名（显示用，autocomplete） */
  asset_entry_person_name?: string
  /** 申请人姓名（显示用） */
  asset_applicant_name?: string
  /** 管理人姓名（显示用） */
  asset_manager_name?: string
  /** 资产当前状态（编辑模式显示用） */
  asset_current_status?: AssetCurrentStatus | string
}

/**
 * 资产更新表单接口
 * 编辑时必须传递 recordcode（后端唯一记录编码）作为定位键
 *
 * 【ID-2/取键契约】后端 AssetViewSet lookup_field="recordcode"，
 * PUT /assets/assets/{recordcode}/ 只认 recordcode 或数字 pk；
 * asset_code 是业务编码，不能用于 detail 路由定位。
 */
export interface AssetUpdateForm extends Partial<Omit<AssetCreateForm, 'asset_code'>> {
  /** 记录编码（后端唯一标识，编辑时必须传递） */
  recordcode: string
  /** 乐观锁版本号（必填 CAS 令牌：409 VERSION_CONFLICT 语义的比对基准） */
  version: number
}

/**
 * 资产简单返回接口
 * 包含资产编码、名称、记录编码、购买价格、购买数量
 */
export interface AssetSimpleReturn {
  asset_code: string
  asset_brand: string | null
  asset_unit: string | null
  asset_name: string
  recordcode: string
  asset_purchase_number: number
  asset_applicant_jobcode: string | null
  asset_contract_code: string | null
  asset_current_status: AssetCurrentStatus | string
  asset_description: string | null
  asset_entry_date: string | null
  asset_entry_person_jobcode: string | null
  asset_manager_jobcode: string | null
  asset_purchase_date: string | null
  asset_purchase_price: string
  asset_specification: string | null
  asset_storage_code: string | null
  asset_type_code: string
  asset_using_location: string | null
  asset_warranty_period: number | null
  is_active: boolean
  return_asset_category: string
  return_asset_type_code: string
  return_asset_type_name: string
  return_contract_code: string | null
  return_contract_name: string | null
  return_storage_code: string | null
  return_storage_name: string | null
}

/**
 * 资产基础接口
 * 对应后端数据库表 am_asset 的字段
 */
export interface Asset {
  /** 资产编码（全局唯一，最大20字符） */
  asset_code: string
  /** 资产名称 */
  asset_name: string
  /** 记录编码（系统自动生成） */
  recordcode: string
  /** 资产购买价格 */
  asset_purchase_price: string
  /** 资产购买数量 */
  asset_purchase_number: number
  /** 资产单位 */
  asset_unit: string | null
  /** 资产品牌 */
  asset_brand: string | null
  /** 资产规格 */
  asset_specification: string | null
  /** 资产类型编码（外键） */
  asset_type_code: string
  /** 资产分类名称（AssetListSerializer 反规范输出 asset_type_recordcode.type_name） */
  asset_type_name?: string
  /** 资产分类编码（AssetListSerializer 反规范输出 asset_type_recordcode.type_code） */
  type_category?: string
  /** 合同编码（AssetListSerializer 反规范输出 asset_contract_recordcode.contract_code，仅列表行有；BF-081） */
  contract_code?: string
  /** 仓库编码（AssetListSerializer 反规范输出 asset_storage_recordcode.storage_code，仅列表行有；BF-081） */
  storage_code?: string
  /** 录入人姓名（AssetListSerializer 反规范输出，仅列表行有；BF-081） */
  entry_person_name?: string
  /** 申请人姓名（AssetListSerializer 反规范输出，仅列表行有；BF-081） */
  applicant_name?: string
  /** 保管人姓名（AssetListSerializer 反规范输出，仅列表行有；BF-081） */
  manager_name?: string
  /** 合同编码（外键） */
  asset_contract_code: string | null
  /** 购买日期 */
  asset_purchase_date: string
  /** 保修期（年） */
  asset_warranty_period: number | null
  /** 入库日期 */
  asset_entry_date: string
  /** 仓库编码（外键） */
  asset_storage_code: string | null
  /** 资产使用地点 */
  asset_using_location: string | null
  /** 入库人工号（外键） */
  asset_entry_person_jobcode: string | null
  /** 申请人工号（外键） */
  asset_applicant_jobcode: string | null
  /** 管理人工号（外键） */
  asset_manager_jobcode: string | null
  /** 资产当前状态 */
  asset_current_status: AssetCurrentStatus
  /** 物理成色 */
  physical_grade: PhysicalGrade
  /** 资产描述 */
  asset_description: string | null
}

/**
 * 资产详情接口
 * 包含关联对象的完整数据（API 返回的嵌套结构）
 */
export interface AssetDetail extends Asset {
  /** 乐观锁版本号（CAS 令牌：更新载荷必须携带加载时的版本快照，服务端锁内比对） */
  version: number
  /** 资产类型完整信息（外键关联对象） */
  asset_type?: AssetType
  /** 关联合同摘要信息（外键关联对象；D4 白名单，财务字段剥离后可选） */
  asset_contract?: ContractBrief
  /** 存储仓库完整信息（外键关联对象） */
  asset_storage?: Storage
  /** 入库人完整信息（外键关联对象） */
  asset_entry_person?: EmployeeExtended
  /** 申请人完整信息（外键关联对象） */
  asset_applicant?: EmployeeExtended
  /** 管理人完整信息（外键关联对象） */
  asset_manager?: EmployeeExtended
  /** 关联硬盘序列号列表 */
  harddisk_sns: HardDiskSN[]
  // [批次2/M2] 人员快照列（derive-all 派生，后端 AssetDetailSerializer 只读暴露）——
  // 嵌套员工为空（SET_NULL 删除员工后）时 fallback 兜底显示姓名/工号，责任人追溯不丢失。
  /** 资产保管人姓名快照（嵌套员工为空时兜底） */
  asset_manager_name_snapshot?: string | null
  /** 资产保管人工号快照（嵌套员工为空时兜底） */
  asset_manager_jobcode_snapshot?: string | null
  /** 资产申请人姓名快照（嵌套员工为空时兜底） */
  asset_applicant_name_snapshot?: string | null
  /** 资产申请人工号快照（嵌套员工为空时兜底） */
  asset_applicant_jobcode_snapshot?: string | null
  /** 资产入库人姓名快照（嵌套员工为空时兜底） */
  asset_entry_person_name_snapshot?: string | null
  /** 资产入库人工号快照（嵌套员工为空时兜底） */
  asset_entry_person_jobcode_snapshot?: string | null
}

/**
 * 资产列表项（包含关联对象名称，用于列表展示）
 */
export interface AssetListItem extends Asset {
  /** 资产类型名称 */
  asset_type_name?: string
  /** 仓库名称 */
  asset_storage_name?: string
  /** 合同名称 */
  asset_contract_name?: string
  /** 申请人姓名 */
  asset_applicant_name?: string
  /** 管理人姓名 */
  asset_manager_name?: string
}

// ==================== 状态时间线接口 ====================

/**
 * [LR-01] 资产状态时间线页条目（前端消费形态）
 * 对应 GET /api/v1/assets/assets/{asset_code}/timeline/
 *
 * 后端原始条目为 time / operation / operator / description / before_status / after_status
 * （operation_log_selector.py:88-96），由 api/asset.ts getAssetTimeline 统一映射，
 * 映射仅在 API 层做一次（DR-1），视图层只消费本形态。
 */
export interface AssetTimelineItem {
  status: string
  timestamp: string
  description: string
  operator_name: string
}

// ==================== 查询参数接口 ====================

/**
 * 资产查询参数接口
 * 与后端列表接口查询参数一致
 */
export interface AssetQueryParams {
  /** 页码 */
  page?: number
  /** 每页条数 */
  page_size?: number
  /** 资产状态精确过滤，取值见 AssetCurrentStatus（完整 8 态：in_store/in_use/recycled_pending/broken/repairing/lost/damaged/scrapped） */
  asset_current_status?: string
  /** 资产类型编码 */
  asset_type?: string
  /** 仓库编码 */
  asset_storage?: string
  /** 搜索关键词（编码/名称/品牌/规格） */
  keyword?: string
  /** 排序字段，默认 -asset_entry_date */
  ordering?: string
  /** 索引签名 */
  [key: string]: string | number | boolean | null | undefined
}

/**
 * 可用资产查询参数接口（对齐后端 search_available 6 个运行时消费键）
 *
 * 【BF-261 5-9】单源派生自后端 `build_search_available_schema()` 白名单
 * （asset_action_schemas.py）与 `_asset_search_mixin.py:92-97` 运行时消费键：
 * asset_code / asset_name / asset_specification / asset_brand /
 * asset_contract_code / asset_contract_name。此前前端类型仅 page/page_size，
 * 窄于运行时（DR-1 声明失真）。索引签名兼容 useExportableAssets 的 extraParams 透传。
 *
 * 【BF-271 R3】6 键运行时均为模糊匹配（icontains，asset_selector.py:232-244）：
 * asset_contract_code 此前误注「精确」——与 combine_search 的同名键（精确，
 * recordcode 转换）异语义，后端声明面已分别如实（OS-9），本注释同批订正。
 */
export interface SearchAvailableAssetsParams {
  /** 页码 */
  page?: number
  /** 每页条数 */
  page_size?: number
  /** 资产编码（模糊匹配，icontains） */
  asset_code?: string
  /** 资产名称（模糊匹配，icontains） */
  asset_name?: string
  /** 资产规格（模糊匹配，icontains） */
  asset_specification?: string
  /** 资产品牌（模糊匹配，icontains） */
  asset_brand?: string
  /** 合同编码（模糊匹配，icontains；与 combine_search 同名键的精确语义不同） */
  asset_contract_code?: string
  /** 合同名称（模糊匹配，icontains） */
  asset_contract_name?: string
  /** 索引签名（对齐 AssetQueryParams；useExportableAssets extraParams 透传需 Record） */
  [key: string]: string | number | boolean | null | undefined
}

/** 编译期断言辅助：T 非 true 即在实例化处触发 TS2344（零运行时；沿 BF-263 notification.ts 先例） */
type _Assert<T extends true> = T

/** any 探测：0 extends 1 & T 为 true 当且仅当 T 为 any（收窄被 any 击穿即判红） */
type _IsAny<T> = 0 extends 1 & T ? true : false

/**
 * 【BF-271 R4】编译期契约锁：SearchAvailableAssetsParams 6 个过滤键必须显式
 * 声明为可选 string，不得被索引签名/any 收窄吞没。键集单源 = 后端
 * build_search_available_schema() 白名单（asset_action_schemas.py）。
 * 删除/改名任一显式键即 type-check 红 TS2344，与是否被消费无关；
 * 双向 extends + _IsAny 防单侧假绿。src/types/** 在覆盖率排除面内零运行时。
 */
type _SearchAvailableFilterKeys =
  | 'asset_code'
  | 'asset_name'
  | 'asset_specification'
  | 'asset_brand'
  | 'asset_contract_code'
  | 'asset_contract_name'

type _SearchAvailableFilterShape = { [K in _SearchAvailableFilterKeys]?: string }

type _SearchAvailableParamsContract = [
  [Pick<SearchAvailableAssetsParams, _SearchAvailableFilterKeys>] extends [
    _SearchAvailableFilterShape,
  ]
    ? [_SearchAvailableFilterShape] extends [
        Pick<SearchAvailableAssetsParams, _SearchAvailableFilterKeys>,
      ]
      ? true
      : false
    : false,
] extends [true]
  ? _IsAny<Pick<SearchAvailableAssetsParams, _SearchAvailableFilterKeys>> extends false
    ? true
    : false
  : false

export type SearchAvailableAssetsParamsContractCheck = _Assert<_SearchAvailableParamsContract>

/**
 * 【BF-271 R5】编译期契约锁：AssetQueryParams 7 个显式键（分页 2 + 过滤 5）
 * 必须保留显式声明。该接口带索引签名（extraParams 透传兼容），若无显式键锁，
 * 键被删/改名后仍可通过索引签名静默编译——此处双向 extends 锁显式形态。
 */
type _AssetQueryExplicitKeys =
  | 'page'
  | 'page_size'
  | 'asset_current_status'
  | 'asset_type'
  | 'asset_storage'
  | 'keyword'
  | 'ordering'

type _AssetQueryExplicitShape = {
  page?: number
  page_size?: number
  asset_current_status?: string
  asset_type?: string
  asset_storage?: string
  keyword?: string
  ordering?: string
}

type _AssetQueryParamsContract = [
  [Pick<AssetQueryParams, _AssetQueryExplicitKeys>] extends [_AssetQueryExplicitShape]
    ? [_AssetQueryExplicitShape] extends [Pick<AssetQueryParams, _AssetQueryExplicitKeys>]
      ? true
      : false
    : false,
] extends [true]
  ? _IsAny<Pick<AssetQueryParams, _AssetQueryExplicitKeys>> extends false
    ? true
    : false
  : false

export type AssetQueryParamsContractCheck = _Assert<_AssetQueryParamsContract>

// ==================== 响应接口 ====================

/**
 * 资产列表响应接口
 * 对齐后端 CustomPageNumberPagination 返回的完整分页字段
 */
export type AssetListResponse = PaginatedResponse<AssetDetail>

/**
 * 资产简要列表响应接口
 * 对齐后端 CustomPageNumberPagination 返回的完整分页字段
 */
export type AssetListSimpleResponse = PaginatedResponse<AssetSimpleReturn>

/**
 * 分组汇总查询参数（对齐后端 AssetGroupedSelector.SUMMARY_FILTER_PATHS）
 *
 * 注意：参数名是 `*_recordcode` 而非 `asset_type` / `asset_storage`（与 AssetQueryParams 不同），
 * 因分组筛选发生在聚合前的精确匹配上。
 *
 * 【C 批，9 键】模糊 5 键走 `icontains`，精确 4 键按 FK `to_field="recordcode"` 匹配。
 * ⚠️ `asset_type_category` 与 `asset_type_recordcode` 值空间不同：前者取
 * `AssetType.type_code`，后者取 `AssetType.recordcode`。
 */
export interface AssetGroupQueryParams {
  /** 页码（默认 1） */
  page?: number
  /** 每页条数（默认 20） */
  page_size?: number
  /** 资产状态精确过滤，取值见 AssetCurrentStatus（完整 8 态全集；分组筛选发生在聚合前的精确匹配上） */
  asset_current_status?: string
  /** 资产类型 recordcode 精确（值取 AssetType.recordcode，非 type_code） */
  asset_type_recordcode?: string
  /** 仓库 recordcode 精确（值取 Storage.recordcode，非 storage_code） */
  asset_storage_recordcode?: string
  /** 合同编码精确（**仅汇总端点**；组内明细端点不声明，见 group_key 说明） */
  contract_code?: string
  /** 无合同哨兵筛选（true=仅无合同资产；**仅汇总端点**，且与 contract_code 互斥） */
  no_contract?: boolean
  /** 资产编码模糊（C 批） */
  asset_code?: string
  /** 资产名称模糊（C 批） */
  asset_name?: string
  /** 品牌模糊（C 批） */
  asset_brand?: string
  /** 型号规格模糊（C 批） */
  asset_specification?: string
  /** 合同名称模糊（C 批，跨 Contract.contract_name） */
  asset_contract_name?: string
  /** 资产类型分类精确（C 批，值取 AssetType.type_code；分组 UI 不提供该键输入） */
  asset_type_category?: string
  /** 索引签名（对齐 AssetQueryParams；api 层 request 的 params 形参要求 Record） */
  [key: string]: string | number | boolean | null | undefined
}

/**
 * 组内明细查询参数（对齐后端 PASS_THROUGH_FILTER_PATHS，9 个非组键筛选）
 *
 * `group_key` 由后端序列化下发的 JSON 字符串，前端**原样回传**，
 * 禁止解析/重建/补 null（后端 `parse_group_key` 是解码侧唯一实现）。
 *
 * 前端白名单单一来源：`constants/assetGroupedFilters` 的 `GROUPED_PASS_THROUGH_KEYS`。
 */
export interface AssetGroupChildQueryParams extends AssetGroupQueryParams {
  /** 组键 JSON 字符串（必填） */
  group_key: string
}

/**
 * 分组汇总行（对齐后端 AssetGroupSummarySerializer 8 字段）
 *
 * 契约不变量 I-1：`asset_count` ≡ 该组 `asset_codes.length` ≡ 组内明细条数。
 */
export interface AssetGroupSummary {
  /** 组键 JSON 字符串（含 null 位，原样回传明细端点） */
  group_key: string
  /** 合同编码（无合同哨兵组为 null，前端渲染 "—"） */
  contract_code: string | null
  /** 资产名称（组键组成部分，非空） */
  asset_name: string
  /** 规格（可空） */
  asset_specification: string | null
  /** 品牌（可空） */
  asset_brand: string | null
  /** 组内资产条数（数量语义：恒等于实物条数，非录入倍数 N） */
  asset_count: number
  /** 金额展示串（后端聚合格式化，前端零计算） */
  price_display: string
  /** 组内全部 asset_code（级联三态勾选用） */
  asset_codes: string[]
}

/** 分组汇总分页响应 */
export type AssetGroupedListResponse = PaginatedResponse<AssetGroupSummary>

/** 组内明细分页响应 */
export type AssetGroupChildListResponse = PaginatedResponse<AssetDetail>

/**
 * 资产统计接口
 */
export interface AssetStatistics {
  /** 总数 */
  total: number
  /** 按状态统计 */
  byStatus: Record<string, number>
  /** 按类型统计 */
  byType: Record<string, number>
  /** 按仓库统计 */
  byStorage: Record<string, number>
  /** 最近新增数 */
  recentAdded: number
}

/**
 * 资产简化接口
 * 用于在组件间引用
 */

// ==================== 业务操作表单接口 ====================

// ==================== Excel 导入导出接口 ====================

/**
 * Excel 导入数据接口
 * 对应 AssetContentDetails.vue 导出的列名
 */
export interface AssetImportForm {
  /** 编码 */
  编码: string
  /** 名称 */
  名称: string
  /** 型号规格 */
  型号规格: string
  /** 品牌 */
  品牌: string
  /** 单位 */
  单位: string
  /** 单价 */
  单价: string | number
  /** 录入数量 */
  录入数量: string | number
  /** 采购日期 */
  采购日期: string | null
  /** 质保期(年) */
  '质保期(年)': string | number
  /** 录入日期 */
  录入日期: string
  /** 新旧状态 */
  新旧状态: string
  /** 资产使用状态 */
  资产使用状态: string
  /** 当前状态 */
  当前状态: string
  /** 资产分类 */
  资产分类: string
  /** 分类类型 */
  分类类型: string
  /** 录入人工号 */
  录入人工号: string
  /** 合同编码 */
  合同编码: string
  /** 合同名称 */
  合同名称: string
  /** 资产申请人工号 */
  资产申请人工号: string | null
  /** 资产管理员工号 */
  资产管理员工号: string | null
  /** 使用地点 */
  使用地点: string | null
  /** 仓库名称 */
  仓库名称: string
  /** 仓库编码 */
  仓库编码: string
  /** 资产描述 */
  资产描述: string | undefined
  /** 使用记录 */
  使用记录: string | null
}

/**
 * 验证后的资产导入数据接口
 */
export interface ValidatedAssetImportData extends AssetImportForm {
  /** 验证状态 */
  validationStatus: 'success' | 'error' | 'pending'
  /** 验证错误信息 */
  validationError: string
  /** 验证错误详情 */
  validationErrors: Record<string, string>
}

/**
 * 验证后的资产数据接口
 */
