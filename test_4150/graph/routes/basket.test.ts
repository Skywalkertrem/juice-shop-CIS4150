import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { retrieveBasket } from '../../../routes/basket'
import { BasketModel } from '../../../models/basket'
import { challenges } from '../../../data/datacache'
import * as security from '../../../lib/insecurity'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'

/**
 *
 * Route under test: routes/basket.ts -> retrieveBasket()
 *
 * Edges (11 total):
 * - (1, 2), (1, 7), (2, 3), (2, 6), (2, 7), (3, 4), (4, 5), (4, 6), (5, 4), (5, 7), (6, 7)
 *
 * Coverage Criterion: Edge Coverage
 * - Test 1: Path [1, 2, 3, 4, 5, 4, 6]     -> covers (1,2), (2,3), (3,4), (4,5), (5,4), (4,6)
 * - Test 2: Path [1, 2, 6, 7]              -> covers (2,6), (6,7)
 * - Test 3: Path [1, 7]                    -> covers (1,7)
 * - Test 4: Path [1, 2, 7]                 -> covers (2,7)
 * - Test 5: Path [1, 2, 3, 4, 5, 7]        -> covers (5,7)
 */

void describe('Graph Coverage (EC): retrieveBasket (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext
  let translateMock: ReturnType<typeof mock.fn>

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    translateMock = mock.fn((name: string) => name)
    challenges.basketAccessChallenge = undefined as any
  })

  // Path [1, 2, 3, 4, 5, 4, 6]
  void it('[EC Test 1 - Path: 1 -> 2 -> 3 -> 4 -> 5 -> 4 -> 6]', async () => {
    const basket = { id: 1, Products: [{ id: 1, name: 'Apple Juice' }] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Translates product names in loop and returns basket JSON
    assert.equal(translateMock.mock.calls.length, 1)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: basket })
    assert.equal(next.mock.calls.length, 0)
  })

  // Path [1, 2, 6, 7]
  void it('[EC Test 2 - Path: 1 -> 2 -> 6 -> 7]', async () => {
    const jsonError = new Error('Serialization failed')
    const basket = { id: 1, Products: [] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    res.json = mock.fn(() => { throw jsonError })
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Skips loop when basket has no products and forwards res.json error to next()
    assert.equal(translateMock.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], jsonError)
  })

  // Path [1, 7]
  void it('[EC Test 3 - Path: 1 -> 7]', async () => {
    const dbError = new Error('Database error')
    mock.method(BasketModel, 'findOne', async () => { throw dbError })
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Forwards BasketModel.findOne error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Path [1, 2, 7]
  void it('[EC Test 4 - Path: 1 -> 2 -> 7]', async () => {
    const authError = new Error('Auth lookup failed')
    const basket = { id: 1, Products: [{ id: 1, name: 'Apple Juice' }] }
    challenges.basketAccessChallenge = { solved: false } as any
    mock.method(BasketModel, 'findOne', async () => basket as any)
    mock.method(security.authenticatedUsers, 'from', () => { throw authError })
    const req = createMockReq({ params: { id: '1' }, __: translateMock } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Forwards error thrown during solveIf/auth check to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], authError)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Path [1, 2, 3, 4, 5, 7]
  void it('[EC Test 5 - Path: 1 -> 2 -> 3 -> 4 -> 5 -> 7]', async () => {
    const translateError = new Error('Translation failed')
    const basket = { id: 1, Products: [{ id: 1, name: 'Apple Juice' }] }
    mock.method(BasketModel, 'findOne', async () => basket as any)
    const req = createMockReq({
      params: { id: '1' },
      __: mock.fn(() => { throw translateError })
    } as any)

    await retrieveBasket()(req as any, res as any, next as any)

    // Forwards error thrown by req.__ inside loop to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], translateError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})
