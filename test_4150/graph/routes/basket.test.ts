import { describe, it, before, beforeEach, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import type { Express } from 'express'
import request from 'supertest'
import { BasketModel } from '../../../models/basket'
import { retrieveBasket } from '../../../routes/basket'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'
import { createTestApp, login } from '../../helpers/setup'

/**
 * GRAPH COVERAGE
 *
 * Route under test: routes/basket.ts -> retrieveBasket()
 *
 * Control Flow Graph (CFG) analysis:
 * - Node 1: Extract the basket ID from req.params.id
 * - Node 2: Retrieve the basket with BasketModel.findOne()
 * - Node 3: Evaluate the basket access challenge
 * - Decision (Node 4): Check whether basket.Products is non-null and non-empty
 *   - Node 5 (True branch): Initialize the product loop
 *   - Node 9 (False branch): Skip product iteration
 * - Node 6: Check whether i < basket.Products.length
 *   - Node 7 (True branch): Translate the current product name
 *   - Node 9 (False branch): Finish product iteration
 * - Node 8: Increment i
 * - Node 9: Convert the query result to JSON
 * - Node 10: Send the JSON response
 * - Node 11: Pass caught exceptions to next(error)
 *
 * Edges:
 * - Normal flow: 1 -> 2 -> 3 -> 4
 * - Products condition: 4 -> 5 (true), 4 -> 9 (false)
 * - Loop: 5 -> 6, 6 -> 7 (true), 6 -> 9 (false)
 * - Loop repetition: 7 -> 8 -> 6
 * - Response: 9 -> 10
 * - Exception handling: 2 -> 11 on exception within try block
 *
 * Test Requirements:
 * - Edge Coverage (EC): Traverse both Products-condition edges, both loop-condition
 *   edges, the loop repetition edge, the response edge, and the lookup-error edge.
 */

void describe('Graph Coverage (CFG): retrieveBasket (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    res = createMockRes()
    next = createMockNext()
  })

  afterEach(() => {
    mock.restoreAll()
  })

  // Covers Edge [4 -> 5], Edge [5 -> 6], Edge [6 -> 7], Edge [7 -> 8], Edge [8 -> 6], Edge [6 -> 9]
  void it('traverses product iteration edges: translates multiple product names', async () => {
    const basket = {
      id: 1,
      Products: [
        { name: 'Apple Juice' },
        { name: 'Banana Juice' }
      ]
    }
    mock.method(BasketModel, 'findOne', async () => basket as any)

    const req = createMockReq({ params: { id: '1' } })
    ;(req as any).__ = (name: string) => `translated: ${name}`

    await retrieveBasket()(req as any, res as any, next as any)

    assert.equal(basket.Products[0].name, 'translated: Apple Juice')
    assert.equal(basket.Products[1].name, 'translated: Banana Juice')
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal((res.json.mock.calls[0].arguments[0] as any).data.Products[0].name, 'translated: Apple Juice')
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [4 -> 9]
  void it('traverses the false Products edge when the basket has no products', async () => {
    const basket = { id: 1, Products: [] }
    mock.method(BasketModel, 'findOne', async () => basket as any)

    const req = createMockReq({ params: { id: '1' } })

    await retrieveBasket()(req as any, res as any, next as any)

    assert.deepEqual(res.json.mock.calls[0].arguments[0], { status: 'success', data: basket })
    assert.equal(next.mock.calls.length, 0)
  })

  // Covers Edge [2 -> 11]
  void it('traverses the lookup exception edge and passes the error to next()', async () => {
    mock.method(BasketModel, 'findOne', async () => {
      throw new Error('Database error')
    })

    const req = createMockReq({ params: { id: '1' } })

    await retrieveBasket()(req as any, res as any, next as any)

    assert.equal(res.json.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'Database error')
  })
})

void describe('Graph Coverage (CFG): /rest/basket/:id (Integration Tests)', () => {
  let app: Express
  let authHeader: { Authorization: string, 'content-type': string }

  before(async () => {
    const result = await createTestApp()
    app = result.app
    const { token } = await login(app, { email: 'jim@juice-sh.op', password: 'ncc-1701' })
    authHeader = { Authorization: 'Bearer ' + token, 'content-type': 'application/json' }
  }, { timeout: 60000 })

  // Covers the populated Products path and product-loop edges using seeded basket 2
  void it('integration Edge [4 -> 5]: returns the seeded basket with its products', async () => {
    const res = await request(app)
      .get('/rest/basket/2')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.equal(res.body.status, 'success')
    assert.equal(res.body.data.id, 2)
    assert.equal(res.body.data.Products.length, 1)
    assert.equal(typeof res.body.data.Products[0].name, 'string')
  })

  // Covers the false Products edge when the database lookup finds no basket
  void it('integration Edge [4 -> 9]: returns null for a non-existent basket', async () => {
    const res = await request(app)
      .get('/rest/basket/4711')
      .set(authHeader)

    assert.equal(res.status, 200)
    assert.deepEqual(res.body, { status: 'success', data: null })
  })
})