/**
 * @file 请求序号守卫单源护栏（C-21 收口升级，DR-1 防回潮）
 * @module src/__tests__/requestSequenceSingleSource
 *
 * @description
 *   2026-12-27 升级：从「8 文件名单制」升级为「全量 AST 扫描 + 精确双表 + 消费文件
 *   双向集合约束」的 fail-closed 护栏。漏网点 stores/dashboard.ts::trendRequestId 因
 *   变量名不含 "seq" 子串而逃过历次 rg 名称口径（14→13→5→9 结构性盲区），
 *   本护栏以名称无关的 AST 三元组判定捕获之。
 *
 *   扫描范围：src 下全部 .ts / .vue 递归全量；排除 __tests__ 目录、spec 与 test 测试文件、
 *   工厂自身（精确相对路径 utils/requestSequence.ts——其内部 let seq = 0 / ++seq / s === seq
 *   构成完整三元组，名称模式排除会误伤）。.vue 以字符串循环定位抽取【全部】script 块内容并
 *   逐块维护原始行偏移，不引入新依赖（2026-12-28 加固：旧版只取首块，多块 .vue 的后块
 *   守卫构成扫描盲区）。枚举/读取异常直接抛出判红，不回退空集合（fail-closed）；.vue
 *   无 script 块或任一块未闭合同判红；扫描结果为空或缺少 .vue 覆盖判红。
 *
 *   三元组判定（同一 script 块内；多块文件逐块判定后按 key 全局去重，保留首现行号）：
 *     ① 计数器声明 let x = 0 | 1 | -1（VariableDeclaration + 数字字面量初始化器 + Let 标志；
 *        -1 为 UnaryExpression(MinusToken, 1) 形态）。for 初始化器里的声明排除——
 *        for (let page = 1; ...) 是循环计数器非竞态守卫（判据：node.parent.parent 为
 *        ForStatement 且 node.parent.parent.initializer === node.parent），真实仓命中
 *        auditLogStore.ts 的 FETCH_ALL_MAX_PAGES 翻页循环，不排除即制造假阳性。
 *     ② 递增形态五支：++x / x++ / x += 1 / x = x + 1 / x = 1 + x（2026-12-28 加固：
 *        旧版只认前四支中的 ++/x++/x+=1，let x = 1 与 x = x + 1 写法构成假绿盲区）
 *     ③ x 与同块另一局部标识符 y 进行相等/不等/小于/小于等于/大于/大于等于比较
 *        （y 可以是捕获变量如 const s = ++xSeq，也可以是其他声明变量；y 须是局部声明名
 *        或参数名——裸标识符比较不构成命中）
 *   命中键格式：src/相对路径::变量名；保留命中行号与操作符用于失败诊断。
 *   若扩展运算符在真实仓产生非竞态误报，必须人工归类记录，不直接扩大豁免表。
 *
 *   双表语义：
 *     - LEGACY_RACE_EXEMPTIONS：活跃存量豁免（2 键，均 nextTick 选中同步语义），与
 *       inlineGuardKeys 精确相等——多一项（新增或未收口守卫）判红、少一项（豁免过期）判红。
 *     - NON_RACE_WATCHLIST：非竞态冻结观察（batchRowSeq 声明须在、两表不相交）。判定口径：
 *       watchlist 键【允许】构成三元组命中（如 reconnectAttempts 的 >= 上限检查 + ++ 递增
 *       即成立），但从 extra 中排除、不入活跃豁免表——即「命中不判红、亦不放行」；
 *       声明被删除/改名判红，须人工重新归类。
 *     - EXPECTED_CONSUMER_FILES：消费文件双向集合（11 文件精确相等 + 每文件调用数恰 1）——
 *       新增合法消费方须同步登记，删除调用与守卫因集合缺项判红。
 *
 *   落地层：vitest。【本地快检必须用 npm test 或 npm run test:coverage】——
 *   npm run test:unit 带 --exclude 'src/__tests__/**'（package.json:23），不触达本护栏，
 *   跑它得到的是「护栏未执行」而非「护栏通过」的假绿结论；npm test / npm run test:coverage
 *   会执行本护栏；CI 经 .github/workflows/ci.yml 的 npm run test:coverage 触达。
 */
