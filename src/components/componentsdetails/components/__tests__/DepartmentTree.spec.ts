/**
 * DepartmentTree 组件补测（MA-23 包 2 · `.vue` 覆盖率棘轮重基前的组件补测）
 *
 * 本文件覆盖 `components/componentsdetails/components/DepartmentTree.vue` 此前
 * 近零覆盖的面（补测前 2.4% 语句覆盖）：
 *   - 模板：树节点渲染、递归人数标签（`calculateTotalEmployeeCount`）、
 *     有/无子节点两支图标分支（`FolderOpened` / `Folder` / `Document`）
 *   - 交互：展开 / 折叠（走 `treeRef.store.nodesMap`）、节点点击 emit `select`
 *   - 拖拽：`allowDrop` 的环判定（落点后的新父节点 ∈ 被拖子树 → 拒绝并告警，含 self-drop）、
 *     层级判定（新层级 + 被拖子树高度 > 5 → 拒绝并告警）、告警去重（同一落点只提示一次）；
 *     `handleNodeDrop` 的 inner / before-outer 两种父节点取值
 *   - 监听：`watch(immediate)` 在有数据且无展开记录时写入 `default-expanded-keys`
 *   - `refresh()` 暴露方法 emit `refresh`
 *
 * 设计取舍：`el-tree` 用自定义桩（真实 EP 树在 jsdom 下无 store 可控性），
 * 桩按 `store.nodesMap` 逐行转发 default slot，使被测组件的 slot 模板真实求值；
 * `element-plus` 仅 mock `ElMessage`（断言层级告警），不桩掉其余导出面。
 */
import { mount } from '@vue/test-utils'
import { computed, nextTick } from 'vue'
import { describe, expect, it, vi, beforeEach } from 'vitest'

const { mockWarning } = vi.hoisted(() => ({ mockWarning: vi.fn() }))

vi.mock('element-plus', () => ({
  ElMessage: { warning: mockWarning, success: vi.fn(), error: vi.fn() },
}))

import DepartmentTree from '../DepartmentTree.vue'
import type { DepartmentTreeNode } from '@/types/department'

/** 4 节点 / 3 层：D1(0) → D11(1) → D111(2)，D2(0) 为叶子 */
const TREE = [
  {
    recordcode: 'R1',
    department_code: 'D1',
    department_name: '总公司',
    level: 0,
    parent_department_code: null,
    employee_count: 5,
    children: [
      {
        recordcode: 'R11',
        department_code: 'D11',
        department_name: '研发部',
        level: 1,
        parent_department_code: 'D1',
        employee_count: 2,
        children: [
          {
            recordcode: 'R111',
            department_code: 'D111',
            department_name: '后端组',
            level: 2,
            parent_department_code: 'D11',
            employee_count: 1,
          },
        ],
      },
    ],
  },
  {
    recordcode: 'R2',
    department_code: 'D2',
    department_name: '市场部',
    level: 0,
    parent_department_code: null,
    employee_count: 3,
  },
] as unknown as DepartmentTreeNode[]

/** 与 `store.nodesMap` 键一一对应，供桩按行下发 `node.expanded` */
const NODE_CODES = ['D1', 'D11', 'D111', 'D2']

type TreeRow = {
  department_code: string
  department_name: string
  employee_count?: number
  children?: TreeRow[]
}

