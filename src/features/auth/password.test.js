import { describe, expect, it } from 'vitest'
import { passwordProblem } from './password.js'

describe('passwordProblem', () => {
  it('accepts a normal password', () => {
    expect(passwordProblem('secret1')).toBe('')
  })
  it('rejects short, blank and missing passwords', () => {
    expect(passwordProblem('12345')).not.toBe('')
    expect(passwordProblem('      ')).not.toBe('')
    expect(passwordProblem(undefined)).not.toBe('')
  })
  it('rejects passwords longer than 72 bytes (bcrypt would ignore the rest)', () => {
    expect(passwordProblem('a'.repeat(72))).toBe('')
    expect(passwordProblem('a'.repeat(73))).not.toBe('')
    expect(passwordProblem('ë'.repeat(37))).not.toBe('') // 74 bytes in UTF-8
  })
})