import { dirname, resolve, relative, sep } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync, readdirSync, statSync } from 'node:fs'
import ts from 'typescript'
import { describe, it, expect } from 'vitest'

// vitest ESM 下 __dirname 不可用，经 import.meta.url 解析
const HERE = dirname(fileURLToPath(import.meta.url))
// 本 spec 位于 src/__tests__/，SRC_ROOT = src/
const SRC_ROOT = resolve(HERE, '..')

// 工厂自身精确相对路径（其内部 let seq = 0 / ++seq / s === seq 构成完整三元组，
// 必须按路径精确排除，名称模式排除会误伤）
const FACTORY_REL = 'utils/requestSequence.ts'

/** 活跃存量豁免（C-21 blurSeq 迁移后余 2 键，键格式 src/相对路径::变量名。
 *  两键均 nextTick 选中同步乱序守卫，非请求竞态语义——保留白名单，不随请求守卫收口 */
const LEGACY_RACE_EXEMPTIONS = new Set([
  'components/commoncomponents/CommonList.vue::syncSeq', // nextTick 选中同步，非请求竞态
  'components/asset/GroupedAssetChildTable.vue::syncSeq', // nextTick 选中同步，非请求竞态
])

/** 非竞态冻结观察（声明须在、不得入 inlineGuardKeys、两表不相交） */
const NON_RACE_WATCHLIST = new Set([
  'components/componentsdetails/AssetTypeDetails.vue::batchRowSeq',
  // [C-21 补漏新发现 2026-12-27] reconnectAttempts 为重连次数计数器
  // （reconnectAttempts >= MAX_RECONNECT_ATTEMPTS 上限检查 + reconnectAttempts++ 递增），
  // 非请求竞态守卫（无「仅最新响应可写状态」语义），全量扫描首跑人工归类登记。
  'composables/useNotificationConnection.ts::reconnectAttempts',
])

/** 消费文件双向集合（迁移 useFormLinkage.ts 后 11 文件） */
const EXPECTED_CONSUMER_FILES = new Set([
  'composables/usePagedList.ts',
  'composables/useExportableAssets.ts',
  'composables/useGroupedAssetList.ts',
  'composables/usePaginationSearchState.ts',
  'composables/useSuggestionFetcher.ts',
  'composables/useFormLinkage.ts',
  'stores/notificationStore.ts',
  'stores/createEntityStore.ts',
  'stores/auditLogStore.ts',
  'stores/dashboard.ts',
  'components/componentsdetails/components/DepartmentEmployeeList.vue',
])

interface TripleHit {
  key: string
  declLine: number
  incLine: number
  cmpLine: number
  op: string
}

/** 比较运算符集合（相等/不等/小于/小于等于/大于/大于等于） */
const CMP_OPS = new Set<number>([
  ts.SyntaxKind.EqualsEqualsEqualsToken,
  ts.SyntaxKind.ExclamationEqualsEqualsToken,
  ts.SyntaxKind.LessThanToken,
  ts.SyntaxKind.LessThanEqualsToken,
  ts.SyntaxKind.GreaterThanToken,
  ts.SyntaxKind.GreaterThanEqualsToken,
])

/** 递归收集 src/ 下所有 .ts/.vue 文件（排除规则见下），返回 src/ 相对路径（正斜杠） */
function collectSourceFiles(): string[] {
  const out: string[] = []
  const walk = (dir: string) => {
    let entries: string[]
    try {
      entries = readdirSync(dir)
    } catch (e) {
      // fail-closed：枚举异常直接抛出判红，不回退空集合
      throw new Error(`护栏扫描枚举失败 ${dir}: ${(e as Error).message}`)
    }
    for (const name of entries) {
      const full = resolve(dir, name)
      let st
      try {
        st = statSync(full)
      } catch (e) {
        throw new Error(`护栏扫描 stat 失败 ${full}: ${(e as Error).message}`)
      }
      if (st.isDirectory()) {
        // 排除 __tests__ 目录
        if (name === '__tests__') continue
        walk(full)
      } else if (st.isFile()) {
        if (!/\.(ts|vue)$/.test(name)) continue
        // 排除 spec/test 测试文件
        if (/\.(spec|test)\.[^/]+$/.test(name)) continue
        const rel = relative(SRC_ROOT, full).split(sep).join('/')
        // 精确排除工厂自身
        if (rel === FACTORY_REL) continue
        out.push(rel)
      }
    }
  }
  walk(SRC_ROOT)
  return out
}

