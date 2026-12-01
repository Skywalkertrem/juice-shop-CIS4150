import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { changePassword } from '../../../routes/changePassword'
import { UserModel } from '../../../models/user'
import * as security from '../../../lib/insecurity'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'

/**
 *
 * Route under test: routes/changePassword.ts -> changePassword()
 *
 * Edges (16 total):
 * - (1, 2), (1, 3), (3, 4), (3, 5), (5, 6), (5, 7), (7, 8), (7, 9),
 *   (9, 10), (9, 11), (11, 12), (11, 15), (12, 13), (12, 14), (13, 15), (14, 15)
 *
 * Coverage Criterion: Edge Coverage
 * - Test 1: Path [1, 3, 5, 7, 9, 11, 12, 14, 15] -> covers (1,3), (3,5), (5,7), (7,9), (9,11), (11,12), (12,14), (14,15)
 * - Test 2: Path [1, 2]                          -> covers (1,2)
 * - Test 3: Path [1, 3, 4]                       -> covers (3,4)
 * - Test 4: Path [1, 3, 5, 6]                    -> covers (5,6)
 * - Test 5: Path [1, 3, 5, 7, 8]                 -> covers (7,8)
 * - Test 6: Path [1, 3, 5, 7, 9, 10]             -> covers (9,10)
 * - Test 7: Path [1, 3, 5, 7, 9, 11, 12, 13, 15] -> covers (12,13), (13,15)
 * - Test 8: Path [1, 3, 5, 7, 9, 11, 15]         -> covers (11,15)
 */

void describe('Graph Coverage (EC): changePassword (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext
  const currentPasswordHash = security.hash('oldPass123')

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Path [1, 3, 5, 7, 9, 11, 12, 14, 15]
  void it('[EC Test 1 - Path: 1 -> 3 -> 5 -> 7 -> 9 -> 11 -> 12 -> 14 -> 15]', async () => {
    const updateError = new Error('Password update failed')
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))
    mock.method(UserModel, 'findByPk', async () => ({
      id: 1,
      update: mock.fn(async () => { throw updateError })
    }) as any)
    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Reaches user.update() and forwards error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], updateError)
  })

  // Path [1, 2]
  void it('[EC Test 2 - Path: 1 -> 2]', async () => {
    const req = createMockReq({
      query: { current: 'oldPass123', new: '', repeat: '' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Returns 401 when new password is empty
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Password cannot be empty.')
  })

  // Path [1, 3, 4]
  void it('[EC Test 3 - Path: 1 -> 3 -> 4]', async () => {
    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'otherPass' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Returns 401 when new and repeat passwords do not match
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'New and repeated password do not match.')
  })

  // Path [1, 3, 5, 6]
  void it('[EC Test 4 - Path: 1 -> 3 -> 5 -> 6]', async () => {
    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: {},
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Calls next(Error) when authorization header is missing
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
  })

  // Path [1, 3, 5, 7, 8]
  void it('[EC Test 5 - Path: 1 -> 3 -> 5 -> 7 -> 8]', async () => {
    mock.method(security.authenticatedUsers, 'get', () => undefined)
    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer unknown-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Calls next(Error) when token does not match any logged-in user
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
  })

  // Path [1, 3, 5, 7, 9, 10]
  void it('[EC Test 6 - Path: 1 -> 3 -> 5 -> 7 -> 9 -> 10]', async () => {
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))
    const req = createMockReq({
      query: { current: 'wrongPass', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Returns 401 when current password hash does not match
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Current password is not correct.')
  })

  // Path [1, 3, 5, 7, 9, 11, 12, 13, 15]
  void it('[EC Test 7 - Path: 1 -> 3 -> 5 -> 7 -> 9 -> 11 -> 12 -> 13 -> 15]', async () => {
    const sendError = new Error('Send 404 failed')
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 999, password: currentPasswordHash } } as any))
    mock.method(UserModel, 'findByPk', async () => null)
    res.send = mock.fn(() => { throw sendError })
    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Sets 404 when user is not found and forwards res.send error to next()
    assert.equal(res.statusCode, 404)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], sendError)
  })

  // Path [1, 3, 5, 7, 9, 11, 15]
  void it('[EC Test 8 - Path: 1 -> 3 -> 5 -> 7 -> 9 -> 11 -> 15]', async () => {
    const dbError = new Error('User lookup failed')
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))
    mock.method(UserModel, 'findByPk', async () => { throw dbError })
    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Forwards UserModel.findByPk error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
  })
})
