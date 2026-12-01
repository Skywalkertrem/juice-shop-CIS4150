/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { describe, it, before, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { Express } from 'express'
import request from 'supertest'
import { SecurityAnswerModel } from '../../../models/securityAnswer'
import { UserModel } from '../../../models/user'
import * as security from '../../../lib/insecurity'
import { resetPassword } from '../../../routes/resetPassword'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'
import { createTestApp } from '../../helpers/setup'

/**
 * INPUT SPACE PARTITIONING (ISP) TESTING
 *
 * Route under test: routes/resetPassword.ts -> resetPassword()
 * Input Parameters: body.email, body.answer, body.new, body.repeat
 *
 * Characteristic C1: Recovery account
 * - Block b1: Existing email (Base Choice)
 * - Block b2: Unknown email
 *
 * Characteristic C2: Security answer
 * - Block b1: Correct answer (Base Choice)
 * - Block b2: Incorrect answer
 *
 * Characteristic C3: New password presence
 * - Block b1: Non-empty password (Base Choice)
 * - Block b2: Missing password
 *
 * Characteristic C4: Password confirmation
 * - Block b1: Matching passwords (Base Choice)
 * - Block b2: Mismatched passwords
 *
 * Characteristic C5: Required recovery fields
 * - Block b1: Email and answer supplied (Base Choice)
 * - Block b2: Security answer missing
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 [Base Choice]: Resets password using valid inputs
 * - Test 2 [Variant 1, C1 b2]: Rejects an unknown email
 * - Test 3 [Variant 1, C2 b2]: Rejects an incorrect answer
 * - Test 4 [Variant 1, C3 b2]: Rejects a missing new password
 * - Test 5 [Variant 1, C4 b2]: Rejects mismatched password confirmation
 * - Test 6 [Variant 1, C5 b2]: Passes an error when the answer is missing
 */

void describe('Input Space Partitioning (ISP): resetPassword (Unit Tests)', () => {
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

  // Base Choice (Blocks b1: Existing account, correct answer, and matching passwords)
  void it('[BCC Base Choice]: resets password using valid inputs', async () => {
    const user = {
      id: 2,
      update: mock.fn(async (_values: { password: string }) => ({ id: 2 }))
    }
    mock.method(SecurityAnswerModel, 'findOne', async () => ({
      UserId: 2,
      answer: security.hmac('correct-answer')
    } as any))
    mock.method(UserModel, 'findByPk', async () => user as any)
    const req = createMockReq({
      body: {
        email: 'jim@juice-sh.op',
        answer: 'correct-answer',
        new: 'new-password',
        repeat: 'new-password'
      }
    })

    await resetPassword()(req as any, res as any, next as any)

    assert.deepEqual(user.update.mock.calls[0].arguments[0], { password: 'new-password' })
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (C1 Block b2: Unknown email)
  void it('[BCC Variant 1 - C1 Block b2]: rejects an unknown email', async () => {
    mock.method(SecurityAnswerModel, 'findOne', async () => null)
    const req = createMockReq({
      body: { email: 'unknown@juice-sh.op', answer: 'correct-answer', new: 'new-password', repeat: 'new-password' }
    })

    await resetPassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'Wrong answer to security question.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (C2 Block b2: Incorrect security answer)
  void it('[BCC Variant 1 - C2 Block b2]: rejects an incorrect security answer', async () => {
    mock.method(SecurityAnswerModel, 'findOne', async () => ({
      UserId: 2,
      answer: security.hmac('correct-answer')
    } as any))
    const req = createMockReq({
      body: { email: 'jim@juice-sh.op', answer: 'wrong-answer', new: 'new-password', repeat: 'new-password' }
    })

    await resetPassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'Wrong answer to security question.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (C3 Block b2: Missing new password)
  void it('[BCC Variant 1 - C3 Block b2]: rejects a missing new password', async () => {
    const req = createMockReq({
      body: { email: 'jim@juice-sh.op', answer: 'correct-answer', repeat: 'new-password' }
    })

    await resetPassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'Password cannot be empty.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (C4 Block b2: Mismatched password confirmation)
  void it('[BCC Variant 1 - C4 Block b2]: rejects mismatched password confirmation', async () => {
    const req = createMockReq({
      body: { email: 'jim@juice-sh.op', answer: 'correct-answer', new: 'new-password', repeat: 'different-password' }
    })

    await resetPassword()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls[0].arguments[0], 'New and repeated password do not match.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (C5 Block b2: Missing security answer)
  void it('[BCC Variant 1 - C5 Block b2]: passes an error when the security answer is missing', async () => {
    const req = createMockReq({
      body: { email: 'jim@juice-sh.op', new: 'new-password', repeat: 'new-password' },
      connection: { remoteAddress: '127.0.0.1' } as any
    })

    await resetPassword()(req as any, res as any, next as any)

    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Blocked illegal activity by 127.0.0.1')
  })
})

void describe('Input Space Partitioning (ISP): /rest/user/reset-password (Integration Tests)', () => {
  let app: Express

  before(async () => {
    const result = await createTestApp()
    app = result.app
  }, { timeout: 60000 })

  // Base Choice (Blocks b1: Existing account, correct answer, and matching passwords)
  void it('[BCC Base Choice]: integration resets password using valid inputs', async () => {
    const res = await request(app)
      .post('/rest/user/reset-password')
      .send({
        email: 'jim@juice-sh.op',
        answer: 'Samuel',
        new: 'isp-test-password',
        repeat: 'isp-test-password'
      })

    assert.equal(res.status, 200)
    assert.equal(res.body.user.id, 2)
  })

  // Variant 1 (C3 Block b2: Missing new password)
  void it('[BCC Variant 1 - C3 Block b2]: integration rejects a missing new password', async () => {
    const res = await request(app)
      .post('/rest/user/reset-password')
      .send({
        email: 'jim@juice-sh.op',
        answer: 'Samuel',
        repeat: 'new-password'
      })

    assert.equal(res.status, 401)
    assert.match(res.text, /Password cannot be empty/)
  })
})
