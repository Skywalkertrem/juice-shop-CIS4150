/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { describe, it, before, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { Express } from 'express'
import request from 'supertest'
import { BasketModel } from '../../../models/basket'
import { retrieveBasket } from '../../../routes/basket'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'
import { createTestApp, login } from '../../helpers/setup'

/**
 * INPUT SPACE PARTITIONING (ISP) TESTING
 *
 * Route under test: routes/basket.ts -> retrieveBasket()
 * Input Parameter: path id
 *
 * Characteristic C1: Format and existence of basket ID
 * - Block b1: Numeric ID of an existing basket (Base Choice)
 * - Block b2: Numeric ID of a non-existing basket
 * - Block b3: Non-numeric ID
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 [Base Choice, b1]: Existing basket ID -> basket data
 * - Test 2 [Variant 1, b2]: Unknown numeric ID -> null
 * - Test 3 [Variant 2, b3]: Non-numeric ID -> null
 */

void describe('Input Space Partitioning (ISP): retrieveBasket (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    res = createMockRes()
    next = createMockNext()
  })

  afterEach(() => {
    mock.restoreAll()
  })

  // Base Choice (Block b1: Existing numeric basket ID)
  void it('[BCC Base Choice - Block b1]: returns an existing basket', async () => {
    const basket = { id: 1, Products: [] }
    const findOne = mock.method(BasketModel, 'findOne', async () => basket as any)
    const req = createMockReq({ params: { id: '1' } })

    await retrieveBasket()(req as any, res as any, next as any)

    assert.equal(findOne.mock.calls.length, 1)
    assert.equal((findOne.mock.calls[0].arguments[0] as any).where.id, '1')
    assert.deepEqual(res.json.mock.calls[0].arguments[0], { status: 'success', data: basket })
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (Block b2: Unknown numeric basket ID)
  void it('[BCC Variant 1 - Block b2]: returns null for an unknown numeric basket ID', async () => {
    const findOne = mock.method(BasketModel, 'findOne', async () => null)
    const req = createMockReq({ params: { id: '4711' } })

    await retrieveBasket()(req as any, res as any, next as any)

    assert.equal(findOne.mock.calls.length, 1)
    assert.equal((findOne.mock.calls[0].arguments[0] as any).where.id, '4711')
    assert.deepEqual(res.json.mock.calls[0].arguments[0], { status: 'success', data: null })
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 2 (Block b3: Non-numeric basket ID)
  void it('[BCC Variant 2 - Block b3]: returns null for a non-numeric basket ID', async () => {
    const findOne = mock.method(BasketModel, 'findOne', async () => null)
    const req = createMockReq({ params: { id: 'not-a-number' } })

    await retrieveBasket()(req as any, res as any, next as any)

    assert.equal(findOne.mock.calls.length, 1)
    assert.equal((findOne.mock.calls[0].arguments[0] as any).where.id, 'not-a-number')
    assert.deepEqual(res.json.mock.calls[0].arguments[0], { status: 'success', data: null })
    assert.equal(next.mock.calls.length, 0)
  })
})

void describe('Input Space Partitioning (ISP): /rest/basket/:id (Integration Tests)', () => {
  let app: Express
  let authHeader: { Authorization: string, 'content-type': string }

  before(async () => {
    const result = await createTestApp()
    app = result.app
    const { token } = await login(app, { email: 'jim@juice-sh.op', password: 'ncc-1701' })
    authHeader = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
  }, { timeout: 60000 })

  // Base Choice (Block b1: Existing numeric basket ID)
  void it('[BCC Base Choice - Block b1]: integration returns an existing basket with its products', async () => {
    const res = await request(app)
      .get('/rest/basket/2')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.data.id, 2)
    assert.ok(res.body.data.Products.length > 0)
  })
})
