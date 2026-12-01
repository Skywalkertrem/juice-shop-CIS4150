import { describe, it, before, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { Express } from 'express'
import request from 'supertest'
import { UserModel } from '../../../models/user'
import * as security from '../../../lib/insecurity'
import { changePassword } from '../../../routes/changePassword'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'
import { createTestApp, login } from '../../helpers/setup'

/**
 * GRAPH COVERAGE
 *
 * Route under test: routes/changePassword.ts -> changePassword()
 *
 * Control Flow Graph (CFG) analysis:
 * - Node 1: Read current, new, and repeated passwords from the query
 * - Decision (Node 2): Check whether the new password is empty or 'undefined'
 *   - Node 3 (True branch): Respond with HTTP 401
 * - Decision (Node 4): Check whether the new and repeated passwords match
 *   - Node 5 (True branch): Respond with HTTP 401
 * - Node 6: Extract the token from the Authorization header
 * - Decision (Node 7): Check whether the token is null
 *   - Node 8 (True branch): Pass an error to next()
 * - Node 9: Find the logged-in user for the token
 * - Decision (Node 10): Check whether the logged-in user exists
 *   - Node 11 (False branch): Pass an error to next()
 * - Decision (Node 12): Check whether a supplied current password is incorrect
 *   - Node 13 (True branch): Respond with HTTP 401
 * - Node 14: Find the user by ID
 * - Decision (Node 15): Check whether the user exists
 *   - Node 16 (False branch): Respond with HTTP 404
 *   - Node 17 (True branch): Update the password and evaluate the challenge
 * - Node 18: Send the JSON response
 * - Node 19: Pass caught exceptions to next()
 *
 * Edges:
 * - Input validation: 1 -> 2, 2 -> 3 (invalid), 2 -> 4 (valid), 4 -> 5 (mismatch), 4 -> 6 (match)
 * - Token validation: 6 -> 7, 7 -> 8 (missing), 7 -> 9 (present), 9 -> 10, 10 -> 11 (unknown), 10 -> 12 (known)
 * - Current password: 12 -> 13 (incorrect), 12 -> 14 (valid or not supplied)
 * - Database lookup: 14 -> 15, 15 -> 16 (not found), 15 -> 17 (found)
 * - Success: 17 -> 18
 * - Exception handling: Exceptions wihtin the try block -> 19
 *
 * Test Requirements:
 * - Edge Coverage (EC): Traverse each early-return branch, the successful update path,
 *   and the exception path.
 */

void describe('Graph Coverage (CFG): changePassword (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    res = createMockRes()
    ;(res as any).__ = (message: string) => message
    next = createMockNext()
  })

  afterEach(() => {
    mock.restoreAll()
  })

  // Covers Edge [2 -> 3]
  void it('traverses the empty-password edge', async () => {
    const req = createMockReq({ query: { new: '', repeat: '' } })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'Password cannot be empty.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [4 -> 5]
  void it('traverses the mismatched-password edge', async () => {
    const req = createMockReq({ query: { new: 'new-password', repeat: 'different-password' } })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'New and repeated password do not match.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [7 -> 8]
  void it('traverses the missing-token error edge', async () => {
    const req = createMockReq({
      query: { new: 'new-password', repeat: 'new-password' },
      connection: { remoteAddress: '127.0.0.1' } as any
    })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
  })

  // Covers Edge [10 -> 11]
  void it('traverses the unrecognized-token error edge', async () => {
    mock.method(security.authenticatedUsers, 'get', () => undefined)
    const req = createMockReq({
      query: { new: 'new-password', repeat: 'new-password' },
      headers: { authorization: 'Bearer unknown' },
      connection: { remoteAddress: '127.0.0.1' } as any
    })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
  })

  // Covers Edge [12 -> 13]
  void it('traverses the incorrect-current-password edge', async () => {
    const loggedInUser = { data: { id: 1, password: security.hash('correct-current') } }
    mock.method(security.authenticatedUsers, 'get', () => loggedInUser as any)
    const req = createMockReq({
      query: { current: 'incorrect-current', new: 'new-password', repeat: 'new-password' },
      headers: { authorization: 'Bearer token' }
    })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'Current password is not correct.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [15 -> 16]
  void it('traverses the missing-database-user edge', async () => {
    const loggedInUser = { data: { id: 1, password: security.hash('current-password') } }
    mock.method(security.authenticatedUsers, 'get', () => loggedInUser as any)
    mock.method(UserModel, 'findByPk', async () => null)
    const req = createMockReq({
      query: { current: 'current-password', new: 'new-password', repeat: 'new-password' },
      headers: { authorization: 'Bearer token' }
    })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 404)
    assert.equal(res.send.mock.calls[0].arguments[0], 'User not found.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [12 -> 14], Edge [15 -> 17], and Edge [17 -> 18]
  void it('traverses the valid-current-password and successful-update edges', async () => {
    const loggedInUser = { data: { id: 1, password: security.hash('current-password') } }
    const user = { id: 1, update: mock.fn(async (_values: { password: string }) => undefined) }
    mock.method(security.authenticatedUsers, 'get', () => loggedInUser as any)
    mock.method(UserModel, 'findByPk', async () => user as any)
    const req = createMockReq({
      query: { current: 'current-password', new: 'new-password', repeat: 'new-password' },
      headers: { authorization: 'Bearer token' }
    })

    await changePassword()(req as any, res as any, next as any)

    assert.deepEqual(user.update.mock.calls[0].arguments[0], { password: 'new-password' })
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [14 -> 19]
  void it('traverses the database exception edge and passes the error to next()', async () => {
    const loggedInUser = { data: { id: 1, password: security.hash('current-password') } }
    mock.method(security.authenticatedUsers, 'get', () => loggedInUser as any)
    mock.method(UserModel, 'findByPk', async () => {
      throw new Error('Database error')
    })
    const req = createMockReq({
      query: { current: 'current-password', new: 'new-password', repeat: 'new-password' },
      headers: { authorization: 'Bearer token' }
    })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.json.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Database error')
  })
})

void describe('Graph Coverage (CFG): /rest/user/change-password (Integration Tests)', () => {
  let app: Express
  let token: string

  before(async () => {
    const result = await createTestApp()
    app = result.app
    const authentication = await login(app, { email: 'jim@juice-sh.op', password: 'ncc-1701' })
    token = authentication.token
  }, { timeout: 60000 })

  // Covers Edge [2 -> 3] through the registered HTTP route
  void it('integration: rejects an empty new password', async () => {
    const res = await request(app)
      .get('/rest/user/change-password')
      .query({ new: '', repeat: '' })

    assert.equal(res.status, 401)
    assert.match(res.text, /Password cannot be empty/)
  })

  // Covers the valid-password and successful-update path through the registered HTTP route
  void it('integration: changes the password with a valid token and current password', async () => {
    const res = await request(app)
      .get('/rest/user/change-password')
      .set({ Authorization: 'Bearer ' + token })
      .query({ current: 'ncc-1701', new: 'graph-test-password', repeat: 'graph-test-password' })

    assert.equal(res.status, 200)
    assert.equal(res.body.user.id, 2)
  })
})
