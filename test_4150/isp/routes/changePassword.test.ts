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
 * Characteristic C1: query.new / query.repeat
 * - Block b1: non-empty new password matching repeat
 * - Block b2: empty or 'undefined' new password
 * - Block b3: new password not matching repeat
 *
 * Characteristic C2: authentication (headers.authorization / authenticatedUsers)
 * - Block b1: valid authorization header mapped to logged-in user
 * - Block b2: missing authorization header
 * - Block b3: authorization header with unknown token
 *
 * Characteristic C3: query.current
 * - Block b1: matches logged-in user's current password hash
 * - Block b2: does not match logged-in user's current password hash
 * - Block b3: omitted / empty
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
 * - Test 8 (C1:b1, C2:b1, C3:b1, C4:b2)
 * - Test 9 (C1:b1, C2:b1, C3:b1, C4:b3)
 */

void describe('Input Space Partitioning (ISP): changePassword (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext
  const currentPasswordHash = security.hash('oldPass123')

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Test 1 (C1:b1, C2:b1, C3:b1, C4:b1) (Base)
  void it('[BCC Test 1 - C1:b1, C2:b1, C3:b1, C4:b1]', async () => {
    const updateMock = mock.fn(async () => {})
    const user = { id: 1, update: updateMock }
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))
    mock.method(UserModel, 'findByPk', async () => user as any)

    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Updates password and returns user when all inputs are valid
    assert.equal(updateMock.mock.calls.length, 1)
    assert.deepEqual(updateMock.mock.calls[0].arguments[0], { password: 'newPass123' })
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { user })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 2 (C1:b2, C2:b1, C3:b1, C4:b1)
  void it('[BCC Test 2 - C1:b2, C2:b1, C3:b1, C4:b1]', async () => {
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))

    const req = createMockReq({
      query: { current: 'oldPass123', new: '', repeat: '' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Returns 401 when new password is empty
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Password cannot be empty.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 3 (C1:b3, C2:b1, C3:b1, C4:b1)
  void it('[BCC Test 3 - C1:b3, C2:b1, C3:b1, C4:b1]', async () => {
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))

    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'differentPass' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Returns 401 when new and repeat passwords do not match
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'New and repeated password do not match.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 4 (C1:b1, C2:b2, C3:b1, C4:b1)
  void it('[BCC Test 4 - C1:b1, C2:b2, C3:b1, C4:b1]', async () => {
    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: {},
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Calls next(Error) when authorization header is missing
    assert.equal(next.mock.calls.length, 1)
    assert.ok(next.mock.calls[0].arguments[0] instanceof Error)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 5 (C1:b1, C2:b3, C3:b1, C4:b1)
  void it('[BCC Test 5 - C1:b1, C2:b3, C3:b1, C4:b1]', async () => {
    mock.method(security.authenticatedUsers, 'get', () => undefined)

    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer unknown-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Calls next(Error) when token does not map to a logged-in user
    assert.equal(next.mock.calls.length, 1)
    assert.ok(next.mock.calls[0].arguments[0] instanceof Error)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 6 (C1:b1, C2:b1, C3:b2, C4:b1)
  void it('[BCC Test 6 - C1:b1, C2:b1, C3:b2, C4:b1]', async () => {
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))

    const req = createMockReq({
      query: { current: 'wrongPass', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Returns 401 when current password is incorrect
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Current password is not correct.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 7 (C1:b1, C2:b1, C3:b3, C4:b1)
  void it('[BCC Test 7 - C1:b1, C2:b1, C3:b3, C4:b1]', async () => {
    const updateMock = mock.fn(async () => {})
    const user = { id: 1, update: updateMock }
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))
    mock.method(UserModel, 'findByPk', async () => user as any)

    const req = createMockReq({
      query: { new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Should return 401 and not update password when current password is omitted
    assert.equal(res.statusCode, 401)
    assert.equal(updateMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 8 (C1:b1, C2:b1, C3:b1, C4:b2)
  void it('[BCC Test 8 - C1:b1, C2:b1, C3:b1, C4:b2]', async () => {
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 999, password: currentPasswordHash } } as any))
    mock.method(UserModel, 'findByPk', async () => null)

    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Returns 404 when user is not found in database
    assert.equal(res.statusCode, 404)
    assert.equal(res._body, 'User not found.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 9 (C1:b1, C2:b1, C3:b1, C4:b3)
  void it('[BCC Test 9 - C1:b1, C2:b1, C3:b1, C4:b3]', async () => {
    const dbError = new Error('Database error')
    mock.method(security.authenticatedUsers, 'get', () => ({ data: { id: 1, password: currentPasswordHash } } as any))
    mock.method(UserModel, 'findByPk', async () => { throw dbError })

    const req = createMockReq({
      query: { current: 'oldPass123', new: 'newPass123', repeat: 'newPass123' },
      headers: { authorization: 'Bearer valid-token' },
      connection: { remoteAddress: '127.0.0.1' }
    } as any)

    await changePassword()(req as any, res as any, next as any)

    // Forwards database error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})
