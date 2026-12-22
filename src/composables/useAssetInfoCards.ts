/**
 * @file 资产详情页面卡片配置（基础 + 扩展），驱动生成 InfoCard 组件
 * @module composables/useAssetInfoCards
 * @exports
 *   - useAssetInfoCards: 生成资产详情全部卡片配置（8 张卡片）
 *   - useAssetExtendedInfoCards: 扩展卡片配置（re-export）
 * @callers
 *   - components/componentsdetails/detils/BasicAssetDetails.vue
 * @dependsOn
 *   - types/asset: 资产详情类型
 *   - types/info-card: 卡片配置类型
 *   - utils/Format: 日期/数字格式化、状态/合同类型映射
 *   - composables/useAssetExtendedInfoCards: 扩展卡片组合
 */
import { computed } from 'vue'
import type { Ref } from 'vue'
import type { AssetDetail } from '@/types/asset'
import type { InfoCardConfig } from '@/types/info-card'
import { formatDate, formatNumber, getStatusDisplay, contractTypeMapping } from '@/utils/Format'
import { pickWithSnapshot } from '@/utils/personSnapshot'
import {
  filterPurchasePriceColumns,
  usePurchasePriceVisibility,
} from '@/composables/usePurchasePriceVisibility'

// 向后兼容：扩展卡片通过 re-export 保持原有 API
export { useAssetExtendedInfoCards } from './useAssetExtendedInfoCards'
import { useAssetExtendedInfoCards } from './useAssetExtendedInfoCards'

export function useAssetInfoCards(assetDetail: Ref<AssetDetail | null>) {
  // [BF-237 口径①] 采购单价可见性判定单源（对称后端 can_view_asset_purchase_price）。
  // 非 system_admin 不渲染「资产单价」卡片字段——剔除而非掩码（威胁模型 §3.2/§3.3）。
  const { canViewPurchasePrice } = usePurchasePriceVisibility()

  // ===== 基本信息卡片 =====
  const basicInfoCard = computed<InfoCardConfig>(() => {
    const asset = assetDetail.value
    const priceField = {
      label: '资产单价',
      value: asset?.asset_purchase_price,
      isPrice: true,
      formatter: (v: unknown) => `¥${formatNumber(v as string | number)}`,
    }
    const priceRow = [
      priceField,
      {
        label: '当前状态',
        value: asset?.asset_current_status,
        formatter: (v: unknown) => getStatusDisplay(v as string | undefined),
      },
      { label: '资产型号', value: asset?.asset_specification },
    ]
    return {
      title: '基本信息',
      icon: 'Document',
      fields: [
        [
          { label: '资产编码', value: asset?.asset_code },
          { label: '资产名称', value: asset?.asset_name },
          { label: '品牌', value: asset?.asset_brand },
        ],
        filterPurchasePriceColumns(priceRow, canViewPurchasePrice.value),
      ],
    }
  })

  // ===== 资产类型卡片 =====
  const assetTypeCard = computed<InfoCardConfig>(() => {
    const type = assetDetail.value?.asset_type
    return {
      title: '资产类型',
      icon: 'Document',
      visible: !!type,
      fields: [
        [{ label: '类型编码', value: type?.type_code }],
        [{ label: '类型名称', value: type?.type_name }],
      ],
    }
  })

  // ===== 合同信息卡片 =====
  const contractCard = computed<InfoCardConfig>(() => {
    const contract = assetDetail.value?.asset_contract
    return {
      title: '合同信息',
      icon: 'Tickets',
      visible: !!contract,
      fields: [
        [{ label: '合同编码', value: contract?.contract_code }],
        [{ label: '合同名称', value: contract?.contract_name }],
        [
          {
            label: '合同类型',
            value: contract?.contract_type,
            formatter: (v) => contractTypeMapping[v as string] ?? String(v ?? ''),
          },
          { label: '供应商', value: contract?.supplier_name },
        ],
        [
          // D4：资产上下文合同为 Brief 白名单，金额字段可选——有值才出（避免 NaN）
          ...(contract?.contract_amount != null
            ? [
                {
                  label: '合同金额',
                  value: contract.contract_amount,
                  isPrice: true,
                  formatter: (v: unknown) => `¥${formatNumber(v as string | number)}`,
                },
              ]
            : []),
          {
            label: '签订日期',
            value: contract?.contract_start_date,
            formatter: (v) => formatDate(v as string) ?? '',
          },
          {
            label: '合同状态',
            value: contract?.contract_status,
          },
        ],
      ],
    }
  })

  // ===== 录入人信息卡片 =====
  const entryPersonCard = computed<InfoCardConfig>(() => {
    const person = assetDetail.value?.asset_entry_person
    // [批次2/M2] 快照兜底：嵌套员工为空（SET_NULL 删除员工后）时姓名/工号回退快照列，
    // 卡片仍可见（入库人追溯不丢失）；对齐 applicant/manager 卡片范式。
    const snapshotName = assetDetail.value?.asset_entry_person_name_snapshot
    const snapshotJobcode = assetDetail.value?.asset_entry_person_jobcode_snapshot
    const name = pickWithSnapshot(person?.employee_name, snapshotName)
    const jobcode = pickWithSnapshot(person?.employee_jobcode, snapshotJobcode)
    return {
      title: '录入人信息',
      icon: 'User',
      visible: !!(person || jobcode || name),
      fields: [[{ label: '录入人工号', value: jobcode }], [{ label: '录入人姓名', value: name }]],
    }
  })

  // ===== 合并扩展卡片 =====
  const { applicantCard, managerCard, storageCard, descriptionCard } =
    useAssetExtendedInfoCards(assetDetail)

  return {
    basicInfoCard,
    assetTypeCard,
    contractCard,
    entryPersonCard,
    applicantCard,
    managerCard,
    storageCard,
    descriptionCard,
  }
}