const ElTreeStub = {
  name: 'ElTree',
  props: {
    data: { type: Array, default: () => [] },
    props: { type: Object, default: () => ({}) },
    draggable: { type: Boolean, default: false },
    allowDrop: { type: Function, default: null },
    nodeKey: { type: String, default: '' },
    highlightCurrent: { type: Boolean, default: false },
    currentNodeKey: { type: [String, null], default: null },
    defaultExpandedKeys: { type: Array, default: () => [] },
  },
  emits: ['node-click', 'node-drop', 'node-expand', 'node-collapse'],
  setup(props: { data?: unknown[] }) {
    const store: { nodesMap: Record<string, { expanded: boolean }> } = {
      nodesMap: Object.fromEntries(NODE_CODES.map((code) => [code, { expanded: false }])),
    }
    const flat = computed<TreeRow[]>(() => {
      const out: TreeRow[] = []
      const walk = (nodes: TreeRow[]) => {
        for (const n of nodes) {
          out.push(n)
          if (n.children?.length) walk(n.children)
        }
      }
      walk((props.data ?? []) as TreeRow[])
      return out
    })
    return { store, flat }
  },
  template: `
    <div class="tree-stub">
      <div
        v-for="row in flat"
        :key="row.department_code"
        class="tree-node-row"
        @click="$emit('node-click', row)"
      >
        <span
          class="expand-toggle"
          @click.stop="$emit('node-expand', row); store.nodesMap[row.department_code].expanded = true"
        >e</span>
        <span
          class="collapse-toggle"
          @click.stop="$emit('node-collapse', row); store.nodesMap[row.department_code].expanded = false"
        >c</span>
        <slot
          :node="{ expanded: !!store.nodesMap[row.department_code]?.expanded }"
          :data="row"
        />
      </div>
    </div>
  `,
}

const globalMount = {
  stubs: {
    'el-tree': ElTreeStub,
    'el-button': { template: '<button class="el-btn"><slot /></button>' },
    'el-icon': { template: '<i class="el-icon"><slot /></i>' },
    'el-tag': { template: '<span class="el-tag"><slot /></span>' },
  },
}

const mountTree = (props: Record<string, unknown> = {}) =>
  mount(DepartmentTree, { props: { data: TREE, ...props }, global: globalMount })

const treeStub = (wrapper: ReturnType<typeof mountTree>) =>
  wrapper.findComponent({ name: 'ElTree' })

const allowDropOf = (wrapper: ReturnType<typeof mountTree>) =>
  treeStub(wrapper).props('allowDrop') as (
    dragging: { data: TreeRow },
    drop: { data: TreeRow },
    type: 'inner' | 'before' | 'after',
  ) => boolean

beforeEach(() => {
  mockWarning.mockClear()
})

describe('DepartmentTree · 渲染与人数递归', () => {
  it('4 个节点全部渲染，部门名称可见', () => {
    const wrapper = mountTree()
    const labels = wrapper.findAll('.tree-node').map((n) => n.find('.node-label').text())
    expect(labels).toEqual(['总公司', '研发部', '后端组', '市场部'])
  })

  it('人数标签按子树递归求和（D1 = 5+2+1 = 8），叶子取自身值', () => {
    const wrapper = mountTree()
    const tags = wrapper.findAll('.el-tag').map((t) => t.text())
    expect(tags).toEqual(['8人', '3人', '1人', '3人'])
  })

  it('有子节点的行渲染 Folder 图标（node.expanded=false 走 v-else 分支）', () => {
    const wrapper = mountTree()
    const firstRow = wrapper.findAll('.tree-node')[0]
    expect(firstRow.find('.node-icon').exists()).toBe(true)
    expect(firstRow.classes()).not.toContain('is-leaf')
  })

  it('叶子行渲染 Document 图标并带 is-leaf 类', () => {
    const wrapper = mountTree()
    const leafRow = wrapper.findAll('.tree-node')[3]
    expect(leafRow.classes()).toContain('is-leaf')
    expect(leafRow.find('.node-icon').exists()).toBe(true)
  })

  it('immediate watch 在有数据时写入 default-expanded-keys（顶层节点码）', () => {
    const wrapper = mountTree()
    expect(treeStub(wrapper).props('defaultExpandedKeys')).toEqual(['D1', 'D2'])
  })
})

