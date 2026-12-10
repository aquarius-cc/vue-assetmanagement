import { mount } from '@vue/test-utils'
import { defineComponent } from 'vue'
import { describe, it, expect, vi, beforeEach } from 'vitest'

const mocks = vi.hoisted(() => ({
  changePassword: vi.fn(),
  replace: vi.fn(),
  success: vi.fn(),
  error: vi.fn(),
}))

vi.mock('@/stores/auth', () => ({
  useAuthStore: () => ({ changePassword: mocks.changePassword }),
}))
vi.mock('vue-router', () => ({
  useRouter: () => ({ replace: mocks.replace }),
}))
vi.mock('element-plus', () => ({
  ElMessage: { success: mocks.success, error: mocks.error },
}))

import Component from '../ChangePasswordDialog.vue'

type Vm = {
  form: { old_password: string; password: string; confirmPassword: string }
  close: () => void
  onClosed: () => void
  revalidateConfirm: () => void
  submit: () => Promise<void>
  validateConfirm: (
    rule: unknown,
    value: string,
    callback: (error?: string | Error) => void,
  ) => void
}

function buildStubs(validateResult: boolean) {
  const formMethods = {
    validate: vi.fn(() => Promise.resolve(validateResult)),
    validateField: vi.fn(() => Promise.resolve(true)),
    resetFields: vi.fn(),
    clearValidate: vi.fn(),
  }
  const stubs = {
    'el-dialog': defineComponent({
      props: { modelValue: Boolean },
      template: '<div class="dialog-stub"><slot /><slot name="footer" /></div>',
    }),
    'el-form': defineComponent({
      template: '<form><slot /></form>',
      methods: formMethods,
    }),
    'el-form-item': defineComponent({ template: '<div><slot /></div>' }),
    'el-input': defineComponent({
      props: { modelValue: String },
      emits: ['update:modelValue', 'input'],
      template:
        '<input :value="modelValue" @input="$emit(\'update:modelValue\', $event.target.value); $emit(\'input\', $event.target.value)" />',
    }),
    'el-button': defineComponent({
      emits: ['click'],
      template: '<button @click="$emit(\'click\')"><slot /></button>',
    }),
  }
  return { stubs, formMethods }
}

function mountDialog(validateResult = true) {
  const { stubs, formMethods } = buildStubs(validateResult)
  const wrapper = mount(Component, {
    props: { modelValue: true },
    global: { stubs },
  })
  return { wrapper, vm: wrapper.vm as unknown as Vm, formMethods }
}

describe('ChangePasswordDialog', () => {
  beforeEach(() => {
    vi.clearAllMocks()
  })

  it('渲染弹窗与三个输入项', () => {
    const { wrapper } = mountDialog()
    expect(wrapper.find('.dialog-stub').exists()).toBe(true)
    expect(wrapper.findAll('input')).toHaveLength(3)
  })

  it('close 通知父组件关闭', () => {
    const { wrapper, vm } = mountDialog()
    vm.close()
    expect(wrapper.emitted('update:modelValue')).toContainEqual([false])
  })

  it('onClosed 重置表单校验状态', () => {
    const { vm, formMethods } = mountDialog()
    vm.onClosed()
    expect(formMethods.resetFields).toHaveBeenCalled()
    expect(formMethods.clearValidate).toHaveBeenCalled()
  })

  it('校验通过后提交并静默登出、跳转登录页', async () => {
    const { wrapper, vm } = mountDialog(true)
    vm.form.old_password = 'OldPass123'
    vm.form.password = 'NewPass456'
    vm.form.confirmPassword = 'NewPass456'
    mocks.changePassword.mockResolvedValue({ success: true, message: 'ok', notified: false })

    await vm.submit()

    expect(mocks.changePassword).toHaveBeenCalledWith({
      old_password: 'OldPass123',
      password: 'NewPass456',
    })
    expect(mocks.success).toHaveBeenCalled()
    expect(mocks.replace).toHaveBeenCalledWith('/login')
    expect(wrapper.emitted('update:modelValue')).toContainEqual([false])
  })

  it('校验失败时不提交', async () => {
    const { vm } = mountDialog(false)
    vm.form.old_password = 'OldPass123'
    vm.form.password = 'NewPass456'
    vm.form.confirmPassword = 'NewPass456'

    await vm.submit()

    expect(mocks.changePassword).not.toHaveBeenCalled()
  })

  it('两次密码不一致时兜底拦截', async () => {
    const { vm } = mountDialog(true)
    vm.form.old_password = 'OldPass123'
    vm.form.password = 'NewPass456'
    vm.form.confirmPassword = 'Mismatch456'

    await vm.submit()

    expect(mocks.error).toHaveBeenCalledWith('两次输入的密码不一致')
    expect(mocks.changePassword).not.toHaveBeenCalled()
  })

  it('业务失败且未提示时展示错误消息', async () => {
    const { vm } = mountDialog(true)
    vm.form.old_password = 'bad'
    vm.form.password = 'NewPass456'
    vm.form.confirmPassword = 'NewPass456'
    mocks.changePassword.mockResolvedValue({
      success: false,
      message: '原密码错误',
      notified: false,
    })

    await vm.submit()

    expect(mocks.error).toHaveBeenCalledWith('原密码错误')
  })

  it('业务失败但已提示时不重复弹窗', async () => {
    const { vm } = mountDialog(true)
    vm.form.old_password = 'bad'
    vm.form.password = 'NewPass456'
    vm.form.confirmPassword = 'NewPass456'
    mocks.changePassword.mockResolvedValue({
      success: false,
      message: '会话已过期',
      notified: true,
    })

    await vm.submit()

    expect(mocks.error).not.toHaveBeenCalled()
  })

  it('store 抛错时兜底提示', async () => {
    const { vm } = mountDialog(true)
    vm.form.old_password = 'OldPass123'
    vm.form.password = 'NewPass456'
    vm.form.confirmPassword = 'NewPass456'
    mocks.changePassword.mockRejectedValue(new Error('boom'))

    await vm.submit()

    expect(mocks.error).toHaveBeenCalledWith('修改密码失败，请稍后重试')
  })

  it('validateConfirm 覆盖空值/不一致/一致三分支', () => {
    const { vm } = mountDialog()
    const cb = vi.fn()

    vm.validateConfirm(null, '', cb)
    expect(cb).toHaveBeenLastCalledWith(expect.any(Error))

    vm.form.password = 'abc'
    vm.validateConfirm(null, 'xyz', cb)
    expect(cb).toHaveBeenLastCalledWith(expect.any(Error))

    vm.validateConfirm(null, 'abc', cb)
    expect(cb).toHaveBeenLastCalledWith()
  })

  it('revalidateConfirm 仅在确认密码非空时触发字段校验', () => {
    const { vm, formMethods } = mountDialog()

    vm.form.confirmPassword = ''
    vm.revalidateConfirm()
    expect(formMethods.validateField).not.toHaveBeenCalled()

    vm.form.confirmPassword = 'abc'
    vm.revalidateConfirm()
    expect(formMethods.validateField).toHaveBeenCalledWith('confirmPassword')
  })
})