interface SourceBlock {
  source: ts.SourceFile
  lineOffset: number
}

/** 读取文件并返回全部 script 块 [{ 文本, 行偏移 }]：
 *  .ts 整文件单块；.vue 循环抽取全部 <script...>...</script> 块并逐块维护原始行偏移
 *  （2026-12-28 加固：旧版正则 exec 只取首块，多块 .vue 的后块构成扫描盲区）。
 *  fail-closed：读取异常、.vue 无 script 块、任一块未闭合均抛出判红，不回退空集合。 */
function readSource(relPath: string): { text: string; lineOffset: number }[] {
  const full = resolve(SRC_ROOT, relPath)
  let raw: string
  try {
    raw = readFileSync(full, 'utf-8')
  } catch (e) {
    // fail-closed：读取异常直接抛出判红
    throw new Error(`护栏扫描读取失败 ${relPath}: ${(e as Error).message}`)
  }
  if (!relPath.endsWith('.vue')) {
    return [{ text: raw, lineOffset: 0 }]
  }
  // .vue：循环定位全部 script 开闭标签对，逐块维护原始行偏移
  const blocks: { text: string; lineOffset: number }[] = []
  const openRe = /<script\b[^>]*>/g
  let m: RegExpExecArray | null
  while ((m = openRe.exec(raw)) !== null) {
    const scriptStart = m.index + m[0].length
    const closeIdx = raw.indexOf('</script>', scriptStart)
    if (closeIdx < 0) {
      throw new Error(`护栏扫描：${relPath} script 块未闭合（自偏移 ${scriptStart} 起）`)
    }
    const text = raw.slice(scriptStart, closeIdx)
    // 行偏移 = script 开始前的换行数（使行号映射回 .vue 原始文件）
    const lineOffset = raw.slice(0, scriptStart).split('\n').length - 1
    blocks.push({ text, lineOffset })
    openRe.lastIndex = closeIdx + '</script>'.length
  }
  if (blocks.length === 0) {
    throw new Error(`护栏扫描：${relPath} 未找到 script 块`)
  }
  return blocks
}

function parseSource(relPath: string): SourceBlock[] {
  return readSource(relPath).map(({ text, lineOffset }) => ({
    source: ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true),
    lineOffset,
  }))
}

/** 1-based 行号（含 .vue 偏移） */
function lineOf(source: ts.SourceFile, pos: number, lineOffset: number): number {
  return source.getLineAndCharacterOfPosition(pos).line + 1 + lineOffset
}

/** 计数器初始化器字面量判定：0 / 1 / -1（-1 为 UnaryExpression(MinusToken, NumericLiteral 1）。
 *  三分支显式枚举——早期写法「非 '0' 即只查 -1」会漏掉 1，令 let x = 1 声明的条件①不成立 */
function isCounterInit(node: ts.Node): boolean {
  if (ts.isNumericLiteral(node)) {
    return node.text === '0' || node.text === '1'
  }
  return (
    ts.isUnaryExpression(node) &&
    node.operator === ts.SyntaxKind.MinusToken &&
    ts.isNumericLiteral(node.operand) &&
    node.operand.text === '1'
  )
}

/** for 初始化器里的声明排除：for (let page = 1; ...) 是循环计数器非竞态守卫。
 *  判据：node.parent.parent 为 ForStatement 且 node.parent.parent.initializer === node.parent
 *  （真实仓命中 auditLogStore.ts 的 FETCH_ALL_MAX_PAGES 翻页循环——声明种子泛化至 0|1|-1
 *  后不排除即制造假阳性，watchlist 与豁免表精确相等语义会被破坏） */