describe('DepartmentTree · 交互', () => {
  it('节点点击 emit select 并携带该节点数据', () => {
    const wrapper = mountTree()
    wrapper.findAll('.tree-node-row')[1].trigger('click')
    expect(wrapper.emitted('select')).toHaveLength(1)
    expect((wrapper.emitted('select')![0] as unknown[])[0]).toMatchObject({
      department_code: 'D11',
    })
  })

  it('展开按钮把 store.nodesMap 全部置 expanded=true（含重渲染走 FolderOpened 分支）', async () => {
    const wrapper = mountTree()
    const nodesMap = treeStub(wrapper).vm.store.nodesMap
    expect(Object.values(nodesMap).every((n) => !n.expanded)).toBe(true)

    await wrapper.findAll('.el-btn')[0].trigger('click')

    expect(Object.values(treeStub(wrapper).vm.store.nodesMap).every((n) => n.expanded)).toBe(true)
    expect(wrapper.findAll('.tree-node')[0].find('.node-icon').exists()).toBe(true)
  })

  it('折叠按钮把 store.nodesMap 全部置 expanded=false', async () => {
    const wrapper = mountTree()
    await wrapper.findAll('.el-btn')[1].trigger('click')
    const nodesMap = treeStub(wrapper).vm.store.nodesMap
    expect(Object.values(nodesMap).every((n) => !n.expanded)).toBe(true)
  })

  it('refresh() 暴露方法 emit refresh', () => {
    const wrapper = mountTree()
    ;(wrapper.vm as unknown as { refresh: () => void }).refresh()
    expect(wrapper.emitted('refresh')).toHaveLength(1)
  })
})

describe('DepartmentTree · 拖拽防环与层级校验（allowDrop）', () => {
  it('拖入第 6 层（newLevel > 5）拒绝并弹层级告警', () => {
    const wrapper = mountTree()
    const drop = { data: { ...TREE[0].children![0].children![0], level: 5 } } as { data: TreeRow }
    const dragging = { data: { ...TREE[1], department_code: 'D2' } } as { data: TreeRow }

    expect(allowDropOf(wrapper)(dragging, drop, 'inner')).toBe(false)
    expect(mockWarning).toHaveBeenCalledWith(expect.stringContaining('最多'))
  })

  it('层级判定计入被拖子树高度：高度 2 的子树拖入 level=4 拒绝', () => {
    const wrapper = mountTree()
    // D1 → D11 → D111 高度为 2，落入 level 4 后最深节点将达第 8 层
    const dragging = { data: { ...TREE[0] } } as { data: TreeRow }
    const drop = { data: { ...TREE[1], level: 4 } } as { data: TreeRow }

    expect(allowDropOf(wrapper)(dragging, drop, 'inner')).toBe(false)
    expect(mockWarning).toHaveBeenCalledWith(expect.stringContaining('最多'))
  })

  it('拖到自身节点上拒绝并弹环告警（before / inner 一致）', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[0] } } as { data: TreeRow }
    const same = { data: { ...TREE[0] } } as { data: TreeRow }

    expect(allowDropOf(wrapper)(dragging, same, 'before')).toBe(false)
    expect(allowDropOf(wrapper)(dragging, same, 'inner')).toBe(false)
    expect(mockWarning).toHaveBeenCalledWith(expect.stringContaining('子部门'))
  })

  it('拖父节点到其子节点 inner 拒绝（新父节点落在被拖子树内）', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[0] } } as { data: TreeRow }
    const child = { data: { ...TREE[0].children![0] } } as { data: TreeRow }

    expect(allowDropOf(wrapper)(dragging, child, 'inner')).toBe(false)
    expect(mockWarning).toHaveBeenCalledWith(expect.stringContaining('子部门'))
  })

  it('拖父节点到其子节点 before 拒绝（新父节点仍是自身）', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[0] } } as { data: TreeRow }
    const child = { data: { ...TREE[0].children![0] } } as { data: TreeRow }

    expect(allowDropOf(wrapper)(dragging, child, 'before')).toBe(false)
    expect(mockWarning).toHaveBeenCalledWith(expect.stringContaining('子部门'))
  })

  it('拖子节点到祖先 before 允许（提级，不再误拒）', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[0].children![0].children![0] } } as { data: TreeRow }
    const ancestor = { data: { ...TREE[0] } } as { data: TreeRow }

    expect(allowDropOf(wrapper)(dragging, ancestor, 'before')).toBe(true)
    expect(mockWarning).not.toHaveBeenCalled()
  })

  it('同一落点重复校验只提示一次（dragover 高频调用去重）', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[0] } } as { data: TreeRow }
    const drop = { data: { ...TREE[1], level: 4 } } as { data: TreeRow }
    const allow = allowDropOf(wrapper)

    allow(dragging, drop, 'inner')
    allow(dragging, drop, 'inner')
    allow(dragging, drop, 'inner')

    expect(mockWarning).toHaveBeenCalledTimes(1)
  })

  it('同层 before 放置在层级 0 的节点上允许', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[1] } } as { data: TreeRow }
    const drop = { data: { ...TREE[0] } } as { data: TreeRow }

    expect(allowDropOf(wrapper)(dragging, drop, 'before')).toBe(true)
    expect(mockWarning).not.toHaveBeenCalled()
  })
})

