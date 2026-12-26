/**
 * [批次 7 / C-10] 表格令牌（--table-*）静态护栏。
 *
 * C-10 收口（2026-09-10，commits eb73f17/03f5630）：63 处 !important 消解，
 * --table-* 令牌体系收敛三层表格覆盖。本 spec 锁定收口成果防回潮：
 *   - E-1 真源：variables.css :root 定义 9 个 --table-*（批次 4/G2-4 案 B 增
 *     --table-tr-bg）；两个颜色令牌为 var() 引用主题感知令牌——断言引用关系。
 *     暗色块允许 --table-tr-bg 一处主题感知派生（G2-2 行底暗色定稿，非第二真源：
 *     亮色派生 blank、暗色派生 #1d1e1f 是同一令牌的主题分派）；除此之外暗色块与
 *     dark.css 零 --table-* 定义（重复定义即制造第二真源）。
 *   - E-2 消费点：① 逐令牌消费映射（批次 4/G1-1 后 mixin 仅余 --table-layout；
 *     th/td 六令牌 + --table-width 唯一生效源 = CommonList :deep；--table-row-hover-bg
 *     与 --table-tr-bg 唯一消费点 = element-variables.scss 桥接，由 E-5/E-6 锁定）；
 *     ② mixin+CommonList 两边都消费的令牌 fallback 逐字一致（G1-1 后仅 --table-layout）；
 *     ③ body-padding 锁定 CommonList 现状值 6px 8px（mixin 死规则删除后不再消费，
 *     2026-12-14 入账的「mixin 12px / CommonList 6px 差异」随 G1-1 死规则删除而消解）。
 *     fallback 维持 var(--card-background-light)，不回退 #f5f7fa
 *     （兼容 scrollbarTokens.spec.ts 对 AssetTypeChildList.vue 的负向断言）。
 *   - E-3 零回潮（fail-closed）：stripComments 后 src 下全部 vue/scss/css
 *     文件无 !important；componentsdetails 下无 :deep(.el-table。
 *   - E-4 试点锚（全量 6 个变量覆盖页）：.table-container 选择器 +
 *     @include table-container + 4 个覆盖变量名三要素；不断言像素值
 *     （UI 微调不碎）。口径注记：源码级锁声明存在；运行时是否生效由
 *     batch7 走查（report.tableDiagnostic）判定，二者不互替。
 *     （C-22/批次 9 订正：mixin 内层 th/td/tr 无 :deep 为死规则，但 6 覆盖页
 *     padding/word-break 生效源 = CommonList :deep + 变量继承，非页面级失效；
 *     tr:hover 缺口已由批次 9 桥接收口（E-5），th/td 内层统一化归另批。）
 *   - E-6 批次 4（G1-1+G2-4，2026-12-18）：mixin th/td 死规则清零（G1-1，删除
 *     零视觉变化——16 @include 页与 31 直渲染页交集为空）+ 行底桥接单源
 *     （G2-4 案 B：--table-tr-bg 桥 --el-table-tr/bg-bg-color，不覆盖 EP 全局
 *     blank）+ 暗色派生（G2-5：html.dark 定义 --table-tr-bg 一次）。
 *
 * 路径定位与字符串口径沿用 primaryTokens.spec.ts / scrollbarTokens.spec.ts：
 * 从 cwd 向上找仓根；AR-2 纯字符串操作（split/indexOf/includes），不写正则。
 * E-3 扫描跳过 __tests__ 与 *.spec.* / *.test.*（本文件自身含 !important
 * 字面量与注释提及，被扫描到必然自红）。
 */
import { readFileSync, readdirSync, statSync } from 'node:fs'
import { resolve, join, extname } from 'node:path'
import { describe, it, expect } from 'vitest'

function resolveRepoFile(rel: string): string {
  let dir = process.cwd()
  for (let i = 0; i < 4; i++) {
    const candidate = resolve(dir, rel)
    try {
      readFileSync(candidate)
      return candidate
    } catch {
      dir = resolve(dir, '..')
    }
  }
  return resolve(process.cwd(), rel)
}

