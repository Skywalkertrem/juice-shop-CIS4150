import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { resetPassword } from '../../../routes/resetPassword'
import { SecurityAnswerModel } from '../../../models/securityAnswer'
import { UserModel } from '../../../models/user'
import * as security from '../../../lib/insecurity'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'

/**
 *
 * Route under test: routes/resetPassword.ts -> resetPassword()
 *
 * Characteristic C1: body.email / body.answer presence
 * - Block b1: both email and answer provided
 * - Block b2: email missing or empty
 * - Block b3: answer missing or empty
 *
 * Characteristic C2: body.new / body.repeat
 * - Block b1: non-empty new password matching repeat
 * - Block b2: empty or 'undefined' new password
 * - Block b3: new password not matching repeat
 *
 * Characteristic C3: SecurityAnswerModel.findOne() & answer verification
 * - Block b1: record found and security.hmac(answer) matches
 * - Block b2: record found and security.hmac(answer) does not match
 * - Block b3: record not found (null)
 * - Block b4: database error
 *
 * Characteristic C4: UserModel lookup & update
 * - Block b1: user found and update succeeds
 * - Block b2: user not found (null)
 * - Block b3: database error
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 (C1:b1, C2:b1, C3:b1, C4:b1) (Base)
 * - Test 2 (C1:b2, C2:b1, C3:b1, C4:b1)
 * - Test 3 (C1:b3, C2:b1, C3:b1, C4:b1)
 * - Test 4 (C1:b1, C2:b2, C3:b1, C4:b1)
 * - Test 5 (C1:b1, C2:b3, C3:b1, C4:b1)
 * - Test 6 (C1:b1, C2:b1, C3:b2, C4:b1)
 * - Test 7 (C1:b1, C2:b1, C3:b3, C4:b1)
 * - Test 8 (C1:b1, C2:b1, C3:b4, C4:b1)
 * - Test 9 (C1:b1, C2:b1, C3:b1, C4:b2)
 * - Test 10 (C1:b1, C2:b1, C3:b1, C4:b3)
 */

void describe('Input Space Partitioning (ISP): resetPassword (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext
  const validAnswerHmac = security.hmac('Samuel')

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Test 1 (C1:b1, C2:b1, C3:b1, C4:b1) (Base)
  void it('[BCC Test 1 - C1:b1, C2:b1, C3:b1, C4:b1]', async () => {
    const updatedUser = { id: 1, email: 'user@juice-sh.op' }
    const updateMock = mock.fn(async () => updatedUser)
    mock.method(SecurityAnswerModel, 'findOne', async () => ({ UserId: 1, answer: validAnswerHmac }) as any)
    mock.method(UserModel, 'findByPk', async () => ({ id: 1, update: updateMock }) as any)

    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Updates user password and returns updated user when all inputs are valid
    assert.equal(updateMock.mock.calls.length, 1)
    assert.deepEqual(updateMock.mock.calls[0].arguments[0], { password: 'newPass123' })
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { user: updatedUser })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 2 (C1:b2, C2:b1, C3:b1, C4:b1)
  void it('[BCC Test 2 - C1:b2, C2:b1, C3:b1, C4:b1]', async () => {
    const req = createMockReq({
      body: { email: '', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Calls next(Error) when email is missing or empty
    assert.equal(next.mock.calls.length, 1)
    assert.ok(next.mock.calls[0].arguments[0] instanceof Error)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 3 (C1:b3, C2:b1, C3:b1, C4:b1)
  void it('[BCC Test 3 - C1:b3, C2:b1, C3:b1, C4:b1]', async () => {
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: '', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Calls next(Error) when answer is missing or empty
    assert.equal(next.mock.calls.length, 1)
    assert.ok(next.mock.calls[0].arguments[0] instanceof Error)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 4 (C1:b1, C2:b2, C3:b1, C4:b1)
  void it('[BCC Test 4 - C1:b1, C2:b2, C3:b1, C4:b1]', async () => {
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: '', repeat: '' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Returns 401 when new password is empty
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Password cannot be empty.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 5 (C1:b1, C2:b3, C3:b1, C4:b1)
  void it('[BCC Test 5 - C1:b1, C2:b3, C3:b1, C4:b1]', async () => {
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'differentPass' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Returns 401 when new and repeat passwords do not match
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'New and repeated password do not match.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 6 (C1:b1, C2:b1, C3:b2, C4:b1)
  void it('[BCC Test 6 - C1:b1, C2:b1, C3:b2, C4:b1]', async () => {
    mock.method(SecurityAnswerModel, 'findOne', async () => ({ UserId: 1, answer: validAnswerHmac }) as any)

    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'WrongAnswer', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Returns 401 when security answer does not match stored HMAC
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Wrong answer to security question.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 7 (C1:b1, C2:b1, C3:b3, C4:b1)
  void it('[BCC Test 7 - C1:b1, C2:b1, C3:b3, C4:b1]', async () => {
    mock.method(SecurityAnswerModel, 'findOne', async () => null)

    const req = createMockReq({
      body: { email: 'unknown@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Returns 401 when no security answer record is found
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Wrong answer to security question.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 8 (C1:b1, C2:b1, C3:b4, C4:b1)
  void it('[BCC Test 8 - C1:b1, C2:b1, C3:b4, C4:b1]', async () => {
    const dbError = new Error('Database error')
    mock.method(SecurityAnswerModel, 'findOne', async () => { throw dbError })

    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Forwards SecurityAnswerModel database error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 9 (C1:b1, C2:b1, C3:b1, C4:b2)
  void it('[BCC Test 9 - C1:b1, C2:b1, C3:b1, C4:b2]', async () => {
    mock.method(SecurityAnswerModel, 'findOne', async () => ({ UserId: 999, answer: validAnswerHmac }) as any)
    mock.method(UserModel, 'findByPk', async () => null)

    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Should return 404 when user is not found
    assert.equal(res.statusCode, 404)
    assert.equal(res.send.mock.calls.length, 1)
  })

  // Test 10 (C1:b1, C2:b1, C3:b1, C4:b3)
  void it('[BCC Test 10 - C1:b1, C2:b1, C3:b1, C4:b3]', async () => {
    const dbError = new Error('User update failed')
    mock.method(SecurityAnswerModel, 'findOne', async () => ({ UserId: 1, answer: validAnswerHmac }) as any)
    mock.method(UserModel, 'findByPk', async () => { throw dbError })

    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Forwards UserModel database error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})