describe('DepartmentTree · 拖拽落点（handleNodeDrop）', () => {
  it('inner：新父节点 = 目标节点自身，排序项追加到新父末尾', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[1] } } as { data: TreeRow }
    const drop = { data: { ...TREE[0] } } as { data: TreeRow }

    treeStub(wrapper).vm.$emit('node-drop', dragging, drop, 'inner')

    expect(wrapper.emitted('move')).toHaveLength(1)
    expect(wrapper.emitted('move')![0]).toEqual([
      {
        department_code: 'D2',
        parent_department_code: 'D1',
        parent_changed: true,
        sort_items: [
          { department_code: 'D11', sort_order: 0 },
          { department_code: 'D2', sort_order: 1 },
        ],
      },
    ])
  })

  it('before：新父节点 = 目标节点的父节点，插入到目标之前', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[1] } } as { data: TreeRow }
    const drop = { data: { ...TREE[0].children![0] } } as { data: TreeRow }

    treeStub(wrapper).vm.$emit('node-drop', dragging, drop, 'before')

    expect(wrapper.emitted('move')![0]).toEqual([
      {
        department_code: 'D2',
        parent_department_code: 'D1',
        parent_changed: true,
        sort_items: [
          { department_code: 'D2', sort_order: 0 },
          { department_code: 'D11', sort_order: 1 },
        ],
      },
    ])
  })

  it('after：拖到根层目标之后，插入到目标之后并重排整组根节点', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[0].children![0] } } as { data: TreeRow }
    const drop = { data: { ...TREE[1] } } as { data: TreeRow }

    treeStub(wrapper).vm.$emit('node-drop', dragging, drop, 'after')

    expect(wrapper.emitted('move')![0]).toEqual([
      {
        department_code: 'D11',
        parent_department_code: null,
        parent_changed: true,
        sort_items: [
          { department_code: 'D1', sort_order: 0 },
          { department_code: 'D2', sort_order: 1 },
          { department_code: 'D11', sort_order: 2 },
        ],
      },
    ])
  })

  it('同一父级内前后调整：parent_changed=false 且只重排该父下兄弟', () => {
    const wrapper = mountTree()
    const dragging = { data: { ...TREE[1] } } as { data: TreeRow }
    const drop = { data: { ...TREE[0] } } as { data: TreeRow }

    treeStub(wrapper).vm.$emit('node-drop', dragging, drop, 'before')

    expect(wrapper.emitted('move')![0]).toEqual([
      {
        department_code: 'D2',
        parent_department_code: null,
        parent_changed: false,
        sort_items: [
          { department_code: 'D2', sort_order: 0 },
          { department_code: 'D1', sort_order: 1 },
        ],
      },
    ])
  })
})

// ==================== 第6批 性能②：结构共享 + 展开态保持 ====================

/** 深拷贝 TREE（结构相同但引用全新——模拟 departmentStore 整体替换） */
const cloneTree = (): DepartmentTreeNode[] =>
  JSON.parse(JSON.stringify(TREE)) as DepartmentTreeNode[]

/** 取 el-tree 桩收到的 :data（处理后的树数据） */
const treeDataProp = (wrapper: ReturnType<typeof mountTree>): DepartmentTreeNode[] =>
  treeStub(wrapper).props('data') as DepartmentTreeNode[]

/** 数据刷新后等待 watch（flush:'post' + 内部 nextTick）完成重放 */
const settle = async () => {
  await nextTick()
  await nextTick()
  await nextTick()
}