const read = (rel: string) => readFileSync(resolveRepoFile(rel), 'utf-8')
const count = (text: string, token: string) => text.split(token).length - 1

/**
 * 剥离整行注释与配对块注释（CSS 星号块注释、HTML 注释）。
 * 纯字符串定位，不用正则（AR-2），实现与 primaryTokens.spec.ts 同款。
 * 刻意不把行内 `//` 当注释起点：避免 `https://` 等字符串被误判而吞掉后续代码，
 * 宁可保留（误红）也不漏检（fail-closed，对齐 G-0）；整行 `//` 注释仍剥离。
 */
const stripComments = (text: string): string => {
  const out: string[] = []
  let kind: 'css' | 'html' | null = null
  for (const line of text.split('\n')) {
    if (kind === null && line.trim().startsWith('//')) continue
    let rest = line
    let kept = ''
    for (;;) {
      if (kind === null) {
        const cssAt = rest.indexOf('/*')
        const htmlAt = rest.indexOf('<!--')
        const starts = [cssAt, htmlAt].filter((i) => i >= 0)
        if (starts.length === 0) {
          kept += rest
          break
        }
        const at = Math.min(...starts)
        kept += rest.slice(0, at)
        kind = at === cssAt ? 'css' : 'html'
        rest = rest.slice(at + (kind === 'css' ? 2 : 4))
        continue
      }
      const endToken = kind === 'css' ? '*/' : '-->'
      const end = rest.indexOf(endToken)
      if (end === -1) {
        // 未闭合：本行余下丢弃，kind 延续下一行
        rest = ''
        break
      }
      rest = rest.slice(end + endToken.length)
      kind = null // 配对复位
    }
    out.push(kept)
  }
  return out.join('\n')
}

const SKIP_DIRS = ['__tests__', '.stryker-tmp', 'node_modules']
const SCAN_EXT = ['.css', '.scss', '.vue']

const collectFiles = (dir: string): string[] => {
  const out: string[] = []
  for (const name of readdirSync(dir)) {
    const full = join(dir, name)
    if (statSync(full).isDirectory()) {
      if (!SKIP_DIRS.includes(name)) out.push(...collectFiles(full))
      continue
    }
    if (!SCAN_EXT.includes(extname(name))) continue
    if (name.includes('.spec.') || name.includes('.test.')) continue
    out.push(full)
  }
  return out
}

/** 9 个表格令牌（--table-min-width 已于 v2.9.12 退役，不在列；
 *  --table-tr-bg 于批次 4/G2-4 案 B 新增：暗色整表白底行底令牌，桥 --el-table-tr/bg-bg-color） */
const TABLE_TOKENS = [
  '--table-header-padding',
  '--table-body-padding',
  '--table-header-word-break',
  '--table-body-word-break',
  '--table-header-bg',
  '--table-row-hover-bg',
  '--table-tr-bg',
  '--table-layout',
  '--table-width',
]

/** 6 个变量覆盖页（13 详情页中仅此 6 页覆写 --table-* 令牌；4 内联 .vue + 2 外链 .scss） */
const COVERED_PAGES = [
  'src/components/componentsdetails/OutAssetDetails.vue',
  'src/components/componentsdetails/WasteAssetDetails.vue',
  'src/components/componentsdetails/UnregisteredAssetDetails.vue',
  'src/components/componentsdetails/HardDiskSNDetails.vue',
  'src/components/componentsdetails/DamagedAssetDetails.scss',
  'src/components/componentsdetails/OperationLogDetails.scss',
]

/** 4 个覆盖变量名（E-4 三要素之一；像素值不断言） */
const OVERRIDE_TOKENS = [
  '--table-header-padding:',
  '--table-body-padding:',
  '--table-header-word-break:',
  '--table-body-word-break:',
]

