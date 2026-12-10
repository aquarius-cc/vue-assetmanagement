/**
 * [FR-9-EDIT-CASE] 编辑定位键契约测试
 * 用 fs 枚举 detils/*Form.vue，与 Rules_Fiels/edit_form_contract.json 比对；
 * 未登记且未列入 excluded 即失败。5 个非缺陷表单在此做轻量静态契约回归锁。
 */
import { describe, it, expect } from 'vitest'
import { readFileSync, readdirSync, existsSync } from 'node:fs'
import { resolve } from 'node:path'

const CANDIDATE_ROOTS = [
  resolve(__dirname, '../../..'),
  resolve(process.cwd(), '..'),
  process.cwd(),
]
const REPO_ROOT =
  CANDIDATE_ROOTS.find((candidate) =>
    existsSync(resolve(candidate, 'Rules_Fiels/edit_form_contract.json')),
  ) ?? CANDIDATE_ROOTS[0]
const CONTRACT_PATH = resolve(REPO_ROOT, 'Rules_Fiels/edit_form_contract.json')
const FORMS_DIR = resolve(REPO_ROOT, 'vue-assetmanagement/src/components/componentsdetails/detils')
// Stryker 沙箱不含仓库根契约表；此时跳过本层，静态契约仍由 Python 护栏在 CI 守护
const describeContract = existsSync(CONTRACT_PATH) ? describe : describe.skip

interface ContractEntry {
  formFile: string
  routeName: string
  entryFiles: string[]
  allowedQueryKeys: string[]
  modeKey: string
  storeFile: string
  storeIdKey: string
  submitMode: 'store-update' | 'batch'
  submitIdKey: string
  specFile: string
  behaviorAsserted: boolean
}

interface Contract {
  forms: ContractEntry[]
  excluded: Array<{ formFile: string; reason: string }>
}

const contract = existsSync(CONTRACT_PATH)
  ? (JSON.parse(readFileSync(CONTRACT_PATH, 'utf-8')) as Contract)
  : ({ forms: [], excluded: [] } as Contract)
const readRepo = (rel: string) => readFileSync(resolve(REPO_ROOT, rel), 'utf-8')

describeContract('FR-9 编辑定位键契约', () => {
  it('契约表自身结构有效', () => {
    expect(contract.forms.length).toBeGreaterThan(0)
    for (const entry of contract.forms) {
      expect(entry.formFile).toBeTruthy()
      expect(entry.modeKey).toBeTruthy()
      expect(entry.storeIdKey).toBeTruthy()
      expect(['store-update', 'batch']).toContain(entry.submitMode)
      expect(typeof entry.behaviorAsserted).toBe('boolean')
    }
  })

  it('动态发现：detils/*Form.vue 全部已登记或已 excluded', () => {
    const allFormFiles = readdirSync(FORMS_DIR)
      .filter((f) => f.endsWith('Form.vue'))
      .map((f) => `vue-assetmanagement/src/components/componentsdetails/detils/${f}`)

    const registered = new Set([
      ...contract.forms.map((e) => e.formFile),
      ...contract.excluded.map((e) => e.formFile),
    ])

    const unregistered = allFormFiles.filter((f) => !registered.has(f))
    expect(unregistered).toEqual([])

    // 契约表登记的文件必须真实存在（防台账腐烂）
    for (const entry of contract.forms) {
      expect(existsSync(resolve(REPO_ROOT, entry.formFile))).toBe(true)
    }
  })

  for (const entry of contract.forms) {
    it(`[FR-9-EDIT-CASE] ${entry.routeName}：模式键 / store idKey / spec 标记静态契约`, () => {
      const formSrc = readRepo(entry.formFile)
      // 模式键必须在表单中被读取
      // AI_REVIEW_NEEDED: regex validation required
      expect(formSrc).toMatch(new RegExp(`route\\.query\\.${entry.modeKey}\\b`))
      // 表单读取的 query 键不得超出登记范围
      const readKeys = new Set<string>()
      // AI_REVIEW_NEEDED: regex validation required
      for (const m of formSrc.matchAll(/route\.query\.([A-Za-z_][A-Za-z0-9_]*)/g)) {
        readKeys.add(m[1])
      }
      for (const key of readKeys) {
        expect(entry.allowedQueryKeys).toContain(key)
      }

      // store 主键字面量与契约一致
      const storeSrc = readRepo(entry.storeFile)
      // AI_REVIEW_NEEDED: regex validation required
      expect(storeSrc).toMatch(new RegExp(`idKey:\\s*'${entry.storeIdKey}'`))

      // spec 存在且带 FR-9 标记
      expect(existsSync(resolve(REPO_ROOT, entry.specFile))).toBe(true)
      const specSrc = readRepo(entry.specFile)
      expect(specSrc).toContain('[FR-9-EDIT-CASE]')

      // 提交定位键只在 5 个缺陷表单做行为/payload 断言；其余由 E-1/E-2 静态守护
      if (entry.behaviorAsserted) {
        if (entry.submitMode === 'store-update') {
          expect(specSrc).toContain(entry.submitIdKey)
        } else {
          // AI_REVIEW_NEEDED: regex validation required
          expect(formSrc).toMatch(/recordcode\s*:\s*[^,}\s]/)
        }
      }
    })
  }

  it('入口文件跳转键登记：所有 push 的 query 键在 allowedQueryKeys 内', () => {
    for (const entry of contract.forms) {
      for (const entryFile of entry.entryFiles) {
        const src = readRepo(entryFile)
        // AI_REVIEW_NEEDED: regex validation required
        const pushBlocks = src.matchAll(
          new RegExp(`name:\\s*'${entry.routeName}'[\\s\\S]{0,300}?query:\\s*\\{([^}]*)\\}`, 'g'),
        )
        for (const block of pushBlocks) {
          // AI_REVIEW_NEEDED: regex validation required
          const keys = Array.from(block[1].matchAll(/([A-Za-z_][A-Za-z0-9_]*)\s*:/g)).map(
            (m) => m[1],
          )
          for (const key of keys) {
            expect(entry.allowedQueryKeys).toContain(key)
          }
        }
      }
    }
  })
})