function isForInitDecl(node: ts.VariableDeclaration): boolean {
  const list = node.parent
  if (!list || !ts.isVariableDeclarationList(list)) return false
  // ForStatement 仅有单数 initializer（initializers 属 ForIn/ForOf），故只比对单数形态
  const container = list.parent
  return !!container && ts.isForStatement(container) && container.initializer === list
}

/** 计数器声明判定（三元组条件① 与 watchlist 冻结断言【共用单源】，DR-1 防两处实现漂移）：
 *  let/const/var x = 0|1|-1，排除 for 初始化器；varName 缺省时任意名命中。
 *  const 一并纳入：捕获变量写法 const seq = 0 同构竞态守卫（泛化口径，见文件头三元组①） */
function isCounterDecl(node: ts.Node, varName?: string): boolean {
  return (
    ts.isVariableDeclaration(node) &&
    ts.isIdentifier(node.name) &&
    (varName === undefined || node.name.text === varName) &&
    !!node.initializer &&
    isCounterInit(node.initializer) &&
    !!node.parent &&
    ts.isVariableDeclarationList(node.parent) &&
    !isForInitDecl(node)
  )
}

/**
 * AST 三元组判定：同 script 块内 ① let x = 0|1|-1 ② 递增五支 ③ x 与另一局部标识符比较。
 * 返回命中列表（key + 三处行号 + 操作符）。多块文件由调用方逐块调用后按 key 全局去重。
 */