describe('[批次 7/C-10] E-1 表格令牌真源', () => {
  it('variables.css :root 定义全部 9 个 --table-*，且各仅定义一次', () => {
    const css = read('src/styles/variables.css')
    // :root 块边界（html.dark 起于其后），块内计数防暗色块重复定义混入
    const rootStart = css.indexOf(':root {')
    const darkStart = css.indexOf('html.dark {')
    expect(rootStart).toBeGreaterThanOrEqual(0)
    expect(darkStart).toBeGreaterThan(rootStart)
    const rootBlock = css.slice(rootStart, darkStart)
    for (const token of TABLE_TOKENS) {
      expect(count(rootBlock, `${token}:`), `${token} 应在 :root 定义`).toBe(1)
    }
  })

  it('两个颜色令牌为 var() 引用主题感知令牌；html.dark 与 dark.css 零重复定义', () => {
    const css = read('src/styles/variables.css')
    const dark = read('src/styles/dark.css')
    // 引用关系断言（真源单一：颜色派生自主题感知令牌，非独立字面量）
    expect(css).toContain('--table-header-bg: var(--card-background-light);')
    // C-22/批次 9：派生源订正为 EP 官方同源 --el-fill-color-light（亮色 #f5f7fa 零变化，
    // 暗色 #2b2b2c 可见；旧派生 var(--background-color) 暗色与行底色同值已作废）
    expect(css).toContain('--table-row-hover-bg: var(--el-fill-color-light);')
    // 单一真源防呆：暗色块除 --table-tr-bg 主题感知派生（批次 4/G2-2，G2-5 锁恰一次）
    // 外不得重复定义任何 --table-*（重复即第二真源）；dark.css 维持零 --table-*。
    const darkStart = css.indexOf('html.dark {')
    const darkBlock = css.slice(darkStart)
    expect(count(darkBlock, '--table-tr-bg:'), '暗色块应恰定义 --table-tr-bg 一次').toBe(1)
    expect(count(darkBlock, '--table-') - count(darkBlock, '--table-tr-bg:')).toBe(0)
    expect(count(dark, '--table-')).toBe(0)
  })
})

describe('[批次 7/C-10] E-2 表格令牌消费点', () => {
  const MIXIN_FILE = 'src/assets/styles/common-forms.scss'
  const LIST_FILE = 'src/components/commoncomponents/CommonList.vue'

  it('维度一：逐令牌消费映射（批次 4/G1-1 后）——mixin 仅 --table-layout；hover/tr-bg 仅桥接；th/td 六令牌 + width 仅 CommonList', () => {
    const mixin = stripComments(read(MIXIN_FILE))
    const list = stripComments(read(LIST_FILE))
    for (const token of TABLE_TOKENS) {
      const inMixin = count(mixin, `var(${token},`)
      const inList = count(list, `var(${token},`)
      if (token === '--table-layout') {
        // G1-1 后 mixin 唯一保留消费：根级 table-layout（非 th/td 死规则，保留）
        expect(inMixin, '--table-layout 应被 mixin 消费').toBe(1)
        expect(inList, '--table-layout 应被 CommonList 消费').toBe(1)
      } else if (token === '--table-row-hover-bg' || token === '--table-tr-bg') {
        // hover（C-22/批次 9）与 tr-bg（批次 4/G2-4）消费点单源化——mixin/CommonList
        // 均不消费，全 src 唯一消费点 = element-variables.scss 全局桥接（E-5/E-6 锁桥接全串）
        expect(inMixin, `${token} 不应被 mixin 消费（桥接单源）`).toBe(0)
        expect(inList, `${token} 不应被 CommonList 消费（桥接单源）`).toBe(0)
      } else {
        // 批次 4/G1-1：mixin th/td 死规则删除后，th/td 六令牌 + --table-width 唯一
        // 生效源 = CommonList :deep（:427-440）；mixin 不再消费（死规则已清零，E-6 锁）
        expect(inMixin, `${token} 不应被 mixin 消费（G1-1 死规则已删）`).toBe(0)
        expect(inList, `${token} 应被 CommonList 消费`).toBe(1)
      }
    }
  })

  it('维度二：两边都消费的令牌 fallback 逐字一致（批次 4/G1-1 后仅 --table-layout）', () => {
    const mixin = read(MIXIN_FILE)
    const list = read(LIST_FILE)
    // G1-1 后 mixin 死规则删除，mixin+CommonList 两边都消费的令牌仅剩 --table-layout。
    // th/td 四令牌（header-bg/header-padding/双 word-break）原属「两边一致」集，现 mixin
    // 侧已删（死规则），仅 CommonList :deep 消费——其单源一致性由 E-6 死规则清零断言承接。
    const consistent = ['var(--table-layout, auto)']
    for (const expr of consistent) {
      expect(count(mixin, expr), `mixin 应含 ${expr}`).toBe(1)
      expect(count(list, expr), `CommonList 应含 ${expr}`).toBe(1)
    }
    // 兼容性防呆：fallback 不回退旧值 #f5f7fa（scrollbarTokens.spec.ts 负向断言同源）
    expect(mixin).not.toContain('#f5f7fa')
    expect(list).not.toContain('#f5f7fa')
  })

  it('维度三：body-padding 现状值锁定——CommonList 6px 8px（G1-1 后 mixin 死规则删除不消费）', () => {
    const mixin = read(MIXIN_FILE)
    const list = read(LIST_FILE)
    // 批次 4/G1-1（2026-12-18）：mixin 内层 td 死规则删除后不再消费 --table-body-padding，
    // 2026-12-14 入账的「mixin 12px 通用宽松 / CommonList 6px 8px 紧凑」有意差异随死规则
    // 删除而消解——body-padding 唯一生效源收敛为 CommonList :deep 的 6px 8px。
    expect(count(list, 'var(--table-body-padding, 6px 8px)')).toBe(1)
    expect(count(mixin, '--table-body-padding')).toBe(0)
    // 防漂移：CommonList 内 --table-body-padding 消费仅此一种 fallback 形态
    expect(count(list, '--table-body-padding')).toBe(1)
  })

  it('两个消费文件均零 !important', () => {
    const mixin = stripComments(read(MIXIN_FILE))
    const list = stripComments(read(LIST_FILE))
    expect(count(mixin, '!important')).toBe(0)
    expect(count(list, '!important')).toBe(0)
  })
})

