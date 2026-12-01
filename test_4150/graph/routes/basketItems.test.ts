import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import {
  addBasketItem,
  quantityCheckBeforeBasketItemAddition,
  quantityCheckBeforeBasketItemUpdate
} from '../../../routes/basketItems'
import { BasketItemModel } from '../../../models/basketitem'
import { QuantityModel } from '../../../models/quantity'
import * as security from '../../../lib/insecurity'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'

/**
 *
 * Route under test: routes/basketItems.ts -> addBasketItem()
 *
 * Edges (17 total):
 * - (1, 2), (2, 3), (2, 9), (3, 4), (3, 5), (4, 2), (5, 6), (5, 7), (6, 2),
 *   (7, 8), (7, 2), (8, 2), (9, 10), (9, 11), (11, 12), (11, 13), (12, 13)
 *
 * Coverage Criterion: Edge Coverage
 * - Test 1: Path [1, 2, 3, 4, 2, 3, 5, 6, 2, 3, 5, 7, 8, 2, 3, 5, 7, 2, 9, 11, 12, 13]
 *     -> covers (1,2), (2,3), (3,4), (4,2), (3,5), (5,6), (6,2), (5,7), (7,8), (8,2), (7,2), (2,9), (9,11), (11,12), (12,13)
 * - Test 2: Path [1, 2, 3, 5, 6, 2, 9, 10] -> covers (9,10)
 * - Test 3: Path [1, 2, 9, 11, 13]        -> covers (11,13)
 */
void describe('Graph Coverage (EC): addBasketItem (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
  })

  // Path [1, 2, 3, 4, 2, 3, 5, 6, 2, 3, 5, 7, 8, 2, 3, 5, 7, 2, 9, 11, 12, 13]
  void it('[EC Test 1 - Path: 1 -> 2 -> 3 -> 4 -> 2 -> 3 -> 5 -> 6 -> 2 -> 3 -> 5 -> 7 -> 8 -> 2 -> 3 -> 5 -> 7 -> 2 -> 9 -> 11 -> 12 -> 13]', async () => {
    const jsonError = new Error('JSON serialization failed')
    const savedItem = { ProductId: 1, BasketId: 1, quantity: 2 }
    mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn(async () => savedItem)
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    res.json = mock.fn(() => { throw jsonError })
    const req = createMockReq({
      rawBody: '{"ProductId":1,"BasketId":1,"quantity":2,"extra":"ignored"}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Traverses all loop key branches, saves item, and forwards res.json error to next()
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], jsonError)
  })

  // Path [1, 2, 3, 5, 6, 2, 9, 10]
  void it('[EC Test 2 - Path: 1 -> 2 -> 3 -> 5 -> 6 -> 2 -> 9 -> 10]', async () => {
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))
    const req = createMockReq({
      rawBody: '{"BasketId":2}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Returns 401 when BasketId does not match user.bid
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, '{\'error\' : \'Invalid BasketId\'}')
    assert.equal(next.mock.calls.length, 0)
  })

  // Path [1, 2, 9, 11, 13]
  void it('[EC Test 3 - Path: 1 -> 2 -> 9 -> 11 -> 13]', async () => {
    const saveError = new Error('Save failed')
    mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn(async () => { throw saveError })
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => undefined)
    const req = createMockReq({ rawBody: '{}' } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Forwards save() error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], saveError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})

/**
 *
 * Route under test: routes/basketItems.ts -> quantityCheckBeforeBasketItemAddition()
 *
 * Edges (12 total):
 * - (1, 2), (1, 9), (2, 3), (2, 4), (3, 9), (4, 5), (4, 8), (4, 9), (5, 6), (5, 7), (7, 9), (8, 9)
 *
 * Coverage Criterion: Edge Coverage
 * - Test 1: Path [1, 2, 4, 5, 6]    -> covers (1,2), (2,4), (4,5), (5,6)
 * - Test 2: Path [1, 2, 4, 5, 7, 9] -> covers (5,7), (7,9)
 * - Test 3: Path [1, 2, 4, 8, 9]    -> covers (4,8), (8,9)
 * - Test 4: Path [1, 2, 3, 9]       -> covers (2,3), (3,9)
 * - Test 5: Path [1, 9]             -> covers (1,9)
 * - Test 6: Path [1, 2, 4, 9]       -> covers (4,9)
 */
