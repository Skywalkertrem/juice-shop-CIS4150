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
 * Edges (15 total):
 * - (1, 2), (1, 3), (3, 4), (3, 5), (5, 6), (5, 7), (7, 8), (7, 13),
 *   (8, 9), (8, 10), (9, 13), (10, 11), (10, 13), (11, 12), (12, 13)
 *
 * Coverage Criterion: Edge Coverage
 * - Test 1: Path [1, 3, 5, 7, 8, 10, 11, 12, 13] -> covers (1,3), (3,5), (5,7), (7,8), (8,10), (10,11), (11,12), (12,13)
 * - Test 2: Path [1, 2]                          -> covers (1,2)
 * - Test 3: Path [1, 3, 4]                       -> covers (3,4)
 * - Test 4: Path [1, 3, 5, 6]                    -> covers (5,6)
 * - Test 5: Path [1, 3, 5, 7, 8, 9, 13]          -> covers (8,9), (9,13)
 * - Test 6: Path [1, 3, 5, 7, 13]                -> covers (7,13)
 * - Test 7: Path [1, 3, 5, 7, 8, 10, 13]         -> covers (10,13)
 */

void describe('Graph Coverage (EC): resetPassword (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext
  const validAnswerHmac = security.hmac('Samuel')

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Path [1, 3, 5, 7, 8, 10, 11, 12, 13]
  void it('[EC Test 1 - Path: 1 -> 3 -> 5 -> 7 -> 8 -> 10 -> 11 -> 12 -> 13]', async () => {
    const updateError = new Error('User update failed')
    mock.method(SecurityAnswerModel, 'findOne', async () => ({ UserId: 1, answer: validAnswerHmac }) as any)
    mock.method(UserModel, 'findByPk', async () => ({
      id: 1,
      update: mock.fn(async () => { throw updateError })
    }) as any)
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Reaches user.update() and forwards error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], updateError)
  })

  // Path [1, 2]
  void it('[EC Test 2 - Path: 1 -> 2]', async () => {
    const req = createMockReq({
      body: { email: '', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Calls next(Error) when email or answer is missing
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
  })

  // Path [1, 3, 4]
  void it('[EC Test 3 - Path: 1 -> 3 -> 4]', async () => {
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: '', repeat: '' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Returns 401 when new password is empty
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Password cannot be empty.')
  })

  // Path [1, 3, 5, 6]
  void it('[EC Test 4 - Path: 1 -> 3 -> 5 -> 6]', async () => {
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'otherPass' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Returns 401 when new and repeat passwords do not match
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'New and repeated password do not match.')
  })

  // Path [1, 3, 5, 7, 8, 9, 13]
  void it('[EC Test 5 - Path: 1 -> 3 -> 5 -> 7 -> 8 -> 9 -> 13]', async () => {
    const sendError = new Error('Send 401 failed')
    mock.method(SecurityAnswerModel, 'findOne', async () => null)
    res.send = mock.fn(() => { throw sendError })
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Sets 401 on wrong security answer and forwards res.send error to next()
    assert.equal(res.statusCode, 401)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], sendError)
  })

  // Path [1, 3, 5, 7, 13]
  void it('[EC Test 6 - Path: 1 -> 3 -> 5 -> 7 -> 13]', async () => {
    const dbError = new Error('SecurityAnswer lookup failed')
    mock.method(SecurityAnswerModel, 'findOne', async () => { throw dbError })
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Forwards SecurityAnswerModel.findOne error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
  })

  // Path [1, 3, 5, 7, 8, 10, 13]
  void it('[EC Test 7 - Path: 1 -> 3 -> 5 -> 7 -> 8 -> 10 -> 13]', async () => {
    const dbError = new Error('User lookup failed')
    mock.method(SecurityAnswerModel, 'findOne', async () => ({ UserId: 1, answer: validAnswerHmac }) as any)
    mock.method(UserModel, 'findByPk', async () => { throw dbError })
    const req = createMockReq({
      body: { email: 'user@juice-sh.op', answer: 'Samuel', new: 'newPass123', repeat: 'newPass123' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await resetPassword()(req as any, res as any, next as any)

    // Forwards UserModel.findByPk error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
  })
})