describe('[批次 7/C-10] E-3 零回潮（fail-closed）', () => {
  it('stripComments 后 src/**/*.{vue,scss,css} 无 !important 活规则', () => {
    const srcRoot = resolveRepoFile('src')
    const files = collectFiles(srcRoot)
    expect(files.length).toBeGreaterThan(0) // 防扫描器空转假绿
    const offenders: string[] = []
    for (const file of files) {
      const body = stripComments(readFileSync(file, 'utf-8'))
      if (body.includes('!important')) offenders.push(file)
    }
    expect(offenders, `!important 回潮文件：${offenders.join(', ')}`).toEqual([])
  })

  it('componentsdetails/** 无 :deep(.el-table 覆盖', () => {
    const dir = resolveRepoFile('src/components/componentsdetails')
    const files = collectFiles(dir)
    expect(files.length).toBeGreaterThan(0)
    const offenders: string[] = []
    for (const file of files) {
      const body = stripComments(readFileSync(file, 'utf-8'))
      if (body.includes(':deep(.el-table')) offenders.push(file)
    }
    expect(
      offenders,
      `componentsdetails :deep(.el-table 回潮文件：${offenders.join(', ')}`,
    ).toEqual([])
  })
})

describe('[批次 7/C-10] E-4 变量覆盖页源码锁（全量 6 页）', () => {
  // 口径注记：本组断言锁的是「源码级声明存在」——.table-container 选择器 +
  // @include table-container + 4 个覆盖变量名；不断言像素值（UI 微调不碎）。
  // 运行时是否生效由 batch7 走查（report.tableDiagnostic）判定，二者不互替：
  // C-22/批次 9 订正口径：mixin 内层 th/td/tr 无 :deep、scope id 到不了 EP 内部
  // 元素（死规则），但 6 覆盖页 padding/word-break 生效源 = CommonList :deep 规则
  // + --table-* 变量跨 scoped 继承（batch7 运行时裁决，非死规则页面）。
  // tr:hover 缺口已由批次 9 方案 B+ 桥接收口（见 E-5）；th/td 内层死规则统一化
  // 已由批次 4（G1-1）收口——mixin 死规则删除 + CommonList :deep 唯一生效源，
  // 断言见 E-6（本组 E-4 仍只锁 6 变量覆盖页三要素，不重复 th/td 面）。
  it('6 个覆盖页三要素齐全：.table-container + @include table-container + 4 覆盖变量名', () => {
    for (const rel of COVERED_PAGES) {
      const body = stripComments(read(rel))
      expect(body.includes('.table-container'), `${rel} 缺 .table-container 选择器`).toBe(true)
      expect(body.includes('@include table-container'), `${rel} 缺 @include table-container`).toBe(
        true,
      )
      for (const token of OVERRIDE_TOKENS) {
        expect(body.includes(token), `${rel} 缺覆盖变量 ${token}`).toBe(true)
      }
    }
  })

  it('排除面防呆：@include 但零覆盖的页不得被 E-4 集合误锚（--table-* 定义计数为 0）', () => {
    // E-4 仅锚 6 个变量覆盖页；以下页面有 @include table-container 但零 --table-*
    // 覆盖——若日后误加入 COVERED_PAGES 或覆盖机制漂移，此断言先行判红提示复核。
    const zeroOverridePages = [
      'src/components/componentsdetails/BrokenAssetDetails.vue',
      'src/components/componentsdetails/ContractDetails.vue',
      'src/components/componentsdetails/AssetContentDetails.vue',
    ]
    for (const rel of zeroOverridePages) {
      const body = read(rel)
      expect(body.includes('--table-'), `${rel} 出现 --table-* 引用，E-4 集合需复核`).toBe(false)
    }
    // 正向：6 覆盖页确实含覆盖声明（防 COVERED_PAGES 列表本身漂移）
    for (const rel of COVERED_PAGES) {
      expect(read(rel).includes('--table-header-padding:'), `${rel} 应含覆盖声明`).toBe(true)
    }
  })
})

