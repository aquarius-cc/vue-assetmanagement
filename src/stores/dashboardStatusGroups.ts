/**
 * 仪表盘状态分组定义（自 stores/dashboard.ts 物理提取，零逻辑变更）
 *
 * 状态分组：正常资产 / 异常资产 / 报废流程
 * 每项包含：状态码、中文标签、颜色、所属分组
 *
 * 【BF-110 ③】颜色值不再内联 hex，统一取 STATUS_COLOR_MAP（单一来源，防漂移）；
 * CHART_ORDER 自 dashboard.ts statusOverview 内联数组物理提取，渲染顺序零逻辑变更。
 */
import { STATUS_COLOR_MAP } from '@/utils/statusMapping'
import { AssetCurrentStatus } from '@/types/asset'

export const STATUS_GROUPS = {
  normal: {
    label: '正常资产',
    color: STATUS_COLOR_MAP.success,
    items: [
      AssetCurrentStatus.IN_STORE,
      AssetCurrentStatus.IN_USE,
      AssetCurrentStatus.RECYCLED_PENDING,
    ] as string[],
  },
  abnormal: {
    label: '异常资产',
    color: STATUS_COLOR_MAP.warning,
    items: [
      AssetCurrentStatus.BROKEN,
      AssetCurrentStatus.REPAIRING,
      AssetCurrentStatus.LOST,
    ] as string[],
  },
  scrap: {
    label: '报废流程',
    color: STATUS_COLOR_MAP.info,
    items: [AssetCurrentStatus.DAMAGED, AssetCurrentStatus.SCRAPPED] as string[],
  },
} as const

/** 图表扇区统一渲染顺序（8 态业务排序，自 dashboard.ts 内联数组提取；BF-252/2.4 键面收敛至枚举单源） */
export const CHART_ORDER = [
  AssetCurrentStatus.IN_USE,
  AssetCurrentStatus.IN_STORE,
  AssetCurrentStatus.RECYCLED_PENDING,
  AssetCurrentStatus.BROKEN,
  AssetCurrentStatus.REPAIRING,
  AssetCurrentStatus.LOST,
  AssetCurrentStatus.DAMAGED,
  AssetCurrentStatus.SCRAPPED,
] as const
