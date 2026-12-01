import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { retrieveBasket } from '../../../routes/basket'
import { BasketModel } from '../../../models/basket'
import * as security from '../../../lib/insecurity'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'

/**
 *
 * Route under test: routes/basket.ts -> retrieveBasket()
 *
 * Characteristic C1: req.params.id
 * - Block b1: valid numeric string
 * - Block b2: invalid string
 * - Block b3: null
 *
 * Characteristic C2: user
 * - Block b1: user is authenticated and user.bid is equal to req.params.id
 * - Block b2: user is authenticated and user.bid is not equal to req.params.id
 * - Block b3: user is authenticated and user.bid is null
 * - Block b4: user is not authenticated
 *
 * Characteristic C3: basket
 * - Block b1: basket is found with 1 or more products
 * - Block b2: basket is found with 0 products
 * - Block b3: basket is not found
 * - Block b4: database error
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 (C1:b1, C2:b1, C3:b1) (Base)
 * - Test 2 (C1:b2, C2:b2*, C3:b3*) (C1:b2, C2:b1, C3:b1) is not feasible - changing to closest feaible case
 * - Test 3 (C1:b3, C2:b2*, C3:b3*) (C1:b3, C2:b1, C3:b1) is not feasible - changing to closest feaible case
 * - Test 4 (C1:b1, C2:b2, C3:b1)
 * - Test 5 (C1:b1, C2:b3, C3:b1)
 * - Test 6 (C1:b1, C2:b4, C3:b1)
 * - Test 7 (C1:b1, C2:b1, C3:b2)
 * - Test 8 (C1:b1, C2:b1, C3:b3)
 * - Test 9 (C1:b1, C2:b1, C3:b4)
 */

void describe('Input Space Partitioning (ISP): retrieveBasket (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext
  let translateMock: ReturnType<typeof mock.fn>

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    translateMock = mock.fn((name: string) => name)
  })

  // Test 1 (C1:b1, C2:b1, C3:b1) (Base)
  void it('[BCC Test 1 - C1:b1, C2:b1, C3:b1]', async () => {
    const basket = { id: 1, Products: [{ id: 1, name: 'Apple Juice' }] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Returns basket with translated products when authenticated user owns basket
    assert.equal(translateMock.mock.calls.length, 1)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: basket })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 2 (C1:b2, C2:b2*, C3:b3*)
  void it('[BCC Test 2 - C1:b2, C2:b2*, C3:b3*]', async () => {
    mock.method(BasketModel, 'findOne', async () => null)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: 'invalid' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Returns null data for invalid string id
    assert.equal(translateMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: null })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 3 (C1:b3, C2:b2*, C3:b3*)
  void it('[BCC Test 3 - C1:b3, C2:b2*, C3:b3*]', async () => {
    mock.method(BasketModel, 'findOne', async () => null)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: null as any }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Returns null data when id is null
    assert.equal(translateMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: null })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 4 (C1:b1, C2:b2, C3:b1)
  void it('[BCC Test 4 - C1:b1, C2:b2, C3:b1]', async () => {
    const basket = { id: 1, Products: [{ id: 1, name: 'Apple Juice' }] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 2, data: { id: 2 } } as any))
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Should deny access when authenticated user bid differs from req.params.id
    assert.equal(res.statusCode, 403)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 5 (C1:b1, C2:b3, C3:b1)
  void it('[BCC Test 5 - C1:b1, C2:b3, C3:b1]', async () => {
    const basket = { id: 1, Products: [{ id: 1, name: 'Apple Juice' }] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: null, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Should deny access when authenticated user bid is null
    assert.equal(res.statusCode, 403)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 6 (C1:b1, C2:b4, C3:b1)
  void it('[BCC Test 6 - C1:b1, C2:b4, C3:b1]', async () => {
    const basket = { id: 1, Products: [{ id: 1, name: 'Apple Juice' }] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    mock.method(security.authenticatedUsers, 'from', () => undefined)
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Should return 401 when user is not authenticated
    assert.equal(res.statusCode, 401)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 7 (C1:b1, C2:b1, C3:b2)
  void it('[BCC Test 7 - C1:b1, C2:b1, C3:b2]', async () => {
    const basket = { id: 1, Products: [] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Returns basket without translating when basket has 0 products
    assert.equal(translateMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: basket })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 8 (C1:b1, C2:b1, C3:b3)
  void it('[BCC Test 8 - C1:b1, C2:b1, C3:b3]', async () => {
    mock.method(BasketModel, 'findOne', async () => null)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Returns null data when basket is not found
    assert.equal(translateMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: null })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 9 (C1:b1, C2:b1, C3:b4)
  void it('[BCC Test 9 - C1:b1, C2:b1, C3:b4]', async () => {
    const dbError = new Error('Database error')
    mock.method(BasketModel, 'findOne', async () => { throw dbError })
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Forwards database error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})
