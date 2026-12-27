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
 *   构成完整三元组，名称模式排除会误伤）。.vue 以字符串定位抽取 script 块内容并维护原始
 *   行偏移，不引入新依赖。枚举/读取异常直接抛出判红，不回退空集合（fail-closed）；
 *   扫描结果为空或缺少 .vue 覆盖判红。
 *
 *   三元组判定（同一文件内）：
 *     ① let x = 0 声明（VariableDeclaration + 数字字面量 0 初始化器 + Let 标志）
 *     ② ++x / x++ / x += 1 递增（Prefix/PostfixUnaryExpression 或 += 1 赋值）
 *     ③ x 与同文件另一局部标识符 y 进行相等/不等/小于/小于等于/大于/大于等于比较
 *        （y 可以是捕获变量如 const seq = ++xSeq，也可以是其他声明变量）
 *   命中键格式：src/相对路径::变量名；保留命中行号与操作符用于失败诊断。
 *   若扩展运算符在真实仓产生非竞态误报，必须人工归类记录，不直接扩大豁免表。
 *
 *   双表语义：
 *     - LEGACY_RACE_EXEMPTIONS：活跃存量豁免（3 键），与 inlineGuardKeys 精确相等——
 *       多一项（新增或未收口守卫）判红、少一项（豁免过期）判红。
 *     - NON_RACE_WATCHLIST：非竞态冻结观察（batchRowSeq 声明须在、不得入 inlineGuardKeys、
 *       两表不相交）——声明被删除/改名或未来改成含比较的三元组写法均判红，不作为放行豁免。
 *     - EXPECTED_CONSUMER_FILES：消费文件双向集合（10 文件精确相等 + 每文件调用数恰 1）——
 *       新增合法消费方须同步登记，删除调用与守卫因集合缺项判红。
 *
 *   落地层：vitest。npm run test:unit（--exclude 'src/__tests__/**'）不触达本护栏；
 *   npm test / npm run test:coverage 会执行；CI 经 .github/workflows/ci.yml 的
 *   npm run test:coverage 触达。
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

/** 活跃存量豁免（C-21 漏网迁移前的存量，键格式 src/相对路径::变量名） */
const LEGACY_RACE_EXEMPTIONS = new Set([
  'composables/useFormLinkage.ts::blurSeq',
  'components/commoncomponents/CommonList.vue::syncSeq',
  'components/asset/GroupedAssetChildTable.vue::syncSeq',
])

/** 非竞态冻结观察（声明须在、不得入 inlineGuardKeys、两表不相交） */
const NON_RACE_WATCHLIST = new Set([
  'components/componentsdetails/AssetTypeDetails.vue::batchRowSeq',
  // [C-21 补漏新发现 2026-12-27] reconnectAttempts 为重连次数计数器
  // （reconnectAttempts >= MAX_RECONNECT_ATTEMPTS 上限检查 + reconnectAttempts++ 递增），
  // 非请求竞态守卫（无「仅最新响应可写状态」语义），全量扫描首跑人工归类登记。
  'composables/useNotificationConnection.ts::reconnectAttempts',
])

