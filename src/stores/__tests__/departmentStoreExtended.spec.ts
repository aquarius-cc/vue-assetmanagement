import { describe, it, expect, vi, beforeEach } from 'vitest'
import {
  getDepartmentTree,
  getDepartmentChildren,
  getDepartmentEmployees,
  moveDepartment,
  sortDepartments,
} from '../departmentStore'

vi.mock('@/api/department', () => ({
  departmentAPI: {
    getDepartmentList: vi.fn(),
    getDepartment: vi.fn(),
    createDepartment: vi.fn(),
    updateDepartment: vi.fn(),
    deleteDepartment: vi.fn(),
    batchDeleteDepartments: vi.fn(),
    getDepartmentTree: vi.fn(),
    getDepartmentChildren: vi.fn(),
    getDepartmentEmployeeList: vi.fn(),
    moveDepartment: vi.fn(),
    sortDepartments: vi.fn(),
    batchCreateDepartments: vi.fn(),
  },
}))

vi.mock('element-plus', () => ({
  ElMessage: {
    success: vi.fn(),
    error: vi.fn(),
    warning: vi.fn(),
  },
}))

describe('DepartmentStore 扩展方法', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  // 【BF-265 ①A】getDepartmentEmployees 改信封透传：返回完整 8 键 DepartmentEmployeeListResponse
  // （不再提取 employees 数组）；客户端二次 sort 已删除（排序单源归后端 selectors
  // order_by sort_order+employee_jobcode 确定性排序）——原「sort_order 升序/null 排尾」
  // 三用例随之改写为「响应序透传」断言（页内顺序即全局分页顺序）。
  describe('getDepartmentEmployees扩展', () => {
    it('employees为空数组时返回信封且employees为空数组', async () => {
      const mockResponse = {
        department: { department_code: 'DEP001' },
        employees_count: 0,
        employees: [],
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      }

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue(mockResponse as any)

      const result = await getDepartmentEmployees('DEP001')
      // 信封透传：返回完整响应对象（非数组）
      expect(result).toEqual(mockResponse)
      expect(result.employees).toEqual([])
      expect(result.employees_count).toBe(0)
    })

    it('【BF-265 删二次 sort】响应序透传：客户端不再重排（后端确定性排序单源）', async () => {
      const mockResponse = {
        department: { department_code: 'DEP001' },
        employees_count: 2,
        employees: [
          { employee_jobcode: 'EMP001', employee_name: '张三' },
          { employee_jobcode: 'EMP002', employee_name: '李四' },
        ],
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      }

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue(mockResponse as any)

      const result = await getDepartmentEmployees('DEP001')
      expect(result.employees).toHaveLength(2)
      // 响应序逐字保留（原客户端 sort 已删——sort_order 乱序输入也不重排）
      expect(result.employees[0].employee_jobcode).toBe('EMP001')
      expect(result.employees[1].employee_jobcode).toBe('EMP002')
    })
  })

  describe('树形结构扩展方法', () => {
    it('应该调用getDepartmentTree获取部门树', async () => {
      const mockTree = [{ department_code: 'DEP001', department_name: '技术部', children: [] }]

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentTree).mockResolvedValue(mockTree as any)

      const result = await getDepartmentTree()

      expect(departmentAPI.getDepartmentTree).toHaveBeenCalledWith({
        with_employee_count: true,
      })
      expect(result).toEqual(mockTree)
    })

    it('getDepartmentTree参数为false时应传递with_employee_count: false', async () => {
      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentTree).mockResolvedValue([] as any)

      await getDepartmentTree(false)

      expect(departmentAPI.getDepartmentTree).toHaveBeenCalledWith({
        with_employee_count: false,
      })
    })

    it('getDepartmentTree应返回嵌套树结构', async () => {
      const mockTree = [
        {
          department_code: 'DEP001',
          department_name: '总公司',
          children: [
            {
              department_code: 'DEP002',
              department_name: '技术部',
              children: [],
            },
          ],
        },
      ]

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentTree).mockResolvedValue(mockTree as any)

      const result = await getDepartmentTree()

      expect(result).toHaveLength(1)
      expect(result[0].children).toHaveLength(1)
    })

    it('应该调用getDepartmentChildren获取子部门', async () => {
      const mockChildren = [{ department_code: 'DEP002', department_name: '前端组' }]

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentChildren).mockResolvedValue(mockChildren as any)

      const result = await getDepartmentChildren('DEP001')

      expect(departmentAPI.getDepartmentChildren).toHaveBeenCalledWith('DEP001')
      expect(result).toEqual(mockChildren)
    })

    it('getDepartmentChildren无子部门时应返回空数组', async () => {
      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentChildren).mockResolvedValue([] as any)

      const result = await getDepartmentChildren('DEP999')

      expect(result).toEqual([])
    })

    it('应该调用moveDepartment移动部门', async () => {
      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.moveDepartment).mockResolvedValue({} as any)

      await moveDepartment('DEP002', { parent_department_code: 'DEP001', sort_order: 1 })

      expect(departmentAPI.moveDepartment).toHaveBeenCalledWith('DEP002', {
        parent_department_code: 'DEP001',
        sort_order: 1,
      })
    })

    it('应该调用sortDepartments批量排序部门', async () => {
      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.sortDepartments).mockResolvedValue({} as any)

      const sortData = [
        { department_code: 'DEP001', sort_order: 2 },
        { department_code: 'DEP002', sort_order: 1 },
      ]
      await sortDepartments(sortData)

      expect(departmentAPI.sortDepartments).toHaveBeenCalledWith(sortData)
    })

    // 【BF-265 ①A】以下 6 用例随信封透传 + 删二次 sort 改写：
    // 原「result 为数组 + 客户端排序」断言改「信封对象 + 响应序透传」。
    // 排序语义单源归后端（selectors order_by sort_order+employee_jobcode），
    // 客户端不再重排——原「sort_order 升序/null 排尾」三例并为一例响应序断言。
    it('应该调用getDepartmentEmployees获取部门人员（信封透传）', async () => {
      const mockResponse = {
        department: { department_code: 'DEP001' },
        employees_count: 2,
        employees: [
          {
            employee_jobcode: 'EMP001',
            employee_name: '张三',
            sort_order: 1,
          },
          {
            employee_jobcode: 'EMP002',
            employee_name: '李四',
            sort_order: 2,
          },
        ],
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      }

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue(mockResponse as any)

      const result = await getDepartmentEmployees('DEP001')

      expect(departmentAPI.getDepartmentEmployeeList).toHaveBeenCalledWith('DEP001', undefined)
      // 信封透传：result 为完整响应对象（非数组）
      expect(result.employees).toHaveLength(2)
      expect(result.employees[0].employee_name).toBe('张三')
      expect(result.employees_count).toBe(2)
    })

    it('【BF-265 删二次 sort】sort_order 乱序响应序透传（后端确定性排序单源）', async () => {
      const mockResponse = {
        department: { department_code: 'DEP001' },
        employees_count: 3,
        employees: [
          { employee_jobcode: 'EMP001', employee_name: '张三', sort_order: 3 },
          { employee_jobcode: 'EMP002', employee_name: '李四', sort_order: 1 },
          { employee_jobcode: 'EMP003', employee_name: '王五', sort_order: 2 },
        ],
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      }

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue(mockResponse as any)

      const result = await getDepartmentEmployees('DEP001')

      // 客户端不重排：响应序逐字保留（原客户端 sort 已删，排序归后端）
      expect(result.employees[0].employee_name).toBe('张三')
      expect(result.employees[1].employee_name).toBe('李四')
      expect(result.employees[2].employee_name).toBe('王五')
    })

    it('【BF-265】sort_order 为 null 的行同样响应序透传（不再客户端排尾）', async () => {
      const mockResponse = {
        department: { department_code: 'DEP001' },
        employees_count: 2,
        employees: [
          { employee_jobcode: 'EMP001', employee_name: '张三', sort_order: null },
          { employee_jobcode: 'EMP002', employee_name: '李四', sort_order: 1 },
        ],
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      }

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue(mockResponse as any)
      const result = await getDepartmentEmployees('DEP001')

      // 响应序透传（原「null 排最后」客户端逻辑已删——后端 sort_order 非空无此场景）
      expect(result.employees[0].employee_name).toBe('张三')
      expect(result.employees[1].employee_name).toBe('李四')
    })

    it('应该处理employees为null的情况（信封透传，调用方兜底）', async () => {
      const mockResponse = {
        department: { department_code: 'DEP001' },
        employees_count: 0,
        employees: null,
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      }

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue(mockResponse as any)

      const result = await getDepartmentEmployees('DEP001')

      // 信封透传：employees 原样保留（null 兜底归消费方 DepartmentEmployeeList.vue
      // 的 response.employees ?? []，store 层不吞键不改值）
      expect(result.employees).toBeNull()
      expect(result.employees_count).toBe(0)
    })

    it('应该处理employees为undefined的情况（信封透传，调用方兜底）', async () => {
      const mockResponse = {
        department: { department_code: 'DEP001' },
        employees_count: 0,
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      }

      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue(mockResponse as any)

      const result = await getDepartmentEmployees('DEP001')

      expect(result.employees).toBeUndefined()
      expect(result.employees_count).toBe(0)
    })

    it('getDepartmentEmployees应传递筛选与分页参数（BF-265 扩展）', async () => {
      const { departmentAPI } = await import('@/api/department')
      vi.mocked(departmentAPI.getDepartmentEmployeeList).mockResolvedValue({
        department: { department_code: 'DEP001' },
        employees_count: 1,
        employees: [{ employee_jobcode: 'EMP001', employee_name: '张三', sort_order: 1 }],
        page: 1,
        page_size: 20,
        total_pages: 1,
        next: null,
        previous: null,
      } as any)

      // status 筛选 + 分页 + 子树聚合全参数透传
      await getDepartmentEmployees('DEP001', {
        status: 'active',
        page: 2,
        page_size: 50,
        include_descendants: true,
      })

      expect(departmentAPI.getDepartmentEmployeeList).toHaveBeenCalledWith('DEP001', {
        status: 'active',
        page: 2,
        page_size: 50,
        include_descendants: true,
      })
    })
  })
})
