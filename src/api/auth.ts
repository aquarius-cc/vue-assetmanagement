/**
 * @file 认证模块 API，提供登录、登出等认证相关接口
 * @module api/auth
 * @exports
 *   - authAPI: 认证模块 API 对象（包含所有认证相关方法）
 * @callers
 *   - stores/auth: 认证状态管理
 *   - views/LogIn: 登录视图
 * @dependsOn
 *   - api/request.ts: 使用 request 实例
 *   - types/authuser: 认证相关类型定义
 */
import { request, unwrapResponse } from '@/api/index'
import { logError } from '@/utils/logger'
import {
  getErrorMessage,
  isApiError,
  getAxiosStatus,
  getAxiosResponseData,
  extractFieldError,
  formatFieldErrors,
} from '@/utils/errorHandler'
import type {
  LoginRequest,
  LoginResponse,
  AuthUser,
  LogoutResponse,
  ChangePasswordRequest,
  PasswordChangeResult,
} from '@/types/authuser'

/** [批次5/1-5] 从 Axios 错误提取响应体对象（非对象/数组返回 null） */
const resolveLoginPayload = (error: unknown): Record<string, unknown> | null => {
  const raw =
    getAxiosResponseData(error) ??
    (error as { response?: { data?: unknown } })?.response?.data ??
    null
  return raw && typeof raw === 'object' && !Array.isArray(raw)
    ? (raw as Record<string, unknown>)
    : null
}

/** [批次5/1-5] 登录错误消息提取：非泛化 message > 信封/裸字段错误 > error.message > 兜底 */
const extractLoginErrorMessage = (
  error: unknown,
  payload: Record<string, unknown> | null,
): string => {
  const isEnvelope = payload !== null && typeof payload.code === 'number' && 'data' in payload
  const fieldErrors = isEnvelope
    ? formatFieldErrors(payload.data)
    : payload !== null && !('message' in payload)
      ? formatFieldErrors(payload)
      : null
  const topMsg = typeof payload?.message === 'string' ? payload.message : ''
  return (
    (topMsg && topMsg !== '参数验证失败' ? topMsg : null) ||
    fieldErrors ||
    topMsg ||
    (error instanceof Error ? error.message : '') ||
    '登录失败，请稍后重试'
  )
}

/**
 * 认证模块 API
 * 后端基础路径: /api/auth/
 * 所有方法遵循后端 API 规范
 */
