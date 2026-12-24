/**
 * @file 请求序号守卫单源护栏（C-21 收口，DR-1 防回潮）
 * @description 内联请求序号守卫（let xxxSeq = 0 / ++xxxSeq / seq !== xxxSeq）已全量迁移至
 *   utils/requestSequence.ts::createRequestSequence() 单源，本护栏防止回潮。
 *
 * 扫描范围与判定（TS AST 节点定位，不硬编码行号）：
 *   1. 受管 8 文件（composables + stores，排除 __tests__）：
 *      - 断言 a：零 let xxxSeq = 0 声明、零 ++xxxSeq / xxxSeq++ 自增、零 seq !== / === xxxSeq 裸比较
 *      - 断言 b：每文件 createRequestSequence() 调用实例恰 1（usePaginationSearchState 双入口共享仍为 1）
 *   2. 白名单：composables/useFormLinkage.ts（blurSeq，表单联动域，非请求守卫）
 *   3. fail-closed：受管文件缺失/读失败即抛错判红
 *
 * 落地层：vitest（沿 A-80 G-10 先例，未接入 CI 护栏）。
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, it, expect } from 'vitest'

// vitest ESM 下 __dirname 不可用，经 import.meta.url 解析
const HERE = dirname(fileURLToPath(import.meta.url))
// 新 spec 位于 src/__tests__/，SRC_ROOT = src/
const SRC_ROOT = resolve(HERE, '..')

// 受管 8 文件（相对 SRC_ROOT）
const MANAGED_FILES = [
  'composables/usePagedList.ts',
  'composables/useExportableAssets.ts',
  'composables/useGroupedAssetList.ts',
  'composables/usePaginationSearchState.ts',
  'composables/useSuggestionFetcher.ts',
  'stores/notificationStore.ts',
  'stores/createEntityStore.ts',
  'stores/auditLogStore.ts',
]

// 白名单：域内非请求守卫（blurSeq 属表单联动域）
const WHITELIST_FILES = new Set(['composables/useFormLinkage.ts'])

function parseSource(relPath: string): ts.SourceFile {
  const text = readFileSync(resolve(SRC_ROOT, relPath), 'utf-8')
  return ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true)
}

/**
 * 断言 a：检测内联序号守卫模式
 * - let xxxSeq = 0（VariableDeclaration + 数字字面量 0 初始化器，名含 Seq）
 * - ++xxxSeq / xxxSeq++（Prefix/PostfixUnaryExpression，操作数 Identifier 名含 Seq）
 * - seq !== xxxSeq / seq === xxxSeq（BinaryExpression，两侧 Identifier 比对，一侧名含 Seq）
 */
function collectInlineSeqViolations(source: ts.SourceFile): string[] {
  const hits: string[] = []
  const visit = (node: ts.Node) => {
    // let xxxSeq = 0
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      /Seq$/i.test(node.name.text) &&
      node.initializer &&
      ts.isNumericLiteral(node.initializer) &&
      node.initializer.text === '0'
    ) {
      hits.push(`let ${node.name.text} = 0`)
    }
    // ++xxxSeq / xxxSeq++
    if (
      (ts.isPrefixUnaryExpression(node) || ts.isPostfixUnaryExpression(node)) &&
      (node.operator === ts.SyntaxKind.PlusPlusToken ||
        node.operator === ts.SyntaxKind.MinusMinusToken) &&
      ts.isIdentifier(node.operand) &&
      /Seq$/i.test(node.operand.text)
    ) {
      const op = ts.isPrefixUnaryExpression(node) ? '++' : '++'
      hits.push(`${op}${node.operand.text}`)
    }
    // seq !== xxxSeq / seq === xxxSeq（Identifier 比对，一侧名含 Seq）
    if (
      ts.isBinaryExpression(node) &&
      (node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.ExclamationEqualsToken ||
        node.operatorToken.kind === ts.SyntaxKind.EqualsEqualsToken) &&
      ts.isIdentifier(node.left) &&
      ts.isIdentifier(node.right) &&
      (/Seq$/i.test(node.left.text) || /Seq$/i.test(node.right.text))
    ) {
      const op = node.operatorToken.getText()
      hits.push(`${node.left.text} ${op} ${node.right.text}`)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return hits
}

/**
 * 断言 b：统计 createRequestSequence() 调用实例数
 */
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

describe('请求序号守卫单源护栏（C-21 收口）', () => {
  it.each(MANAGED_FILES)('%s 断言 a：零内联序号守卫模式', (relPath) => {
    const source = parseSource(relPath)
    const violations = collectInlineSeqViolations(source)
    expect(
      violations,
      `${relPath} 出现内联序号守卫: ${violations.join(', ')}——须改用 createRequestSequence()`,
    ).toEqual([])
  })

  it.each(MANAGED_FILES)('%s 断言 b：createRequestSequence() 实例恰 1', (relPath) => {
    const source = parseSource(relPath)
    const count = countCreateRequestSequenceCalls(source)
    expect(count, `${relPath} createRequestSequence() 实例数 = ${count}，预期 1`).toBe(1)
  })

  it('白名单 useFormLinkage.ts 不在受管域（防误扫）', () => {
    // useFormLinkage.ts 的 blurSeq 属表单联动域，非请求守卫，不应被断言 a 命中
    // 此处反向验证：若误将 useFormLinkage 加入 MANAGED_FILES，断言 a 会因 blurSeq 判红
    // 本用例仅确认白名单配置正确，不实际扫描
    expect(WHITELIST_FILES.has('composables/useFormLinkage.ts')).toBe(true)
    expect(MANAGED_FILES).not.toContain('composables/useFormLinkage.ts')
  })
})
