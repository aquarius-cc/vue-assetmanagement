import { describe, it, expect, vi, beforeEach } from 'vitest'

// Mock import.meta.env
vi.stubEnv('VITE_TOKEN_CRYPTO_KEY', 'test-secret-key-1234567890')

// Mock localStorage
const localStorageMock = (() => {
  let store: Record<string, string> = {}
  return {
    getItem: vi.fn((key: string) => store[key] || null),
    setItem: vi.fn((key: string, value: string) => {
      store[key] = value
    }),
    removeItem: vi.fn((key: string) => {
      delete store[key]
    }),
    clear: vi.fn(() => {
      store = {}
    }),
    get length() {
      return Object.keys(store).length
    },
    key: vi.fn((index: number) => Object.keys(store)[index] || null),
  }
})()

vi.stubGlobal('localStorage', localStorageMock)

// Mock console methods
vi.spyOn(console, 'error').mockImplementation(() => {})
vi.spyOn(console, 'warn').mockImplementation(() => {})

describe('tokenObfuscator', () => {
  let encodeToken: typeof import('../tokenObfuscator').encodeToken
  let decodeToken: typeof import('../tokenObfuscator').decodeToken
  let removeToken: typeof import('../tokenObfuscator').removeToken
  let clearAllAuthTokens: typeof import('../tokenObfuscator').clearAllAuthTokens

  beforeEach(async () => {
    vi.clearAllMocks()
    localStorageMock.clear()

    // Dynamic import to ensure fresh module with mocked env
    const module = await import('../tokenObfuscator')
    encodeToken = module.encodeToken
    decodeToken = module.decodeToken
    removeToken = module.removeToken
    clearAllAuthTokens = module.clearAllAuthTokens
  })

  describe('encodeToken', () => {
    it('stores encrypted token in localStorage', () => {
      const key = 'test_token'
      const value = 'test_value'

      encodeToken(key, value)

      expect(localStorageMock.setItem).toHaveBeenCalledWith(key, expect.any(String))
      expect(localStorageMock.setItem).toHaveBeenCalledTimes(1)
    })

    it('does not store plain text', () => {
      const key = 'test_token'
      const value = 'secret_token_value'

      encodeToken(key, value)

      // The stored value should be encrypted, not plain text
      const storedValue = localStorageMock.setItem.mock.calls[0][1]
      expect(storedValue).not.toBe(value)
      expect(storedValue).not.toContain('secret_token_value')
    })

    it('throws error on encryption failure', () => {
      // Force an error by passing a value that causes issues
      const key = 'test_token'
      const value = 'test_value'

      // Mock btoa to throw an error
      const originalBtoa = globalThis.btoa
      globalThis.btoa = vi.fn(() => {
        throw new Error('Encryption failed')
      })

      expect(() => encodeToken(key, value)).toThrow(
        '[tokenObfuscator] 混淆失败，拒绝明文存储 Token',
      )

      // Restore btoa
      globalThis.btoa = originalBtoa
    })
  })

  describe('decodeToken', () => {
    it('returns null if token does not exist', () => {
      const result = decodeToken('nonexistent_key')
      expect(result).toBeNull()
      expect(localStorageMock.getItem).toHaveBeenCalledWith('nonexistent_key')
    })

    it('returns decrypted token for valid encrypted token', () => {
      const key = 'test_token'
      const originalValue = 'valid_token_with_dot.com'

      // First encrypt
      encodeToken(key, originalValue)

      // Get the encrypted value
      const encryptedValue = localStorageMock.setItem.mock.calls[0][1]

      // Mock getItem to return the encrypted value
      localStorageMock.getItem.mockReturnValueOnce(encryptedValue)

      // Decrypt
      const result = decodeToken(key)

      expect(result).toBe(originalValue)
    })

    it('returns null for invalid encrypted data', () => {
      const key = 'test_token'

      // Store invalid base64 data
      localStorageMock.getItem.mockReturnValueOnce('invalid_base64_data!!!')

      const result = decodeToken(key)
      expect(result).toBeNull()
    })

    it('returns null for encrypted data that decrypts to invalid content', () => {
      const key = 'test_token'

      // Create encrypted data that decrypts to something invalid
      const invalidValue = 'short'
      const encrypted = btoa(encodeURIComponent(invalidValue))

      localStorageMock.getItem.mockReturnValueOnce(encrypted)

      const result = decodeToken(key)
      // Should return null because decrypted value is too short and doesn't contain '.'
      expect(result).toBeNull()
    })

    // [P5/F-2] JSON 存储键按结构校验：短 JSON 不再被长度阈值误杀
    describe('decodeToken - JSON storage keys (F-2)', () => {
      // 直接构造 XOR+Base64 混淆值（绕过 encodeToken 的 setItem mock 记录干扰）
      const cryptoKey = 'test-secret-key-1234567890'
      const obfuscate = (text: string): string => {
        let result = ''
        for (let i = 0; i < text.length; i++) {
          result += String.fromCharCode(
            text.charCodeAt(i) ^ cryptoKey.charCodeAt(i % cryptoKey.length),
          )
        }
        return btoa(encodeURIComponent(result))
      }

      it.each([
        ['空对象（旧阈值长度 2 必误杀）', '{}'],
        ['最小权限集', '{"permissions":[],"data_scope":null}'],
        ['最小 authInfo', '{"auth_id":1}'],
      ])('authInfo/myPermissions 短 JSON 应原样返回：%s', (_desc, json) => {
        localStorageMock.getItem.mockReturnValueOnce(obfuscate(json))
        expect(decodeToken('authInfo')).toBe(json)
      })

      it('JSON 键解密为非法 JSON → null（损坏检测保留）', () => {
        localStorageMock.getItem.mockReturnValueOnce(obfuscate('not-json{{{'))
        expect(decodeToken('myPermissions')).toBeNull()
      })

      it('JSON 键解密为 JSON 标量（非对象）→ null', () => {
        localStorageMock.getItem.mockReturnValueOnce(obfuscate('12345'))
        expect(decodeToken('authInfo')).toBeNull()
      })

      it('非 JSON 键仍走原阈值：长字符串（>20 无点）有效', () => {
        const long = 'a'.repeat(25)
        localStorageMock.getItem.mockReturnValueOnce(obfuscate(long))
        expect(decodeToken('test_token')).toBe(long)
      })

      it('非 JSON 键仍走原阈值：短字符串无点 → null（不全局下调阈值）', () => {
        localStorageMock.getItem.mockReturnValueOnce(obfuscate('abc'))
        expect(decodeToken('test_token')).toBeNull()
      })
    })
  })

  describe('removeToken', () => {
    it('removes token from localStorage', () => {
      const key = 'test_token'
      removeToken(key)
      expect(localStorageMock.removeItem).toHaveBeenCalledWith(key)
    })
  })

  describe('clearAllAuthTokens', () => {
    it('removes all auth-related tokens', () => {
      clearAllAuthTokens()

      expect(localStorageMock.removeItem).toHaveBeenCalledWith('access_token')
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('refresh_token')
      expect(localStorageMock.removeItem).toHaveBeenCalledWith('authInfo')
      expect(localStorageMock.removeItem).toHaveBeenCalledTimes(3)
    })
  })

  describe('XOR encrypt/decrypt', () => {
    it('produces reversible encryption', () => {
      const key = 'test-key-for-xor'
      const originalText = 'Hello, World!'

      // Encrypt
      let encrypted = ''
      for (let i = 0; i < originalText.length; i++) {
        encrypted += String.fromCharCode(
          originalText.charCodeAt(i) ^ key.charCodeAt(i % key.length),
        )
      }

      // Decrypt
      let decrypted = ''
      for (let i = 0; i < encrypted.length; i++) {
        decrypted += String.fromCharCode(encrypted.charCodeAt(i) ^ key.charCodeAt(i % key.length))
      }

      expect(decrypted).toBe(originalText)
    })

    it('handles empty string', () => {
      const key = 'test-key'
      const text = ''

      let encrypted = ''
      for (let i = 0; i < text.length; i++) {
        encrypted += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length))
      }

      expect(encrypted).toBe('')
    })

    it('handles unicode characters', () => {
      const key = 'key'
      const text = '你好世界'

      let encrypted = ''
      for (let i = 0; i < text.length; i++) {
        encrypted += String.fromCharCode(text.charCodeAt(i) ^ key.charCodeAt(i % key.length))
      }

      let decrypted = ''
      for (let i = 0; i < encrypted.length; i++) {
        decrypted += String.fromCharCode(encrypted.charCodeAt(i) ^ key.charCodeAt(i % key.length))
      }

      expect(decrypted).toBe(text)
    })
  })
})
