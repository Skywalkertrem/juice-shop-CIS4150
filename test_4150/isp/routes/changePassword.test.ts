/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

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
 * INPUT SPACE PARTITIONING (ISP) TESTING
 *
 * Route under test: routes/changePassword.ts -> changePassword()
 * Input Parameters: query.current, query.new, query.repeat, Authorization header
 *
 * Characteristic C1: New password presence
 * - Block b1: Non-empty new password (Base Choice)
 * - Block b2: Missing new password
 *
 * Characteristic C2: New password confirmation
 * - Block b1: Matching passwords (Base Choice)
 * - Block b2: Mismatched passwords
 *
 * Characteristic C3: Authorization token
 * - Block b1: Recognized token (Base Choice)
 * - Block b2: Missing token
 * - Block b3: Unrecognized token
 *
 * Characteristic C4: Current password
 * - Block b1: Correct current password (Base Choice)
 * - Block b2: Incorrect current password
 * - Block b3: Not supplied
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 [Base Choice]: Changes password with valid inputs
 * - Test 2 [Variant 1, C1 b2]: Rejects missing new password
 * - Test 3 [Variant 1, C2 b2]: Rejects mismatched confirmation
 * - Test 4 [Variant 1, C3 b2]: Passes an error for missing token
 * - Test 5 [Variant 2, C3 b3]: Passes an error for unrecognized token
 * - Test 6 [Variant 1, C4 b2]: Rejects incorrect current password
 * - Test 7 [Variant 2, C4 b3]: Changes password when current password is omitted
 */

void describe('Input Space Partitioning (ISP): changePassword (Unit Tests)', () => {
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

  // Base Choice (Blocks b1: Valid new password, matching confirmation, recognized token, correct current password)
  void it('[BCC Base Choice]: changes password with valid inputs', async () => {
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

  // Variant 1 (C1 Block b2: Missing new password)
  void it('[BCC Variant 1 - C1 Block b2]: rejects a missing new password', async () => {
    const req = createMockReq({ query: { repeat: 'new-password' } })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'Password cannot be empty.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (C2 Block b2: Mismatched confirmation)
  void it('[BCC Variant 1 - C2 Block b2]: rejects mismatched password confirmation', async () => {
    const req = createMockReq({ query: { new: 'new-password', repeat: 'different-password' } })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'New and repeated password do not match.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (C3 Block b2: Missing token)
  void it('[BCC Variant 1 - C3 Block b2]: passes an error for a missing token', async () => {
    const req = createMockReq({
      query: { new: 'new-password', repeat: 'new-password' },
      connection: { remoteAddress: '127.0.0.1' } as any
    })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
  })

  // Variant 2 (C3 Block b3: Unrecognized token)
  void it('[BCC Variant 2 - C3 Block b3]: passes an error for an unrecognized token', async () => {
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

  // Variant 1 (C4 Block b2: Incorrect current password)
  void it('[BCC Variant 1 - C4 Block b2]: rejects an incorrect current password', async () => {
    const loggedInUser = { data: { id: 1, password: security.hash('current-password') } }
    mock.method(security.authenticatedUsers, 'get', () => loggedInUser as any)
    const req = createMockReq({
      query: { current: 'incorrect-password', new: 'new-password', repeat: 'new-password' },
      headers: { authorization: 'Bearer token' }
    })

    await changePassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'Current password is not correct.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 2 (C4 Block b3: Current password not supplied)
  void it('[BCC Variant 2 - C4 Block b3]: changes password when current password is omitted', async () => {
    const loggedInUser = { data: { id: 1, password: security.hash('current-password') } }
    const user = { id: 1, update: mock.fn(async (_values: { password: string }) => undefined) }
    mock.method(security.authenticatedUsers, 'get', () => loggedInUser as any)
    mock.method(UserModel, 'findByPk', async () => user as any)
    const req = createMockReq({
      query: { new: 'new-password', repeat: 'new-password' },
      headers: { authorization: 'Bearer token' }
    })

    await changePassword()(req as any, res as any, next as any)

    assert.deepEqual(user.update.mock.calls[0].arguments[0], { password: 'new-password' })
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 0)
  })
})

void describe('Input Space Partitioning (ISP): /rest/user/change-password (Integration Tests)', () => {
  let app: Express
  let token: string

  before(async () => {
    const result = await createTestApp()
    app = result.app
    const authentication = await login(app, { email: 'jim@juice-sh.op', password: 'ncc-1701' })
    token = authentication.token
  }, { timeout: 60000 })

  // Base Choice (Blocks b1: Valid password values and recognized token)
  void it('[BCC Base Choice]: integration changes password with valid inputs', async () => {
    const res = await request(app)
      .get('/rest/user/change-password')
      .set({ Authorization: 'Bearer ' + token })
      .query({ current: 'ncc-1701', new: 'isp-test-password', repeat: 'isp-test-password' })

    assert.equal(res.status, 200)
    assert.equal(res.body.user.id, 2)
  })

  // Variant 1 (C1 Block b2: Missing new password)
  void it('[BCC Variant 1 - C1 Block b2]: integration rejects a missing new password', async () => {
    const res = await request(app)
      .get('/rest/user/change-password')
      .query({ repeat: 'new-password' })

    assert.equal(res.status, 401)
    assert.match(res.text, /Password cannot be empty/)
  })
})