function collectTripleHits(source: ts.SourceFile, lineOffset: number): TripleHit[] {
  const decls = new Map<string, number>() // varName -> let x = 0 声明行号
  const incs = new Map<string, number>() // varName -> 递增行号（首个）
  const localNames = new Set<string>() // 所有局部标识符（声明 + 参数），用于比较对方判定
  const cmpPairs: { name: string; other: string; line: number; op: string }[] = []

  const visit = (node: ts.Node) => {
    // ① 计数器声明 let/const/var x = 0|1|-1（共用辅助判定，排除 for 初始化器）
    if (isCounterDecl(node)) {
      const name = (node as ts.VariableDeclaration).name as ts.Identifier
      if (!decls.has(name.text)) {
        decls.set(name.text, lineOf(source, node.pos, lineOffset))
      }
    }
    // ② ++x / x++
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      node.operator === ts.SyntaxKind.PlusPlusToken &&
      ts.isIdentifier(node.operand)
    ) {
      if (!incs.has(node.operand.text)) {
        incs.set(node.operand.text, lineOf(source, node.pos, lineOffset))
      }
    }
    // ② x += 1（BinaryExpression += 右值为数字字面量 1）
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.PlusEqualsToken &&
      ts.isIdentifier(node.left) &&
      node.right &&
      ts.isNumericLiteral(node.right) &&
      node.right.text === '1'
    ) {
      if (!incs.has(node.left.text)) {
        incs.set(node.left.text, lineOf(source, node.pos, lineOffset))
      }
    }
    // ② x = x + 1 / x = 1 + x（赋值右值为 PlusToken 且两侧为 {目标标识符, '1'} 无序对；
    //    2026-12-28 加固：旧版漏此形态构成假绿盲区）
    if (
      ts.isBinaryExpression(node) &&
      node.operatorToken.kind === ts.SyntaxKind.EqualsToken &&
      ts.isIdentifier(node.left) &&
      node.right &&
      ts.isBinaryExpression(node.right) &&
      node.right.operatorToken.kind === ts.SyntaxKind.PlusToken
    ) {
      const l = node.right.left
      const r = node.right.right
      const match =
        (ts.isIdentifier(l) &&
          l.text === node.left.text &&
          ts.isNumericLiteral(r) &&
          r.text === '1') ||
        (ts.isNumericLiteral(l) &&
          l.text === '1' &&
          ts.isIdentifier(r) &&
          r.text === node.left.text)
      if (match && !incs.has(node.left.text)) {
        incs.set(node.left.text, lineOf(source, node.pos, lineOffset))
      }
    }
    // ③ 比较：两侧均为标识符且运算符在比较集合内
    if (
      ts.isBinaryExpression(node) &&
      CMP_OPS.has(node.operatorToken.kind) &&
      ts.isIdentifier(node.left) &&
      ts.isIdentifier(node.right) &&
      node.left.text !== node.right.text
    ) {
      const line = lineOf(source, node.pos, lineOffset)
      const op = node.operatorToken.getText()
      cmpPairs.push({ name: node.left.text, other: node.right.text, line, op })
      cmpPairs.push({ name: node.right.text, other: node.left.text, line, op })
    }
    // 收集局部标识符（所有变量声明名 + 函数参数名）
    if (ts.isVariableDeclaration(node) && ts.isIdentifier(node.name)) {
      localNames.add(node.name.text)
    }
    if (
      (ts.isFunctionDeclaration(node) ||
        ts.isArrowFunction(node) ||
        ts.isFunctionExpression(node) ||
        ts.isMethodDeclaration(node)) &&
      node.parameters
    ) {
      for (const param of node.parameters) {
        if (ts.isIdentifier(param.name)) {
          localNames.add(param.name.text)
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)

  const hits: TripleHit[] = []
  const seen = new Set<string>()
  for (const p of cmpPairs) {
    // 三元组成立：p.name 有 let x = 0 声明 + 递增，p.other 是局部标识符（捕获变量或声明变量）
    if (decls.has(p.name) && incs.has(p.name) && localNames.has(p.other)) {
      const key = p.name
      if (!seen.has(key)) {
        seen.add(key)
        hits.push({
          key,
          declLine: decls.get(p.name)!,
          incLine: incs.get(p.name)!,
          cmpLine: p.line,
          op: p.op,
        })
      }
    }
  }
  return hits
}

/** 统计 createRequestSequence() 调用次数（排除工厂自身，本扫描已排除） */
function countCreateRequestSequenceCalls(source: ts.SourceFile): number {
  let count = 0
  const visit = (node: ts.Node) => {
    if (
      ts.isCallExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'createRequestSequence'
    ) {
      count++
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return count
}

/** 检查某变量是否存在计数器声明（watchlist 冻结断言用；与三元组条件①共用
 *  isCounterDecl 单源判定——0|1|-1 口径 + for 初始化器排除，防两处实现漂移） */
function hasCounterDecl(blocks: SourceBlock[], varName: string): boolean {
  return blocks.some(({ source }) => {
    let found = false
    const visit = (node: ts.Node) => {
      if (isCounterDecl(node, varName)) {
        found = true
      }
      ts.forEachChild(node, visit)
    }
    visit(source)
    return found
  })
}

describe('请求序号守卫单源护栏（C-21 收口升级：全量 AST + 双表 + 消费集合）', () => {
  it('扫描契约：全量 .ts/.vue 覆盖、fail-closed、非空且含 .vue', () => {
    const files = collectSourceFiles()
    // fail-closed：扫描结果为空判红
    expect(files.length, '护栏扫描结果为空——枚举或匹配逻辑失效').toBeGreaterThan(0)
    // 缺 .vue 覆盖判红
    const vueFiles = files.filter((f) => f.endsWith('.vue'))
    expect(vueFiles.length, '护栏扫描缺少 .vue 覆盖——.vue 抽取逻辑失效').toBeGreaterThan(0)
    // 工厂自身精确排除
    expect(files).not.toContain(FACTORY_REL)
    // 排除规则：无 __tests__、无 spec/test
    for (const f of files) {
      expect(f).not.toMatch(/__tests__/)
      expect(f).not.toMatch(/\.(spec|test)\.[^/]+$/)
    }
  })

  it('断言 a：活跃豁免集合与 inlineGuardKeys 精确相等 + watchlist 冻结 + 两表不相交', () => {
    const files = collectSourceFiles()
    const inlineGuardKeys = new Set<string>()
    const diag: string[] = []
    for (const rel of files) {
      // 多块 .vue 逐块判定，命中按 key 全局去重（保留首现行号）
      const seenKeys = new Set<string>()
      for (const { source, lineOffset } of parseSource(rel)) {
        for (const h of collectTripleHits(source, lineOffset)) {
          const key = `${rel}::${h.key}`
          if (seenKeys.has(key)) continue
          seenKeys.add(key)
          inlineGuardKeys.add(key)
          diag.push(`${key} 声明@${h.declLine} 递增@${h.incLine} 比较@${h.cmpLine}(${h.op})`)
        }
      }
    }

    // 多一项（新增或未收口守卫）判红、少一项（豁免过期）判红——精确相等
    // watchlist 键允许出现在 inlineGuardKeys（非竞态但构成三元组模式），从 extra 排除
    const extra = [...inlineGuardKeys].filter(
      (k) => !LEGACY_RACE_EXEMPTIONS.has(k) && !NON_RACE_WATCHLIST.has(k),
    )
    const missing = [...LEGACY_RACE_EXEMPTIONS].filter((k) => !inlineGuardKeys.has(k))
    expect(
      extra,
      `inlineGuardKeys 多出未登记键（新增或未收口守卫）：${extra.join(', ')}\n全部命中：${diag.join('\n')}`,
    ).toEqual([])
    expect(
      missing,
      `LEGACY_RACE_EXEMPTIONS 存在已失效键（豁免过期/守卫已收口）：${missing.join(', ')}`,
    ).toEqual([])

    // watchlist 冻结语义：声明须存在（跨全部 script 块检查）+ 两表不相交
    // （watchlist 键允许构成三元组命中——非竞态语义但模式成立，从 extra 排除即「命中不判红、
    //   亦不放行」；声明被删除/改名才判红，须人工重新归类）
    for (const watchKey of NON_RACE_WATCHLIST) {
      const [rel, varName] = watchKey.split('::')
      expect(
        hasCounterDecl(parseSource(rel), varName),
        `${watchKey} 声明被删除/改名——冻结观察失效，须人工归类`,
      ).toBe(true)
    }
    // 两表不相交：并集大小 = 两表大小之和
    const union = new Set([...LEGACY_RACE_EXEMPTIONS, ...NON_RACE_WATCHLIST])
    expect(union.size).toBe(LEGACY_RACE_EXEMPTIONS.size + NON_RACE_WATCHLIST.size)
  })

  it('断言 b：消费文件集合与 EXPECTED_CONSUMER_FILES 双向精确相等 + 每文件调用数恰 1', () => {
    const files = collectSourceFiles()
    const consumerFiles = new Map<string, number>() // rel -> 调用次数
    for (const rel of files) {
      // 多块 .vue 跨块累加计数（单块文件即原语义）
      const count = parseSource(rel).reduce(
        (sum, { source }) => sum + countCreateRequestSequenceCalls(source),
        0,
      )
      if (count > 0) {
        consumerFiles.set(rel, count)
      }
    }

    const actual = new Set(consumerFiles.keys())
    // 双向精确相等：多（未登记消费方）与少（缺项）均判红
    const extra = [...actual].filter((k) => !EXPECTED_CONSUMER_FILES.has(k))
    const missing = [...EXPECTED_CONSUMER_FILES].filter((k) => !actual.has(k))
    expect(
      extra,
      `消费文件多出未登记项（新增合法消费方须同步登记 EXPECTED_CONSUMER_FILES）：${extra.join(', ')}`,
    ).toEqual([])
    expect(
      missing,
      `EXPECTED_CONSUMER_FILES 存在缺项（删除调用与守卫判红）：${missing.join(', ')}`,
    ).toEqual([])

    // 每文件调用数恰 1
    for (const [rel, count] of consumerFiles) {
      expect(count, `${rel} createRequestSequence() 调用数 = ${count}，预期恰 1`).toBe(1)
    }
  })
})
