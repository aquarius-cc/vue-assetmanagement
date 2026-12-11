import { describe, it, expect, vi, beforeEach } from 'vitest'
import { useDepartmentCache } from '../useDepartmentCache'

// Mock api/user
vi.mock('@/api/user', () => ({
  userAPI: {
    getEmployeeDepartment: vi.fn(),
  },
}))

describe('useDepartmentCache', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('should initialize with empty cache', () => {
    const { cache } = useDepartmentCache()
    expect(Object.keys(cache)).toHaveLength(0)
  })

  it('should prefetch departments for given jobcodes', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch, cache } = useDepartmentCache()

    const mockDept = {
      recordcode: '1',
      department_code: 'IT',
      department_name: 'IT部门',
      level: 1,
      parent_department_code: null,
      path: '/IT',
    }

    ;(userAPI.getEmployeeDepartment as any).mockResolvedValue(mockDept)

    await prefetch(['EMP001', 'EMP002'])

    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(2)
    expect(cache['EMP001']).toEqual(mockDept)
    expect(cache['EMP002']).toEqual(mockDept)
  })

  it('should not fetch already cached jobcodes', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch, cache } = useDepartmentCache()

    // Pre-populate cache
    cache['EMP001'] = {
      recordcode: '1',
      department_code: 'IT',
      department_name: 'IT部门',
      level: 1,
      parent_department_code: null,
      path: '/IT',
    }

    await prefetch(['EMP001', 'EMP002'])

    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(1)
    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledWith('EMP002')
  })

  it('should handle prefetch errors gracefully', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch, cache } = useDepartmentCache()

    ;(userAPI.getEmployeeDepartment as any).mockRejectedValue(new Error('Network error'))

    await prefetch(['EMP001'])

    expect(cache['EMP001']).toBeUndefined()
  })

  it('should deduplicate jobcodes', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch } = useDepartmentCache()

    await prefetch(['EMP001', 'EMP001', 'EMP002'])

    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(2)
  })

  it('should filter out empty jobcodes', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch } = useDepartmentCache()

    await prefetch(['', 'EMP001', undefined as any])

    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(1)
    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledWith('EMP001')
  })

  it('should return department name for cached jobcode', () => {
    const { cache, getDeptName } = useDepartmentCache()

    cache['EMP001'] = {
      recordcode: '1',
      department_code: 'IT',
      department_name: 'IT部门',
      level: 1,
      parent_department_code: null,
      path: '/IT',
    }

    expect(getDeptName('EMP001')).toBe('IT部门')
  })

  it('should return empty string for uncached jobcode', () => {
    const { getDeptName } = useDepartmentCache()
    expect(getDeptName('EMP999')).toBe('')
  })

  it('should return empty string for undefined jobcode', () => {
    const { getDeptName } = useDepartmentCache()
    expect(getDeptName(undefined)).toBe('')
  })

  it('should handle multiple prefetch calls', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch, cache } = useDepartmentCache()

    const mockDept = {
      recordcode: '1',
      department_code: 'IT',
      department_name: 'IT部门',
      level: 1,
      parent_department_code: null,
      path: '/IT',
    }

    ;(userAPI.getEmployeeDepartment as any).mockResolvedValue(mockDept)

    await prefetch(['EMP001'])
    await prefetch(['EMP002'])

    expect(cache['EMP001']).toEqual(mockDept)
    expect(cache['EMP002']).toEqual(mockDept)
    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(2)
  })

  // [P4/E-9] 负缓存防御：200+data:null 不写缓存 → 下次 prefetch 重取（非永久负缓存）
  it('should not write null response to cache and re-fetch on next prefetch', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch, cache } = useDepartmentCache()

    ;(userAPI.getEmployeeDepartment as any).mockResolvedValue(null) // 200 但 data 为 null
    await prefetch(['EMP001'])
    expect(cache['EMP001']).toBeUndefined() // 未写入负缓存（写入守卫拦截）

    const validDept = { department_code: 'IT', department_name: 'IT部门' }
    ;(userAPI.getEmployeeDepartment as any).mockResolvedValue(validDept)
    await prefetch(['EMP001']) // EMP001 仍视为 missing（!cache[jc]）→ 重取
    expect(cache['EMP001']).toEqual(validDept)
    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(2)
  })

  // [BF-225/Step 2] 补例 9a：null 响应后 getDeptName 返回空串（未写入负缓存的直接后果）
  it('null response 后 getDeptName 返回空串（不缓存 null 占位）', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch, getDeptName, cache } = useDepartmentCache()

    ;(userAPI.getEmployeeDepartment as any).mockResolvedValue(null)
    await prefetch(['EMP999'])
    expect(cache['EMP999']).toBeUndefined()
    expect(getDeptName('EMP999')).toBe('') // 无部门名可返回，而非 null 占位污染
  })

  // [BF-225/Step 2] 补例 9b：有效响应写入后再次 prefetch 不重取（写入守卫不误伤正缓存）
  it('valid response 缓存后再次 prefetch 不重取（正缓存不被守卫误清）', async () => {
    const { userAPI } = await import('@/api/user')
    const { prefetch, cache } = useDepartmentCache()

    const validDept = { department_code: 'IT', department_name: 'IT部门' }
    ;(userAPI.getEmployeeDepartment as any).mockResolvedValue(validDept)
    await prefetch(['EMP100'])
    expect(cache['EMP100']).toEqual(validDept)
    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(1)

    await prefetch(['EMP100']) // 已缓存 → missing 过滤排除 → 不重取
    expect(userAPI.getEmployeeDepartment).toHaveBeenCalledTimes(1)
    expect(cache['EMP100']).toEqual(validDept)
  })
})