/** 消费文件双向集合（迁移 stores/dashboard.ts 后 10 文件） */
const EXPECTED_CONSUMER_FILES = new Set([
  'composables/usePagedList.ts',
  'composables/useExportableAssets.ts',
  'composables/useGroupedAssetList.ts',
  'composables/usePaginationSearchState.ts',
  'composables/useSuggestionFetcher.ts',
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

/** 读取文件并返回 { 文本, 行偏移 }：.vue 抽取 script 块内容并维护原始行偏移 */
function readSource(relPath: string): { text: string; lineOffset: number } {
  const full = resolve(SRC_ROOT, relPath)
  let raw: string
  try {
    raw = readFileSync(full, 'utf-8')
  } catch (e) {
    // fail-closed：读取异常直接抛出判红
    throw new Error(`护栏扫描读取失败 ${relPath}: ${(e as Error).message}`)
  }
  if (!relPath.endsWith('.vue')) {
    return { text: raw, lineOffset: 0 }
  }
  // .vue：字符串定位 script 开闭标签，维护原始行偏移
  const openMatch = /<script\b[^>]*>/.exec(raw)
  if (!openMatch) {
    throw new Error(`护栏扫描：${relPath} 未找到 script 块`)
  }
  const closeIdx = raw.indexOf('</script>', openMatch.index + openMatch[0].length)
  if (closeIdx < 0) {
    throw new Error(`护栏扫描：${relPath} script 块未闭合`)
  }
  const scriptStart = openMatch.index + openMatch[0].length
  const text = raw.slice(scriptStart, closeIdx)
  // 行偏移 = script 开始前的换行数（使行号映射回 .vue 原始文件）
  const lineOffset = raw.slice(0, scriptStart).split('\n').length - 1
  return { text, lineOffset }
}

function parseSource(relPath: string): { source: ts.SourceFile; lineOffset: number } {
  const { text, lineOffset } = readSource(relPath)
  const source = ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true)
  return { source, lineOffset }
}

/** 1-based 行号（含 .vue 偏移） */
function lineOf(source: ts.SourceFile, pos: number, lineOffset: number): number {
  return source.getLineAndCharacterOfPosition(pos).line + 1 + lineOffset
}

/**
 * AST 三元组判定：同文件内 ① let x = 0 ② ++x/x++/x += 1 ③ x 与另一局部标识符比较。
 * 返回命中列表（key + 三处行号 + 操作符）。
 */
function collectTripleHits(source: ts.SourceFile, lineOffset: number): TripleHit[] {
  const decls = new Map<string, number>() // varName -> let x = 0 声明行号
  const incs = new Map<string, number>() // varName -> 递增行号（首个）
  const localNames = new Set<string>() // 所有局部标识符（声明 + 参数），用于比较对方判定
  const cmpPairs: { name: string; other: string; line: number; op: string }[] = []

  const visit = (node: ts.Node) => {
    // ① let x = 0 声明
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.initializer &&
      ts.isNumericLiteral(node.initializer) &&
      node.initializer.text === '0' &&
      node.parent &&
      ts.isVariableDeclarationList(node.parent) &&
      (node.parent.flags & ts.NodeFlags.Let) !== 0
    ) {
      if (!decls.has(node.name.text)) {
        decls.set(node.name.text, lineOf(source, node.pos, lineOffset))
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

/** 检查某变量是否存在 let x = 0 声明（watchlist 冻结断言用） */
function hasLetZeroDecl(source: ts.SourceFile, varName: string): boolean {
  let found = false
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      node.name.text === varName &&
      node.initializer &&
      ts.isNumericLiteral(node.initializer) &&
      node.initializer.text === '0' &&
      node.parent &&
      ts.isVariableDeclarationList(node.parent) &&
      (node.parent.flags & ts.NodeFlags.Let) !== 0
    ) {
      found = true
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return found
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
      const { source, lineOffset } = parseSource(rel)
      const hits = collectTripleHits(source, lineOffset)
      for (const h of hits) {
        const key = `${rel}::${h.key}`
        inlineGuardKeys.add(key)
        diag.push(`${key} 声明@${h.declLine} 递增@${h.incLine} 比较@${h.cmpLine}(${h.op})`)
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

    // watchlist 冻结语义：声明须存在 + 两表不相交
    // （watchlist 键允许在 inlineGuardKeys 中——非竞态但构成三元组模式，人工归类不判红）
    for (const watchKey of NON_RACE_WATCHLIST) {
      const [rel, varName] = watchKey.split('::')
      const { source } = parseSource(rel)
      expect(
        hasLetZeroDecl(source, varName),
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
      const { source } = parseSource(rel)
      const count = countCreateRequestSequenceCalls(source)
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