describe('[批次 9/C-22] E-5 tr:hover 死规则清零 + 全局桥接单源', () => {
  // 口径：扫描复用 E-3 同款 collectFiles（SKIP_DIRS + *.spec.* 排除）——本文件
  // 自身含 --table-row-hover-bg 与 tr:hover 断言字面量（:119/:161 等），裸扫必自红。
  // th/td 内层死规则统一化已由批次 4（G1-1）收口，断言见 E-6；本组 E-5 仍只锁 tr:hover 面。
  const HOVER_TOKEN = '--table-row-hover-bg'
  const BRIDGE_FILE = 'src/assets/styles/element-variables.scss'
  const BRIDGE_DECL =
    '--el-table-row-hover-bg-color: var(--table-row-hover-bg, var(--el-fill-color-light));'

  it('mixin 与 CommonList 零 tr:hover 规则（死规则/并列规则已删，C-22 缺陷 a/b）', () => {
    for (const rel of [
      'src/assets/styles/common-forms.scss',
      'src/components/commoncomponents/CommonList.vue',
    ]) {
      const body = stripComments(read(rel))
      expect(body.includes('tr:hover'), `${rel} 不得再含 tr:hover 规则`).toBe(false)
    }
  })

  it('桥接声明存在且 fallback 逐字 == 令牌派生源（单源闭合，C-22 方案 B+）', () => {
    const bridge = read(BRIDGE_FILE)
    expect(count(bridge, BRIDGE_DECL), 'element-variables.scss 应含桥接声明全串').toBe(1)
    // fallback 与 variables.css 令牌派生源逐字一致——令牌链断裂时降级回 EP 官方默认
    expect(
      count(read('src/styles/variables.css'), `${HOVER_TOKEN}: var(--el-fill-color-light);`),
    ).toBe(1)
  })

  it('全 src 生产文件（stripComments 后）该令牌唯一消费点 = 桥接（防回潮多源）', () => {
    const srcRoot = resolveRepoFile('src')
    const files = collectFiles(srcRoot)
    expect(files.length).toBeGreaterThan(0) // 防扫描器空转假绿
    const consumers: string[] = []
    for (const file of files) {
      const body = stripComments(readFileSync(file, 'utf-8'))
      if (body.includes(`var(${HOVER_TOKEN},`)) consumers.push(file)
    }
    expect(
      consumers.map((f) => f.replace(/\\/g, '/').split('/src/')[1]),
      `var(--table-row-hover-bg 消费点应仅桥接一处：${consumers.join(', ')}`,
    ).toEqual(['assets/styles/element-variables.scss'])
  })
})