describe('DepartmentTree · 结构共享（identity 复用与根引用稳定）', () => {
  it('① identity 复用：同值整体替换 → 根引用不变（el-tree 不触发 setData）', async () => {
    const wrapper = mountTree()
    const before = treeDataProp(wrapper)

    // 同值新引用整体替换（store 每次返回新对象，已核实）
    await wrapper.setProps({ data: cloneTree() })
    await settle()

    expect(treeDataProp(wrapper)).toBe(before) // 根引用稳定
  })

  it('③ 非签名字段生效：parent_department_code 变化 → 该子树重建，无关根节点复用', async () => {
    const wrapper = mountTree()
    const before = treeDataProp(wrapper)

    // D11 的 parent_department_code 变化（除 children 外透传字段 → 签名不等）
    const changed = cloneTree()
    ;(changed[0].children![0] as Record<string, unknown>).parent_department_code = 'D-NEW'
    await wrapper.setProps({ data: changed })
    await settle()

    const after = treeDataProp(wrapper)
    expect(after).not.toBe(before) // 值变 → 新根
    expect(after[0]).not.toBe(before[0]) // D1 子级变化 → D1 重建
    expect(after[0].children![0]).not.toBe(before[0].children![0]) // D11 重建
    expect(after[1]).toBe(before[1]) // D2 无变化 → 引用复用
  })

  it('④ 根引用仅值变才换：同值替换返回旧根，变化替换仅换受影响子树', async () => {
    const wrapper = mountTree()
    const first = treeDataProp(wrapper)

    // 同值替换 → 旧根
    await wrapper.setProps({ data: cloneTree() })
    await settle()
    expect(treeDataProp(wrapper)).toBe(first)

    // 值变替换（D2 改名）→ 新根，未变化子树仍复用
    const changed = cloneTree()
    changed[1].department_name = '市场部-改名'
    await wrapper.setProps({ data: changed })
    await settle()
    const second = treeDataProp(wrapper)
    expect(second).not.toBe(first)
    expect(second[1].department_name).toBe('市场部-改名')
    expect(second[0]).toBe(first[0])
  })

  it('人数标签仍按子树递归求和（sumSubtreeEmployees 单源后语义不变）', async () => {
    const wrapper = mountTree()
    await wrapper.setProps({ data: cloneTree() })
    await settle()
    const tags = wrapper.findAll('.el-tag').map((t) => t.text())
    expect(tags).toEqual(['8人', '3人', '1人', '3人'])
  })
})

