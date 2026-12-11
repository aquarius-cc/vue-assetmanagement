import { describe, it, expect } from 'vitest'
import type { DepartmentTreeNode } from '@/types/department'
import {
  collectSubtreeCodes,
  findDepartmentNode,
  getSubtreeHeight,
  isDepartmentInSubtree,
  sumSubtreeEmployees,
} from '../departmentTree'

function node(
  code: string,
  parent: string | null,
  children: DepartmentTreeNode[] = [],
): DepartmentTreeNode {
  return {
    recordcode: `rc-${code}`,
    department_code: code,
    department_name: code,
    department_information: '',
    parent: parent,
    parent_department_code: parent,
    path: code,
    level: 0,
    sort_order: 0,
    children,
  }
}

const d1_1 = node('D1-1', 'D1', [node('D1-1-1', 'D1-1')])
const d1_2 = node('D1-2', 'D1')
const rootNode = node('ROOT', null, [d1_1, d1_2])
const tree = [rootNode, node('D2', 'ROOT')]

describe('findDepartmentNode', () => {
  it('根节点直接命中', () => {
    const found = findDepartmentNode(tree, 'ROOT')
    expect(found?.department_code).toBe('ROOT')
  })

  it('深层子节点命中', () => {
    const found = findDepartmentNode(tree, 'D1-1-1')
    expect(found?.department_code).toBe('D1-1-1')
  })

  it('兄弟节点在后半段命中', () => {
    const found = findDepartmentNode(tree, 'D2')
    expect(found?.department_code).toBe('D2')
  })

  it('子节点搜索未命中后继续遍历', () => {
    const fallthrough = [node('A', null, [node('B', 'A')]), node('C', 'ROOT')]
    const found = findDepartmentNode(fallthrough, 'C')
    expect(found?.department_code).toBe('C')
  })

  it('目标不存在时返回 null', () => {
    expect(findDepartmentNode(tree, 'NOPE')).toBeNull()
  })

  it('空 children 数组不进入递归', () => {
    const singled = [node('X', null, [])]
    expect(findDepartmentNode(singled, 'Y')).toBeNull()
  })

  it('无 children 属性的节点不进入递归', () => {
    const withoutChildren = [
      {
        recordcode: 'rc-D2',
        department_code: 'D2',
        department_name: 'D2',
        department_information: '',
        parent: 'ROOT',
        parent_department_code: 'ROOT',
        path: 'D2',
        level: 0,
        sort_order: 0,
      } as DepartmentTreeNode,
    ]
    expect(findDepartmentNode(withoutChildren, 'D2')?.department_code).toBe('D2')
    expect(findDepartmentNode(withoutChildren, 'NOPE')).toBeNull()
  })
})

/** 四层链：L0 → L1 → L2 → L3 */
const deep = node('L0', null, [node('L1', 'L0', [node('L2', 'L1', [node('L3', 'L2')])])])

describe('collectSubtreeCodes', () => {
  it('返回自身 + 全部后代编码（前序深度优先）', () => {
    expect(collectSubtreeCodes(rootNode)).toEqual(['ROOT', 'D1-1', 'D1-1-1', 'D1-2'])
  })

  it('四层链全部收集', () => {
    expect(collectSubtreeCodes(deep)).toEqual(['L0', 'L1', 'L2', 'L3'])
  })

  it('叶子返回自身编码', () => {
    expect(collectSubtreeCodes(d1_2)).toEqual(['D1-2'])
  })
})

describe('isDepartmentInSubtree', () => {
  it('自身命中', () => {
    expect(isDepartmentInSubtree(rootNode, 'ROOT')).toBe(true)
  })

  it('三级后代命中', () => {
    expect(isDepartmentInSubtree(rootNode, 'D1-1-1')).toBe(true)
  })

  it('兄弟节点与无关编码不命中', () => {
    expect(isDepartmentInSubtree(d1_1, 'D1-2')).toBe(false)
    expect(isDepartmentInSubtree(rootNode, 'NOPE')).toBe(false)
  })
})

