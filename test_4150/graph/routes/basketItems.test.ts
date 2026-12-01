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
 * GRAPH COVERAGE
 *
 * Route under test: routes/basketItems.ts -> addBasketItem()
 *
 * Control Flow Graph (CFG) analysis:
 * - Node 1: Parse the raw request body and initialize the three arrays
 * - Node 2: Initialize i = 0
 * - Decision (Node 3): Check whether i < result.length
 *   - Node 4: Check whether the current key is ProductId
 *     - Node 5 (True branch): Add the value to productIds
 *   - Node 6: Check whether the current key is BasketId
 *     - Node 7 (True branch): Add the value to basketIds
 *   - Node 8: Check whether the current key is quantity
 *     - Node 9 (True branch): Add the value to quantities
 *     - Node 10 (False branch): Ignore an unrecognized key
 *   - Node 11: Increment i
 * - Node 12: Retrieve the authenticated user
 * - Decision (Node 13): Check whether the request targets a different basket
 *   - Node 14 (True branch): Respond with HTTP 401
 *   - Node 15 (False branch): Construct the basket item and evaluate the challenge
 * - Node 16: Build the BasketItemModel instance
 * - Node 17: Attempt to save the basket item
 *   - Node 18 (Success branch): Send the JSON response
 *   - Node 19 (Exception branch): Pass the error to next(error)
 *
 * Edges:
 * - Normal flow: 1 -> 2 -> 3
 * - Loop condition: 3 -> 4 (true), 3 -> 12 (false)
 * - ProductId comparison: 4 -> 5 (true), 4 -> 6 (false)
 * - BasketId comparison: 6 -> 7 (true), 6 -> 8 (false)
 * - Quantity comparison: 8 -> 9 (true), 8 -> 10 (false)
 * - Loop repetition: 5 -> 11, 7 -> 11, 9 -> 11, 10 -> 11, 11 -> 3
 * - Basket ownership: 12 -> 13, 13 -> 14 (different basket), 13 -> 15 (allowed)
 * - Save: 15 -> 16 -> 17, 17 -> 18 (success), 17 -> 19 (exception)
 *
 * Test Requirements:
 * - Edge Coverage (EC): Traverse both loop outcomes, all key-comparison outcomes,
 *   both basket-ownership outcomes, and both save outcomes.
 */

void describe('Graph Coverage (CFG): addBasketItem (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    res = createMockRes()
    next = createMockNext()
  })

  afterEach(() => {
    mock.restoreAll()
  })

  // Covers recognized and unrecognized key-comparison edges and the successful save edge
  void it('traverses key parsing edges: saves the item and ignores unknown keys', async () => {
    const req = createMockReq()
    ;(req as any).rawBody = '{"ProductId":1,"BasketId":2,"quantity":3,"UnknownKey":99}'
    const savedItem = { ProductId: 1, BasketId: 2, quantity: 3 }
    const build = mock.method(BasketItemModel, 'build', () => ({
      save: async () => savedItem
    } as any))

    await addBasketItem()(req as any, res as any, next as any)

    assert.deepEqual(build.mock.calls[0].arguments[0], savedItem)
    assert.deepEqual(res.json.mock.calls[0].arguments[0], { status: 'success', data: savedItem })
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [13 -> 14]
  void it('traverses the basket ownership rejection edge', async () => {
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1 } as any))
    const req = createMockReq()
    ;(req as any).rawBody = '{"ProductId":1,"BasketId":2,"quantity":1}'

    await addBasketItem()(req as any, res as any, next as any)

    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls.length, 1)
    assert.equal(res.json.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [17 -> 19]
  void it('traverses the save exception edge and passes the error to next()', async () => {
    mock.method(BasketItemModel, 'build', () => ({
      save: async () => {
        throw new Error('Database error')
      }
    } as any))
    const req = createMockReq()
    ;(req as any).rawBody = '{"ProductId":1,"BasketId":2,"quantity":1}'

    await addBasketItem()(req as any, res as any, next as any)

    assert.equal(res.json.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Database error')
  })
})

void describe('Graph Coverage (CFG): /api/BasketItems (Integration Tests)', () => {
  let app: Express
  let authHeader: { Authorization: string, 'content-type': string }

  before(async () => {
    const result = await createTestApp()
    app = result.app
    const { token } = await login(app, { email: 'jim@juice-sh.op', password: 'ncc-1701' })
    authHeader = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
  }, { timeout: 60000 })

  // Covers the allowed basket-ownership and successful-save path through the registered route
  void it('integration: adds a valid item to the seeded basket', async () => {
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

  // Covers the authenticated different-basket rejection through the registered route
  void it('integration: rejects an item targeting another basket', async () => {
    const res = await request(app)
      .post('/api/BasketItems')
      .set(authHeader)
      .send({ BasketId: 42, ProductId: 2, quantity: 1 })

    assert.equal(res.status, 401)
    assert.equal(res.text, "{'error' : 'Invalid BasketId'}")
  })
})