export const authAPI = {
  /**
   * 用户登录
   * @description 调用 POST /api/auth/login/ 接口
   * @param data 登录请求参数 (LoginRequest)
   *   - auth_username: 用户名
   *   - password: 密码
   * @returns Promise<LoginResponse>
   *   - code: 0 表示成功
   *   - data.user: 用户信息对象
   *   - data.access: 访问令牌
   *   - data.refresh: 刷新令牌
   */
  async login(data: LoginRequest): Promise<LoginResponse> {
    try {
      const response: LoginResponse = await request.post('/auth/login/', data)

      // 根据后端 API 文档，成功条件为 code === 0（AGENTS.md §3 跨端契约）
      const isSuccess = response.code === 0

      if (isSuccess) {
        return response
      }

      // 如果有错误消息则抛出，否则使用默认错误
      const errorMsg = response.message || '登录失败'
      throw new Error(errorMsg)
    } catch (error: unknown) {
      logError('api/auth', '登录失败', error)
      // [批次5/1-5] 错误消息提取收敛至 errorHandler.formatFieldErrors 单源（DR-4）。
      // 分支逻辑拆至模块级纯 helper（resolveLoginPayload / extractLoginErrorMessage）消重圈复杂度。
      throw new Error(extractLoginErrorMessage(error, resolveLoginPayload(error)))
    }
  },

  /**
   * 用户退出登录
   * @description 调用后端 POST /api/auth/logout/ 接口，通知服务端作废 Token
   * @param refreshToken - 可选刷新令牌（bearer 通道传入作废黑名单；cookie 通道省略，由后端读 HttpOnly Cookie）
   * @returns Promise<LogoutResponse> 后端返回的退出登录响应
   *
   * 后端接口规范:
   *   - 路径: POST /api/auth/logout/
   *   - 认证: Bearer Token (access_token) 或 HttpOnly Cookie（cookie 通道）
   *   - 请求体: { "refresh": "<refresh_token>" }（bearer）；cookie 通道传空对象
   *   - 成功响应 (200): { code: 0, message: "退出成功，Token 已作废", data: {} }
   *   - 错误响应 (400): { code: <业务错误码>, message: "Token 无效或已过期: ...", data: {} }
   */
  async logout(refreshToken?: string): Promise<LogoutResponse> {
    try {
      // 调用后端退出登录接口（cookie 通道必须调用，即使无 body token，后端据此删除 Cookie）
      const response: LogoutResponse = await unwrapResponse(
        request.post<LogoutResponse>(
          '/auth/logout/',
          refreshToken ? { refresh: refreshToken } : {},
        ),
      )
      return response
    } catch (error: unknown) {
      logError('api/auth', '退出登录接口调用失败', error)
      // 即使后端接口调用失败，也向上抛出错误
      // 由 Store 层决定是否仍然清除本地状态
      throw error
    }
  },

  /**
   * 修改当前用户登录密码
   * @description 调用 PUT /api/auth/profile/（UserProfileUpdateSerializer）
   * @param data 原密码 + 新密码
   * @returns Promise<PasswordChangeResult> 统一结果（不抛出）
   *
   * 错误处理契约（DR-1：与拦截器静默判定同源）：
   * - 400 命中 silentErrors，由本方法解析 data 字段错误并交给调用方展示一次；
   * - 网络层命中 silentNetworkErrors，由调用方兜底一次；
   * - 其它状态（403/500/会话失效）拦截器已提示，notified=true。
   */
  async changePassword(data: ChangePasswordRequest): Promise<PasswordChangeResult> {
    try {
      const res = await request.put<unknown>('/auth/profile/', data, {
        silentErrors: [400],
        silentNetworkErrors: true,
      })
      // 防御性分支：request.put 声明非空，此处仅防拦截器异常解析为 undefined
      if (!res) {
        return { success: false, message: '修改密码失败，请重新登录', notified: false }
      }
      return res.code === 0
        ? { success: true, message: res.message || '密码修改成功', notified: false }
        : { success: false, message: res.message || '修改密码失败', notified: false }
    } catch (error: unknown) {
      // 非 Axios（含会话刷新错误）：拦截器/登出流程已提示，不二次弹
      if (!isApiError(error)) {
        return {
          success: false,
          message: getErrorMessage(error, '修改密码失败，请稍后重试'),
          notified: true,
        }
      }
      const status = getAxiosStatus(error)
      // 镜像拦截器静默判定（request.ts silentErrors / silentNetworkErrors）→ 无人提示过，弹窗兜底
      const cfg = error.config
      const silenced =
        (cfg?.silentErrors?.includes(status) ?? false) ||
        (status === 0 && cfg?.silentNetworkErrors === true && Boolean(error.request))
      if (status === 400) {
        const payload = getAxiosResponseData(error)
        return {
          success: false,
          message: extractFieldError(payload?.data) || '修改密码失败，请检查输入',
          notified: !silenced,
        }
      }
      return {
        success: false,
        message: getErrorMessage(error, '修改密码失败，请稍后重试'),
        notified: !silenced,
      }
    }
  },

  /**
   * 获取当前用户信息
   * @description 调用 GET /api/auth/profile/ 接口
   * @returns Promise<AuthUser>
   */
  getCurrentUserProfile: (): Promise<AuthUser> => {
    return unwrapResponse(request.get<AuthUser>('/auth/profile/'))
  },
}