describe('sumSubtreeEmployees', () => {
  /** 带员工数的节点夹具（DepartmentTreeNode 继承 Department，employee_count 可选） */
  function countedNode(code: string, count: number, children: DepartmentTreeNode[] = []) {
    return { ...node(code, null, children), employee_count: count }
  }

  it('叶子节点返回自身员工数', () => {
    expect(sumSubtreeEmployees(countedNode('D1', 5))).toBe(5)
  })

  it('员工数缺省按 0 计', () => {
    // 既有 node() 夹具不带 employee_count
    expect(sumSubtreeEmployees(d1_2)).toBe(0)
  })

  it('子树求和 = 自身 + 全部后代（多层递归）', () => {
    // ROOT(1) → D1-1(2) → D1-1-1(3)；D1-2(4)
    const subtree = countedNode('ROOT', 1, [
      countedNode('D1-1', 2, [countedNode('D1-1-1', 3)]),
      countedNode('D1-2', 4),
    ])
    expect(sumSubtreeEmployees(subtree)).toBe(1 + 2 + 3 + 4)
  })

  it('employee_count 为 0 与缺省同语义（|| 0 归一）', () => {
    const zero = countedNode('Z', 0)
    const missing = node('M', null)
    expect(sumSubtreeEmployees(zero)).toBe(0)
    expect(sumSubtreeEmployees(zero)).toBe(sumSubtreeEmployees(missing))
  })

  it('空 children 数组不进入递归', () => {
    const subtree = countedNode('X', 7, [])
    expect(sumSubtreeEmployees(subtree)).toBe(7)
  })

  // ===== P5-2 memo 差分（摊还缓存正确性）=====

  it('memo 冷启动：首次求和写入缓存且与无 memo 结果相等', () => {
    const subtree = countedNode('ROOT', 1, [
      countedNode('D1-1', 2, [countedNode('D1-1-1', 3)]),
      countedNode('D1-2', 4),
    ])
    const memo = new WeakMap<DepartmentTreeNode, number>()
    // 冷：memo 未命中，走全量递归并写缓存
    expect(sumSubtreeEmployees(subtree, memo)).toBe(1 + 2 + 3 + 4)
    // 热：同节点再求和直接命中缓存，结果不变
    expect(sumSubtreeEmployees(subtree, memo)).toBe(1 + 2 + 3 + 4)
    // 无 memo 路径（A-66 单源）结果恒等
    expect(sumSubtreeEmployees(subtree)).toBe(1 + 2 + 3 + 4)
  })

  it('memo 热缓存：改节点自身员工数后热 memo 返回旧值、无 memo 返回新值（缓存语义锚点）', () => {
    // memo 为节点级缓存：首轮递归即对 root 及全部后代写入缓存（含 leaf），
    // 改任一已缓存节点的 employee_count 后，热 memo 仍命中旧值——摊还语义锚点。
    const root = countedNode('ROOT', 1, [countedNode('D1-1', 2, [countedNode('D1-1-1', 3)])])
    const memo = new WeakMap<DepartmentTreeNode, number>()
    expect(sumSubtreeEmployees(root, memo)).toBe(1 + 2 + 3)

    // 就地改根节点自身员工数（同一节点对象；leaf 亦已入缓存，改任一已缓存节点同效）
    root.employee_count = 10

    // 热 memo：root 缓存已含旧值 → 仍返回旧和（同轮内不重算）
    expect(sumSubtreeEmployees(root, memo)).toBe(1 + 2 + 3)
    // 无 memo：每次全量递归 → 返回新和（证明差异来自缓存而非求和逻辑）
    expect(sumSubtreeEmployees(root)).toBe(10 + 2 + 3)
    // 新键（未入缓存的节点）→ 正常求和写入
    const fresh = countedNode('FRESH', 5)
    expect(sumSubtreeEmployees(fresh, memo)).toBe(5)
  })

  it('memo 可选参数缺省：不传 memo 行为与旧签名逐字节等价', () => {
    const subtree = countedNode('ROOT', 1, [countedNode('D1-1', 2, [countedNode('D1-1-1', 3)])])
    expect(sumSubtreeEmployees(subtree)).toBe(6)
  })
})

describe('getSubtreeHeight', () => {
  it('叶子高度为 0', () => {
    expect(getSubtreeHeight(d1_2)).toBe(0)
  })

  it('两层子树高度为 1', () => {
    expect(getSubtreeHeight(d1_1)).toBe(1)
  })

  it('三层子树高度为 2', () => {
    expect(getSubtreeHeight(rootNode)).toBe(2)
  })

  it('四层链高度为 3', () => {
    expect(getSubtreeHeight(deep)).toBe(3)
  })
})