void describe('Graph Coverage (EC): quantityCheckBeforeBasketItemAddition (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Path [1, 2, 4, 5, 6]
  void it('[EC Test 1 - Path: 1 -> 2 -> 4 -> 5 -> 6]', async () => {
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: 5, quantity: 10 }) as any)
    const req = createMockReq({ body: { ProductId: 1, quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Calls next() when within limit and stock
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments.length, 0)
  })

  // Path [1, 2, 4, 5, 7, 9]
  void it('[EC Test 2 - Path: 1 -> 2 -> 4 -> 5 -> 7 -> 9]', async () => {
    const jsonError = new Error('Out of stock response failed')
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: null, quantity: 5 }) as any)
    res.json = mock.fn(() => { throw jsonError })
    const req = createMockReq({ body: { ProductId: 1, quantity: 10 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Sets 400 on out-of-stock and forwards res.json error to next()
    assert.equal(res.statusCode, 400)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], jsonError)
  })

  // Path [1, 2, 4, 8, 9]
  void it('[EC Test 3 - Path: 1 -> 2 -> 4 -> 8 -> 9]', async () => {
    const jsonError = new Error('Limit response failed')
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: 5, quantity: 10 }) as any)
    res.json = mock.fn(() => { throw jsonError })
    const req = createMockReq({ body: { ProductId: 1, quantity: 6 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Sets 400 on limit-exceeded and forwards res.json error to next()
    assert.equal(res.statusCode, 400)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], jsonError)
  })

  // Path [1, 2, 3, 9]
  void it('[EC Test 4 - Path: 1 -> 2 -> 3 -> 9]', async () => {
    mock.method(QuantityModel, 'findOne', async () => null)
    const req = createMockReq({ body: { ProductId: 999, quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Forwards 'No such product found!' error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'No such product found!')
  })

  // Path [1, 9]
  void it('[EC Test 5 - Path: 1 -> 9]', async () => {
    const dbError = new Error('Quantity lookup failed')
    mock.method(QuantityModel, 'findOne', async () => { throw dbError })
    const req = createMockReq({ body: { ProductId: 1, quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Forwards QuantityModel.findOne error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
  })

  // Path [1, 2, 4, 9]
  void it('[EC Test 6 - Path: 1 -> 2 -> 4 -> 9]', async () => {
    const authError = new Error('Header access failed')
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: 5, quantity: 10 }) as any)
    const req = createMockReq({ body: { ProductId: 1, quantity: 6 } })
    Object.defineProperty(req, 'headers', {
      get () { throw authError }
    })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Forwards error thrown during isDeluxe check to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], authError)
  })
})

/**
 *
 * Route under test: routes/basketItems.ts -> quantityCheckBeforeBasketItemUpdate()
 *
 * Edges (9 total):
 * - (1, 2), (1, 7), (2, 3), (2, 6), (2, 7), (3, 4), (3, 5), (4, 7), (5, 7)
 *
 * Coverage Criterion: Edge Coverage
 * - Test 1: Path [1, 2, 3, 5, 7] -> covers (1,2), (2,3), (3,5), (5,7)
 * - Test 2: Path [1, 2, 6]       -> covers (2,6)
 * - Test 3: Path [1, 2, 3, 4, 7] -> covers (3,4), (4,7)
 * - Test 4: Path [1, 7]          -> covers (1,7)
 * - Test 5: Path [1, 2, 7]       -> covers (2,7)
 */
void describe('Graph Coverage (EC): quantityCheckBeforeBasketItemUpdate (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Path [1, 2, 3, 5, 7]
  void it('[EC Test 1 - Path: 1 -> 2 -> 3 -> 5 -> 7]', async () => {
    mock.method(BasketItemModel, 'findOne', async () => ({ id: 1, ProductId: 999 }) as any)
    mock.method(QuantityModel, 'findOne', async () => null)
    const req = createMockReq({ params: { id: '1' }, body: { quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)
    await done

    // Delegates to quantityCheck and forwards its error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'No such product found!')
  })

  // Path [1, 2, 6]
  void it('[EC Test 2 - Path: 1 -> 2 -> 6]', async () => {
    mock.method(BasketItemModel, 'findOne', async () => ({ id: 1, ProductId: 1 }) as any)
    const req = createMockReq({ params: { id: '1' }, body: {} })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)

    // Calls next() directly when quantity is omitted
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments.length, 0)
  })

  // Path [1, 2, 3, 4, 7]
  void it('[EC Test 3 - Path: 1 -> 2 -> 3 -> 4 -> 7]', async () => {
    mock.method(BasketItemModel, 'findOne', async () => null)
    const req = createMockReq({ params: { id: '999' }, body: { quantity: 2 } })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)

    // Throws 'No such item found!' and forwards to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'No such item found!')
  })

  // Path [1, 7]
  void it('[EC Test 4 - Path: 1 -> 7]', async () => {
    const dbError = new Error('BasketItem lookup failed')
    mock.method(BasketItemModel, 'findOne', async () => { throw dbError })
    const req = createMockReq({ params: { id: '1' }, body: { quantity: 2 } })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)

    // Forwards BasketItemModel.findOne error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
  })

  // Path [1, 2, 7]
  void it('[EC Test 5 - Path: 1 -> 2 -> 7]', async () => {
    const authError = new Error('Auth lookup failed')
    mock.method(BasketItemModel, 'findOne', async () => ({ id: 1, ProductId: 1 }) as any)
    mock.method(security.authenticatedUsers, 'from', () => { throw authError })
    const req = createMockReq({ params: { id: '1' }, body: { quantity: 2 } })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)

    // Forwards error thrown during authenticatedUsers.from to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], authError)
  })
})