describe('DepartmentTree · 展开态保持（initialized 哨兵 + nodesMap 重放）', () => {
  it('② 展开保持：手动展开节点后数据刷新 → 信念集重放恢复展开态', async () => {
    const wrapper = mountTree()
    const stub = treeStub(wrapper)

    // 手动展开 D11（node-expand 登记信念集 + 桩置位）
    await wrapper.findAll('.expand-toggle')[1].trigger('click')
    expect(stub.vm.store.nodesMap['D11'].expanded).toBe(true)

    // 数据刷新（值变）后重放
    const changed = cloneTree()
    changed[1].department_name = '市场部-改名'
    await wrapper.setProps({ data: changed })
    await settle()

    expect(stub.vm.store.nodesMap['D11'].expanded).toBe(true) // 信念集重放恢复
    expect(stub.vm.store.nodesMap['D1'].expanded).toBe(true) // 顶层初始化仍展开
  })

  it('⑤ 判别用例：全折叠 → 数据刷新仍折叠（initialized 哨兵防再初始化）', async () => {
    const wrapper = mountTree()
    const stub = treeStub(wrapper)

    // 全折叠（collapseAll 清空信念集 + 桩置位）
    await wrapper.findAll('.el-btn')[1].trigger('click')
    expect(Object.values(stub.vm.store.nodesMap).every((n) => !n.expanded)).toBe(true)

    // 数据刷新：误用 expandedKeys.size===0 判空会再初始化顶层展开 → 必红
    await wrapper.setProps({ data: cloneTree() })
    await settle()

    expect(Object.values(stub.vm.store.nodesMap).every((n) => !n.expanded)).toBe(true)
  })

  it('⑥ 初始化锚：首屏空 → 非空后顶层展开且冻结快照写入', async () => {
    const wrapper = mount(DepartmentTree, {
      props: { data: [] as DepartmentTreeNode[] },
      global: globalMount,
    })
    const stub = treeStub(wrapper)
    expect(stub.props('defaultExpandedKeys')).toEqual([]) // 空数据不初始化

    await wrapper.setProps({ data: cloneTree() })
    await settle()

    expect(stub.props('defaultExpandedKeys')).toEqual(['D1', 'D2']) // 冻结快照
    expect(stub.vm.store.nodesMap['D1'].expanded).toBe(true) // 顶层展开
    expect(stub.vm.store.nodesMap['D2'].expanded).toBe(true)
  })

  it('node-collapse 注销信念集：折叠单节点后刷新不再重放该节点', async () => {
    const wrapper = mountTree()
    const stub = treeStub(wrapper)

    // 折叠 D1（顶层初始化展开中）
    await wrapper.findAll('.collapse-toggle')[0].trigger('click')
    expect(stub.vm.store.nodesMap['D1'].expanded).toBe(false)

    // 刷新：D1 不在信念集 → 重放后仍折叠；D2 仍展开
    await wrapper.setProps({ data: cloneTree() })
    await settle()

    expect(stub.vm.store.nodesMap['D1'].expanded).toBe(false)
    expect(stub.vm.store.nodesMap['D2'].expanded).toBe(true)
  })

  // [BF-225/Step 2] 补例 5：结构变化面（P4-7/P5-2 收口锚）——
  // 新增/删除中间层节点后：受影响子树重建（新根引用）、无关子树复用（旧根引用）、
  // 展开态经信念集重放不丢失（setData 重建 nodesMap 的修复点）。
  it('结构变化：删除中间层节点 D11 → D1 子树重建、D2 复用、顶层展开态保持', async () => {
    const wrapper = mountTree()
    const before = treeDataProp(wrapper)

    // 删除 D1 的唯一子节点 D11（结构变化 → D1 子数组引用变 → D1 重建）
    const shrunk = cloneTree()
    shrunk[0].children = []
    await wrapper.setProps({ data: shrunk })
    await settle()

    const after = treeDataProp(wrapper)
    expect(after).not.toBe(before) // 结构变化 → 新根
    expect(after[0]).not.toBe(before[0]) // D1 子级变化 → D1 重建
    expect(after[1]).toBe(before[1]) // D2 无变化 → 引用复用（根引用稳定面）
    // 展开态保持：顶层 D1/D2 初始化信念集重放后仍展开
    const stub = treeStub(wrapper)
    expect(stub.vm.store.nodesMap['D1'].expanded).toBe(true)
    expect(stub.vm.store.nodesMap['D2'].expanded).toBe(true)
  })

  it('结构变化：新增中间层节点 → 受影响子树重建、手动展开态经重放保持', async () => {
    const wrapper = mountTree()
    const before = treeDataProp(wrapper)

    // 手动展开 D11（登记信念集）
    await wrapper.findAll('.expand-toggle')[1].trigger('click')
    const stub = treeStub(wrapper)
    expect(stub.vm.store.nodesMap['D11'].expanded).toBe(true)

    // D1 下新增中间层节点 D12（结构变化 → D1 子数组引用变 → D1 重建）
    const grown = cloneTree()
    grown[0].children = [
      ...(grown[0].children ?? []),
      {
        recordcode: 'R12',
        department_code: 'D12',
        department_name: '测试部',
        level: 1,
        parent_department_code: 'D1',
        employee_count: 0,
      },
    ] as unknown as DepartmentTreeNode[]['children']
    await wrapper.setProps({ data: grown })
    await settle()

    const after = treeDataProp(wrapper)
    expect(after).not.toBe(before) // 结构变化 → 新根
    expect(after[0]).not.toBe(before[0]) // D1 重建
    expect(after[1]).toBe(before[1]) // D2 无变化 → 引用复用
    // 展开态保持：D11 在信念集中 → nodesMap 重建后重放恢复
    expect(stub.vm.store.nodesMap['D11'].expanded).toBe(true)
    expect(stub.vm.store.nodesMap['D1'].expanded).toBe(true)
  })
})