describe('[批次 4/G1-1+G2-4] E-6 th/td 死规则清零 + 行底桥接单源 + 暗色派生', () => {
  // 口径注记（G1-1 拍板 2026-12-18）：th/td 内层统一化 = 删 mixin 死规则 +
  // 保留 CommonList :deep（:427-440）唯一生效源 + --table-* 令牌派生；否决
  // 统一 :deep 化扩散（F12 禁令 + 批次 9 方案 A 四硬伤 + DR-2 31 份复制）。
  // 16 @include 页与 31 直渲染页交集为空 → mixin 内层 th/td 选择器 scoped 编译后
  // scope id 到不了 EP 内部元素，本就是死规则，删除零视觉变化（padding/word-break
  // 生效源 = CommonList :deep + 变量跨 scoped 继承，批次 9 已裁决）。
  const MIXIN_FILE = 'src/assets/styles/common-forms.scss'
  const BRIDGE_FILE = 'src/assets/styles/element-variables.scss'
  const TR_BG_TOKEN = '--table-tr-bg'
  // 行底桥接全串（与批次 9 hover 桥同构，(0,1,1) > EP 变量声明处 (0,1,0)）
  const TR_BG_BRIDGE_DECL =
    '--el-table-tr-bg-color: var(--table-tr-bg, var(--el-fill-color-blank));'
  const TABLE_BG_BRIDGE_DECL =
    '--el-table-bg-color: var(--table-tr-bg, var(--el-fill-color-blank));'

  it('G1-1：mixin 内层 th/td 死规则已清零（.el-table__header-wrapper th / .el-table__body-wrapper td 不再存在）', () => {
    const mixin = stripComments(read(MIXIN_FILE))
    expect(
      mixin.includes('.el-table__header-wrapper th'),
      'common-forms.scss 不得再含 .el-table__header-wrapper th 死规则',
    ).toBe(false)
    expect(
      mixin.includes('.el-table__body-wrapper td'),
      'common-forms.scss 不得再含 .el-table__body-wrapper td 死规则',
    ).toBe(false)
  })

  it('G2-4：mixin 保留 .el-table 根级 table-layout 令牌消费（死规则删除不伤根级规则）', () => {
    const mixin = stripComments(read(MIXIN_FILE))
    expect(count(mixin, 'var(--table-layout, auto)'), 'mixin 应保留根级 table-layout 消费').toBe(1)
  })

  it('G2-4：variables.css :root 派生 --table-tr-bg（亮色 = EP 官方 blank 同源，零视觉回归）', () => {
    const css = read('src/styles/variables.css')
    const rootStart = css.indexOf(':root {')
    const darkStart = css.indexOf('html.dark {')
    expect(rootStart).toBeGreaterThanOrEqual(0)
    expect(darkStart).toBeGreaterThan(rootStart)
    const rootBlock = css.slice(rootStart, darkStart)
    expect(
      count(rootBlock, `${TR_BG_TOKEN}: var(--el-fill-color-blank);`),
      ':root 应以 EP 官方 blank 同源派生 --table-tr-bg（亮色 #fff 零回归）',
    ).toBe(1)
  })

  it('G2-5：html.dark 块定义 --table-tr-bg 一次（暗色行底令牌，非第二真源）', () => {
    const css = read('src/styles/variables.css')
    const darkStart = css.indexOf('html.dark {')
    expect(darkStart).toBeGreaterThanOrEqual(0)
    const darkBlock = css.slice(darkStart)
    expect(count(darkBlock, `${TR_BG_TOKEN}:`), 'html.dark 应定义 --table-tr-bg 一次').toBe(1)
  })

  it('G2-4：桥接声明存在且 fallback 逐字 == 令牌派生源（行底单源闭合，与 hover 桥同构）', () => {
    const bridge = read(BRIDGE_FILE)
    expect(count(bridge, TR_BG_BRIDGE_DECL), 'element-variables.scss 应含 tr-bg 桥接全串').toBe(1)
    expect(
      count(bridge, TABLE_BG_BRIDGE_DECL),
      'element-variables.scss 应含 table-bg 桥接全串',
    ).toBe(1)
    // fallback 与 variables.css 令牌派生源逐字一致——令牌链断裂时降级回 EP 官方 blank
    expect(
      count(read('src/styles/variables.css'), `${TR_BG_TOKEN}: var(--el-fill-color-blank);`),
    ).toBe(1)
  })

  it('G2-4：全 src 生产文件（stripComments 后）--table-tr-bg 唯一消费点 = 桥接（防回潮多源）', () => {
    const srcRoot = resolveRepoFile('src')
    const files = collectFiles(srcRoot)
    expect(files.length).toBeGreaterThan(0) // 防扫描器空转假绿
    const consumers: string[] = []
    for (const file of files) {
      const body = stripComments(readFileSync(file, 'utf-8'))
      if (body.includes(`var(${TR_BG_TOKEN},`)) consumers.push(file)
    }
    expect(
      consumers.map((f) => f.replace(/\\/g, '/').split('/src/')[1]),
      `var(--table-tr-bg 消费点应仅桥接一处：${consumers.join(', ')}`,
    ).toEqual(['assets/styles/element-variables.scss'])
  })

  it('G2-3：--el-fill-color-blank 全 src 仍零定义（G2-4 案 B 不覆盖 EP 全局 blank 令牌）', () => {
    const srcRoot = resolveRepoFile('src')
    const files = collectFiles(srcRoot)
    expect(files.length).toBeGreaterThan(0)
    // 案 B 波及面锁表格：blank 是 EP 全局令牌（input/popover 等消费），项目不得定义
    // （现状仅 NotificationBell.vue 一处消费、零定义——定义即制造 EP 全局副作用）
    const definers: string[] = []
    for (const file of files) {
      const body = stripComments(readFileSync(file, 'utf-8'))
      if (body.includes('--el-fill-color-blank:')) definers.push(file)
    }
    expect(
      definers.map((f) => f.replace(/\\/g, '/').split('/src/')[1]),
      `--el-fill-color-blank 项目侧应零定义（G2-4 案 B）：${definers.join(', ')}`,
    ).toEqual([])
  })

  // G2-6（ID-2 运行时裁决 2026-12-26）：暗色展开单元格白框根因 = EP
  // --el-table-expanded-cell-bg-color 默认消费 fill-color-blank（var.scss:996、
  // table.scss:104-105），项目三桥（hover/tr-bg/bg-color）未覆盖该项 → 暗色展开格
  // rgb(255,255,255)。修法同构复用 --table-tr-bg（DR-1 不新增令牌），不覆盖 EP 全局
  // blank（G2-3 不破）。运行时先红证据：readings-dev-before.json expand-grouped
  // 明暗均 WHITE_BOX_EXPOSED。
  it('G2-6：展开单元格底色桥接（--el-table-expanded-cell-bg-color → --table-tr-bg 单源，ID-2）', () => {
    const bridge = read(BRIDGE_FILE)
    // 全串与 :root/tr-bg 桥（TR_BG_BRIDGE_DECL）逐字同构，仅变量名换 expanded-cell
    const EXPANDED_BRIDGE_DECL =
      '--el-table-expanded-cell-bg-color: var(--table-tr-bg, var(--el-fill-color-blank));'
    expect(count(bridge, EXPANDED_BRIDGE_DECL), 'element-variables.scss 应含展开格桥接全串').toBe(1)
    // fallback 与 variables.css 令牌派生源逐字一致——令牌链断裂时降级回 EP 官方 blank
    expect(
      count(read('src/styles/variables.css'), `${TR_BG_TOKEN}: var(--el-fill-color-blank);`),
    ).toBe(1)
  })
})
