/**
 * [批次 7 / C-10] 表格令牌（--table-*）静态护栏。
 *
 * C-10 收口（2026-09-10，commits eb73f17/03f5630）：63 处 !important 消解，
 * --table-* 令牌体系收敛三层表格覆盖。本 spec 锁定收口成果防回潮：
 *   - E-1 真源：variables.css :root 定义 8 个 --table-*；两个颜色令牌为
 *     var() 引用主题感知令牌——断言引用关系，禁止在 html.dark 重复定义
 *     （重复定义即制造第二真源）。
 *   - E-2 消费点三维度：① 逐令牌消费映射（7 个在 mixin 消费、
 *     --table-width 仅 CommonList.vue 消费；C-22/批次 9 后 --table-row-hover-bg
 *     的 mixin/CommonList 消费点已删，唯一消费点 = element-variables.scss 桥接，
 *     由 E-5 锁定）；② 两边都消费的 5 个令牌（C-22 后 hover 项移出）
 *     fallback 默认值逐字一致；③ body-padding 锁定现状值（mixin 12px 12px /
 *     CommonList 6px 8px，差异为有意设计，2026-12-14 入账：mixin 通用宽松
 *     默认 / CommonList 列表页紧凑覆写，统一须走 CSS 变量注入而非改 fallback）。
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

/** 8 个表格令牌（--table-min-width 已于 v2.9.12 退役，不在列） */
const TABLE_TOKENS = [
  '--table-header-padding',
  '--table-body-padding',
  '--table-header-word-break',
  '--table-body-word-break',
  '--table-header-bg',
  '--table-row-hover-bg',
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
  it('variables.css :root 定义全部 8 个 --table-*，且各仅定义一次', () => {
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
    // 单一真源防呆：暗色块不得重复定义任何 --table-*（重复即第二真源）
    const darkStart = css.indexOf('html.dark {')
    expect(count(css.slice(darkStart), '--table-')).toBe(0)
    expect(count(dark, '--table-')).toBe(0)
  })
})

describe('[批次 7/C-10] E-2 表格令牌消费点', () => {
  const MIXIN_FILE = 'src/assets/styles/common-forms.scss'
  const LIST_FILE = 'src/components/commoncomponents/CommonList.vue'

  it('维度一：逐令牌消费映射——7 个在 mixin 消费，--table-width 仅 CommonList 消费，--table-row-hover-bg 仅桥接消费（C-22/批次 9）', () => {
    const mixin = stripComments(read(MIXIN_FILE))
    const list = stripComments(read(LIST_FILE))
    for (const token of TABLE_TOKENS) {
      const inMixin = count(mixin, `var(${token},`)
      const inList = count(list, `var(${token},`)
      if (token === '--table-width') {
        // mixin 根容器 width:100% 直写，不消费 --table-width
        expect(inMixin, '--table-width 不应被 mixin 消费').toBe(0)
        expect(inList, '--table-width 应仅被 CommonList 消费').toBe(1)
      } else if (token === '--table-row-hover-bg') {
        // C-22/批次 9：hover 消费点单源化——mixin 死规则与 CommonList 并列规则已删，
        // 全 src 唯一消费点 = element-variables.scss 全局桥接（E-5 锁桥接全串）
        expect(inMixin, '--table-row-hover-bg 不应被 mixin 消费（死规则已删）').toBe(0)
        expect(inList, '--table-row-hover-bg 不应被 CommonList 消费（并列规则已删）').toBe(0)
      } else {
        expect(inMixin, `${token} 应被 mixin 消费`).toBe(1)
        expect(inList, `${token} 应被 CommonList 消费`).toBe(1)
      }
    }
  })

  it('维度二：两边都消费的 5 个令牌 fallback 默认值逐字一致（C-22/批次 9：hover 项移出）', () => {
    const mixin = read(MIXIN_FILE)
    const list = read(LIST_FILE)
    // 5 个一致性令牌 → 期望的完整 var() 消费串（fallback 逐字相同）。
    // C-22/批次 9：--table-row-hover-bg 的旧一致项 var(--table-row-hover-bg,
    // var(--background-color)) 随 mixin/CommonList 两处消费点删除而移出——旧 fallback
    // 字面量已不存在于任何生产文件，无从断言「与旧值一致」；其新单源一致性由 E-5
    // 桥接全串断言（fallback 逐字 == 令牌派生源）承接。
    const consistent = [
      'var(--table-layout, auto)',
      'var(--table-header-bg, var(--card-background-light))',
      'var(--table-header-padding, 12px 12px)',
      'var(--table-header-word-break, normal)',
      'var(--table-body-word-break, normal)',
    ]
    for (const expr of consistent) {
      expect(count(mixin, expr), `mixin 应含 ${expr}`).toBe(1)
      expect(count(list, expr), `CommonList 应含 ${expr}`).toBe(1)
    }
    // 兼容性防呆：fallback 不回退旧值 #f5f7fa（scrollbarTokens.spec.ts 负向断言同源）
    expect(mixin).not.toContain('#f5f7fa')
    expect(list).not.toContain('#f5f7fa')
  })

  it('维度三：body-padding 现状值锁定——mixin 12px 12px / CommonList 6px 8px（有意差异，已入账）', () => {
    const mixin = read(MIXIN_FILE)
    const list = read(LIST_FILE)
    // 有意设计（2026-12-14 账本 v2.9.80 定性）：mixin 通用宽松默认 / CommonList
    // 列表页高密度紧凑覆写。统一须走 CSS 变量注入而非修改 fallback。
    expect(count(mixin, 'var(--table-body-padding, 12px 12px)')).toBe(1)
    expect(count(list, 'var(--table-body-padding, 6px 8px)')).toBe(1)
    // 防漂移：两文件内 --table-body-padding 消费仅此一种 fallback 形态
    expect(count(mixin, '--table-body-padding')).toBe(1)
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
  // tr:hover 缺口已由批次 9 方案 B+ 桥接收口（见 E-5）；th/td 内层规则统一化
  // 归另批（影响面 31 直接渲染文件集盘点），本 spec 不锁。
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
  // th/td 内层死规则统一化归另批（31 直接渲染文件集盘点），此处只锁 tr:hover 面。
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
