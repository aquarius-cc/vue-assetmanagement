/**
 * @file Excel 日期序列号 → YYYY-MM-DD 转换（单一真源，P5/F-1 DR-1 合并）
 * @module utils/excelDate
 * @exports
 *   - excelSerialToDateString: Excel 序列号转日期字符串
 * @callers
 *   - utils/readExcelFile: 日期列数字归一（原本地 excelSerialToDate 收编）
 *   - utils/Format: parseExcelDate 数字分支（原 new Date(1900,0,n-1) 有 1900 闰年偏差）
 * @dependsOn
 *   - 无外部依赖（纯函数）
 * @description
 *   Excel 1900 日期系统含虚构闰日 1900-02-29（serial 60），JS Date 无法表示该日期
 *   （1900 非闰年，Date 会溢出到 03-01）。本实现用标准纪元锚点 + serial<60 的 +1 天
 *   补偿消解偏差：
 *   - serial 1  → 1900-01-01（旧 Format.ts 实现 new Date(1900,0,0)=1899-12-31 错一天）
 *   - serial 59 → 1900-02-28
 *   - serial 60 → 1900-02-28（虚构闰日钳制到真实存在的最大日期，登记偏差而非硬编码
 *     '1900-02-29'——后者非合法 ISO 日期，导入后端会被日期校验拒绝 400）
 *   - serial 61 → 1900-03-01
 *   - serial 2958465 → 9999-12-31（Excel 1900 系统最大值）
 *   越界/非法（serial < 1 或 >= 2958466、NaN）→ String(serial) 原样返回（与既有
 *   readExcelFile 守卫语义一致，由调用方决定如何呈现）。
 *   拍板 #2：只修 1900 系统，不引入 epoch1904 形参（业务无 1904 工作簿）。
 */

const MS_PER_DAY = 86_400_000
/** Excel 1900 系统纪元锚点：serial 0 等价于 1899-12-30（已内建虚构闰日补偿基准） */
const EXCEL_1900_EPOCH_UTC = Date.UTC(1899, 11, 30)
/** Excel 1900 系统最大合法序列号（9999-12-31）；>= 此值越界 */
const EXCEL_MAX_SERIAL = 2_958_466

/**
 * Excel 日期序列号 → YYYY-MM-DD（真实公历，修正 1900 闰年偏差）。
 * @param serial Excel 日期序列号（可含小数时刻，小数部分被日期截断忽略）
 * @returns YYYY-MM-DD；越界/非法时 String(serial) 原样返回
 */
export function excelSerialToDateString(serial: number): string {
  if (!(serial >= 1 && serial < EXCEL_MAX_SERIAL)) return String(serial)
  // serial<60（1900-01-01 ~ 1900-02-28）：Excel 计数比真实天数少 1（虚构闰日尚未出现），
  // +1 天补偿；serial>=60：Excel 计数与真实天数一致（虚构闰日已"吸收"偏移），不补偿。
  // serial 60（虚构 1900-02-29）与 59 同落 1900-02-28（见模块文档偏差登记）。
  const dayOffset = serial < 60 ? serial + 1 : serial
  const d = new Date(EXCEL_1900_EPOCH_UTC + dayOffset * MS_PER_DAY)
  if (isNaN(d.getTime())) return String(serial)
  const y = d.getUTCFullYear()
  const m = String(d.getUTCMonth() + 1).padStart(2, '0')
  const day = String(d.getUTCDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
