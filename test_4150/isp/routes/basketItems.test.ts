/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { describe, it, before, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { Express } from 'express'
import request from 'supertest'
import { BasketItemModel } from '../../../models/basketitem'
import * as security from '../../../lib/insecurity'
import { addBasketItem } from '../../../routes/basketItems'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'
import { createTestApp, login } from '../../helpers/setup'

/**
 * INPUT SPACE PARTITIONING (ISP) TESTING
 *
 * Route under test: routes/basketItems.ts -> addBasketItem()
 * Input Parameter: request body BasketId
 *
 * Characteristic C1: BasketId relative to the authenticated user's basket
 * - Block b1: ID of the user's basket (Base Choice)
 * - Block b2: ID of a different basket
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 [Base Choice, b1]: Adds an item to the user's basket
 * - Test 2 [Variant 1, b2]: Rejects an item targeting a different basket
 */

void describe('Input Space Partitioning (ISP): addBasketItem (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    res = createMockRes()
    next = createMockNext()
  })

  afterEach(() => {
    mock.restoreAll()
  })

  // Base Choice (Block b1: ID of the user's basket)
  void it('[BCC Base Choice - Block b1]: adds an item to the user basket', async () => {
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 2 } as any))
    const savedItem = { ProductId: 2, BasketId: 2, quantity: 1 }
    const build = mock.method(BasketItemModel, 'build', () => ({
      save: async () => savedItem
    } as any))
    const req = createMockReq()
    ;(req as any).rawBody = '{"ProductId":2,"BasketId":2,"quantity":1}'

    await addBasketItem()(req as any, res as any, next as any)

    assert.equal(build.mock.calls.length, 1)
    assert.deepEqual(build.mock.calls[0].arguments[0], savedItem)
    assert.deepEqual(res.json.mock.calls[0].arguments[0], { status: 'success', data: savedItem })
    assert.equal(next.mock.calls.length, 0)
  })

  // Variant 1 (Block b2: ID of a different basket)
  void it('[BCC Variant 1 - Block b2]: rejects an item targeting a different basket', async () => {
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 2 } as any))
    const req = createMockReq()
    ;(req as any).rawBody = '{"ProductId":2,"BasketId":42,"quantity":1}'

    await addBasketItem()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls.length, 1)
    assert.equal(res.json.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 0)
  })
})

void describe('Input Space Partitioning (ISP): /api/BasketItems (Integration Tests)', () => {
  let app: Express
  let authHeader: { Authorization: string, 'content-type': string }

  before(async () => {
    const result = await createTestApp()
    app = result.app
    const { token } = await login(app, { email: 'jim@juice-sh.op', password: 'ncc-1701' })
    authHeader = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
  }, { timeout: 60000 })

  // Base Choice (Block b1: ID of the user's basket)
  void it('[BCC Base Choice - Block b1]: integration adds an item to the user basket', async () => {
    const res = await request(app)
      .post('/api/BasketItems')
      .set(authHeader)
      .send({ BasketId: 2, ProductId: 2, quantity: 1 })

    assert.equal(res.status, 200)
    assert.equal(res.body.status, 'success')
    assert.equal(res.body.data.BasketId, 2)
    assert.equal(res.body.data.ProductId, 2)
    assert.equal(res.body.data.quantity, 1)
  })

  // Variant 1 (Block b2: ID of a different basket)
  void it('[BCC Variant 1 - Block b2]: integration rejects a different basket ID', async () => {
    const res = await request(app)
      .post('/api/BasketItems')
      .set(authHeader)
      .send({ BasketId: 42, ProductId: 2, quantity: 1 })

    assert.equal(res.status, 401)
    assert.equal(res.text, "{'error' : 'Invalid BasketId'}")
  })
})
