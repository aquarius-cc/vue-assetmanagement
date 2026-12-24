/**
 * @file 资产状态键字面量单源守卫（BF-252/2.4，DR-1 防回潮）
 * @description 8 态字符串字面量（in_store/in_use/recycled_pending/broken/repairing/lost/damaged/scrapped）
 *   仅允许存在于 types/asset.ts 的 AssetCurrentStatus 枚举定义（唯一事实源）。
 *
 * 扫描范围与判定（冻结版定案：TS AST 节点定位，不硬编码行号——新增 import 必致行号漂移）：
 *   1. useWastedAssets.ts / useScrapableAssets.ts / dashboardStatusGroups.ts：全文件 StringLiteral
 *      与 NoSubstitutionTemplateLiteral 不得含 8 态键名（注释与 docstring 不在 AST 字面量节点内，天然豁免）。
 *   2. statusMapping.ts：仅检查 ASSET_STATUS_MAP 与 ASSET_STATUS_CHART_COLORS 两个对象声明的键节点
 *      ——文件内另两处合法同名字面量必须排除（已实证误红区）：
 *      STORAGE_NAME_TO_CODE_MAP / normalizeStorageTypeCode 的 'damaged'（仓库类型，:126-144 区）、
 *      HARD_DISK_STATUS_MAP 的 lost/damaged（硬盘状态，:179-180 区）。
 *
 * 落地层：vitest（拍板默认，沿 A-80 G-10 未接入 CI 护栏先例）。
 */
import { dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { readFileSync } from 'node:fs'
import ts from 'typescript'
import { describe, it, expect } from 'vitest'

const STATUS_KEYS = new Set([
  'in_store',
  'in_use',
  'recycled_pending',
  'broken',
  'repairing',
  'lost',
  'damaged',
  'scrapped',
])

// vitest ESM 下 __dirname 不可用，经 import.meta.url 解析（node:path fileURLToPath）
const HERE = dirname(fileURLToPath(import.meta.url))
const SRC_ROOT = resolve(HERE, '../..')

const FULL_SCAN_FILES = [
  'composables/useWastedAssets.ts',
  'composables/useScrapableAssets.ts',
  'stores/dashboardStatusGroups.ts',
]

const STATUS_MAPPING_FILE = 'utils/statusMapping.ts'
const GUARDED_DECLARATIONS = new Set(['ASSET_STATUS_MAP', 'ASSET_STATUS_CHART_COLORS'])

function parseSource(relPath: string): ts.SourceFile {
  const text = readFileSync(resolve(SRC_ROOT, relPath), 'utf-8')
  return ts.createSourceFile(relPath, text, ts.ScriptTarget.Latest, true)
}

function collectStatusStringLiterals(source: ts.SourceFile): string[] {
  const hits: string[] = []
  const visit = (node: ts.Node) => {
    if (
      (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) &&
      STATUS_KEYS.has(node.text)
    ) {
      hits.push(node.text)
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return hits
}

/** 仅取 statusMapping.ts 中两个受守卫对象声明的键节点字面量 */
function collectGuardedDeclarationKeyLiterals(source: ts.SourceFile): string[] {
  const hits: string[] = []
  const visit = (node: ts.Node) => {
    if (
      ts.isVariableDeclaration(node) &&
      ts.isIdentifier(node.name) &&
      GUARDED_DECLARATIONS.has(node.name.text)
    ) {
      const initializer = node.initializer
      if (initializer && ts.isObjectLiteralExpression(initializer)) {
        for (const prop of initializer.properties) {
          const keyText = ts.isPropertyAssignment(prop)
            ? prop.name && ts.isStringLiteral(prop.name)
              ? prop.name.text
              : undefined
            : undefined
          if (keyText !== undefined && STATUS_KEYS.has(keyText)) {
            hits.push(keyText)
          }
        }
      }
    }
    ts.forEachChild(node, visit)
  }
  visit(source)
  return hits
}

describe('资产状态键字面量单源守卫（BF-252/2.4）', () => {
  it.each(FULL_SCAN_FILES)('%s 全文件不得含 8 态键名字面量（枚举单源）', (relPath) => {
    const source = parseSource(relPath)
    const hits = collectStatusStringLiterals(source)
    expect(
      hits,
      `${relPath} 出现 8 态键名字面量: ${hits.join(', ')}——须改用 AssetCurrentStatus 成员`,
    ).toEqual([])
  })

  it('statusMapping.ts 仅 ASSET_STATUS_MAP / ASSET_STATUS_CHART_COLORS 键节点受守卫', () => {
    const source = parseSource(STATUS_MAPPING_FILE)
    const guardedHits = collectGuardedDeclarationKeyLiterals(source)
    expect(
      guardedHits,
      `受守卫声明出现 8 态键名字面量: ${guardedHits.join(', ')}——须改用 [AssetCurrentStatus.*] 计算键`,
    ).toEqual([])
  })

  it('守卫不误红：statusMapping.ts 文件内合法同名字面量仍在（防扫描器空转假绿）', () => {
    const source = parseSource(STATUS_MAPPING_FILE)
    // 全文件字面量必然命中（STORAGE_NAME_TO_CODE_MAP 'damaged' / HARD_DISK_STATUS_MAP lost+damaged 等），
    // 若全文件命中数为 0 说明 AST 遍历失效（假绿），此处反向锚定遍历有效性。
    const allHits = collectStatusStringLiterals(source)
    expect(allHits.length).toBeGreaterThan(0)
  })
})
