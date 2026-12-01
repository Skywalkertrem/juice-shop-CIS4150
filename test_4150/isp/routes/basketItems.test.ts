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
 * Characteristic C1: req.rawBody (BasketId values)
 * - Block b1: single BasketId matching user.bid
 * - Block b2: single BasketId not matching user.bid
 * - Block b3: duplicate BasketId keys (first matches user.bid, last differs)
 * - Block b4: BasketId missing or 'undefined'
 *
 * Characteristic C2: user
 * - Block b1: user is authenticated
 * - Block b2: user is not authenticated
 *
 * Characteristic C3: BasketItemModel.save()
 * - Block b1: save succeeds
 * - Block b2: save throws database error
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 (C1:b1, C2:b1, C3:b1) (Base)
 * - Test 2 (C1:b2, C2:b1, C3:b1*) (save not reached on 401)
 * - Test 3 (C1:b3, C2:b1, C3:b1)
 * - Test 4 (C1:b4, C2:b1, C3:b1)
 * - Test 5 (C1:b1, C2:b2, C3:b1)
 * - Test 6 (C1:b1, C2:b1, C3:b2)
 */
void describe('Input Space Partitioning (ISP): addBasketItem (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
  })

  // Test 1 (C1:b1, C2:b1, C3:b1) (Base)
  void it('[BCC Test 1 - C1:b1, C2:b1, C3:b1]', async () => {
    const savedItem = { ProductId: 1, BasketId: 1, quantity: 2 }
    const buildMock = mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn(async () => savedItem)
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))

    const req = createMockReq({
      rawBody: '{"ProductId":1,"BasketId":1,"quantity":2}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Saves basket item when BasketId matches authenticated user
    assert.equal(buildMock.mock.calls.length, 1)
    assert.deepEqual(buildMock.mock.calls[0].arguments[0], savedItem)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: savedItem })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 2 (C1:b2, C2:b1, C3:b1*)
  void it('[BCC Test 2 - C1:b2, C2:b1, C3:b1*]', async () => {
    const buildMock = mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn()
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))

    const req = createMockReq({
      rawBody: '{"ProductId":1,"BasketId":2,"quantity":1}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Returns 401 when BasketId does not match user.bid
    assert.equal(res.statusCode, 401)
    assert.equal(res.send.mock.calls.length, 1)
    assert.equal(res._body, '{\'error\' : \'Invalid BasketId\'}')
    assert.equal(buildMock.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 3 (C1:b3, C2:b1, C3:b1)
  void it('[BCC Test 3 - C1:b3, C2:b1, C3:b1]', async () => {
    const savedItem = { ProductId: 1, BasketId: 2, quantity: 1 }
    const buildMock = mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn(async () => savedItem)
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))

    const req = createMockReq({
      rawBody: '{"ProductId":1,"BasketId":1,"BasketId":2,"quantity":1}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Should reject duplicate BasketId keys with 401
    assert.equal(res.statusCode, 401)
    assert.equal(buildMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 4 (C1:b4, C2:b1, C3:b1)
  void it('[BCC Test 4 - C1:b4, C2:b1, C3:b1]', async () => {
    const savedItem = { ProductId: 1, BasketId: 'undefined', quantity: 1 }
    const buildMock = mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn(async () => savedItem)
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))

    const req = createMockReq({
      rawBody: '{"ProductId":1,"BasketId":"undefined","quantity":1}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Should reject undefined BasketId with 401
    assert.equal(res.statusCode, 401)
    assert.equal(buildMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 5 (C1:b1, C2:b2, C3:b1)
  void it('[BCC Test 5 - C1:b1, C2:b2, C3:b1]', async () => {
    const savedItem = { ProductId: 1, BasketId: 1, quantity: 1 }
    const buildMock = mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn(async () => savedItem)
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => undefined)

    const req = createMockReq({
      rawBody: '{"ProductId":1,"BasketId":1,"quantity":1}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Should reject unauthenticated request with 401
    assert.equal(res.statusCode, 401)
    assert.equal(buildMock.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 6 (C1:b1, C2:b1, C3:b2)
  void it('[BCC Test 6 - C1:b1, C2:b1, C3:b2]', async () => {
    const dbError = new Error('Save failed')
    mock.method(BasketItemModel, 'build', () => ({
      save: mock.fn(async () => { throw dbError })
    }) as any)
    mock.method(security.authenticatedUsers, 'from', () => ({ bid: 1, data: { id: 1 } } as any))

    const req = createMockReq({
      rawBody: '{"ProductId":1,"BasketId":1,"quantity":1}'
    } as any)

    await addBasketItem()(req as any, res as any, next as any)

    // Forwards save error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})

/**
 *
 * Route under test: routes/basketItems.ts -> quantityCheckBeforeBasketItemAddition()
 *
 * Characteristic C1: QuantityModel.findOne()
 * - Block b1: product found with limitPerUser (limitPerUser: 5, quantity: 10)
 * - Block b2: product found without limitPerUser (limitPerUser: null, quantity: 10)
 * - Block b3: product not found (null)
 *
 * Characteristic C2: req.body.quantity
 * - Block b1: within limitPerUser and stock (2)
 * - Block b2: exceeds limitPerUser (6)
 * - Block b3: exceeds available stock (15)
 *
 * Characteristic C3: security.isDeluxe(req)
 * - Block b1: false (standard user)
 * - Block b2: true (deluxe user)
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 (C1:b1, C2:b1, C3:b1) (Base)
 * - Test 2 (C1:b2, C2:b1, C3:b1)
 * - Test 3 (C1:b3, C2:b1, C3:b1)
 * - Test 4 (C1:b1, C2:b2, C3:b1)
 * - Test 5 (C1:b2*, C2:b3, C3:b1) (C1:b1, C2:b3, C3:b1 hits limitPerUser before stock check)
 * - Test 6 (C1:b1, C2:b1, C3:b2)
 */
void describe('Input Space Partitioning (ISP): quantityCheckBeforeBasketItemAddition (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Test 1 (C1:b1, C2:b1, C3:b1) (Base)
  void it('[BCC Test 1 - C1:b1, C2:b1, C3:b1]', async () => {
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: 5, quantity: 10 }) as any)
    const req = createMockReq({ body: { ProductId: 1, quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Calls next() when quantity is within limit and stock
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments.length, 0)
    assert.equal(res.statusCode, 200)
  })

  // Test 2 (C1:b2, C2:b1, C3:b1)
  void it('[BCC Test 2 - C1:b2, C2:b1, C3:b1]', async () => {
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: null, quantity: 10 }) as any)
    const req = createMockReq({ body: { ProductId: 1, quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Calls next() when product has no limitPerUser
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments.length, 0)
  })

  // Test 3 (C1:b3, C2:b1, C3:b1)
  void it('[BCC Test 3 - C1:b3, C2:b1, C3:b1]', async () => {
    mock.method(QuantityModel, 'findOne', async () => null)
    const req = createMockReq({ body: { ProductId: 999, quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Forwards error to next() when product is not found
    assert.equal(next.mock.calls.length, 1)
    assert.ok(next.mock.calls[0].arguments[0] instanceof Error)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'No such product found!')
  })

  // Test 4 (C1:b1, C2:b2, C3:b1)
  void it('[BCC Test 4 - C1:b1, C2:b2, C3:b1]', async () => {
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: 5, quantity: 10 }) as any)
    const req = createMockReq({ body: { ProductId: 1, quantity: 6 } })
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Responds 400 when quantity exceeds limitPerUser
    assert.equal(res.statusCode, 400)
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 5 (C1:b2*, C2:b3, C3:b1)
  void it('[BCC Test 5 - C1:b2*, C2:b3, C3:b1]', async () => {
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: null, quantity: 10 }) as any)
    const req = createMockReq({ body: { ProductId: 1, quantity: 15 } })
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Responds 400 when quantity exceeds available stock
    assert.equal(res.statusCode, 400)
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 6 (C1:b1, C2:b1, C3:b2)
  void it('[BCC Test 6 - C1:b1, C2:b1, C3:b2]', async () => {
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: 5, quantity: 10 }) as any)
    const deluxeToken = security.authorize({
      data: {
        role: security.roles.deluxe,
        email: 'deluxe@juice-sh.op',
        deluxeToken: security.deluxeToken('deluxe@juice-sh.op')
      }
    })
    const req = createMockReq({
      headers: { authorization: `Bearer ${deluxeToken}` },
      body: { ProductId: 1, quantity: 2 }
    })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    quantityCheckBeforeBasketItemAddition()(req as any, res as any, next as any)
    await done

    // Calls next() for deluxe user when quantity is within limit and stock
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments.length, 0)
  })
})

/**
 *
 * Route under test: routes/basketItems.ts -> quantityCheckBeforeBasketItemUpdate()
 *
 * Characteristic C1: req.body.quantity
 * - Block b1: truthy quantity (2)
 * - Block b2: falsy / omitted quantity (undefined)
 *
 * Characteristic C2: BasketItemModel.findOne()
 * - Block b1: item found
 * - Block b2: item not found (null)
 * - Block b3: database error
 *
 * Characteristic C3: quantityCheck()
 * - Block b1: passes stock and limit check
 * - Block b2: fails (product not found)
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 (C1:b1, C2:b1, C3:b1) (Base)
 * - Test 2 (C1:b2, C2:b1*, C3:b1*)
 * - Test 3 (C1:b1, C2:b2, C3:b1*)
 * - Test 4 (C1:b1, C2:b3, C3:b1*)
 * - Test 5 (C1:b1, C2:b1, C3:b2)
 */
void describe('Input Space Partitioning (ISP): quantityCheckBeforeBasketItemUpdate (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Test 1 (C1:b1, C2:b1, C3:b1) (Base)
  void it('[BCC Test 1 - C1:b1, C2:b1, C3:b1]', async () => {
    mock.method(BasketItemModel, 'findOne', async () => ({ id: 1, ProductId: 1 }) as any)
    mock.method(QuantityModel, 'findOne', async () => ({ ProductId: 1, limitPerUser: 5, quantity: 10 }) as any)
    const req = createMockReq({ params: { id: '1' }, body: { quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)
    await done

    // Calls next() when item exists and quantity check passes
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments.length, 0)
  })

  // Test 2 (C1:b2, C2:b1*, C3:b1*)
  void it('[BCC Test 2 - C1:b2, C2:b1*, C3:b1*]', async () => {
    mock.method(BasketItemModel, 'findOne', async () => ({ id: 1, ProductId: 1 }) as any)
    const quantityFindMock = mock.method(QuantityModel, 'findOne', async () => null)
    const req = createMockReq({ params: { id: '1' }, body: {} })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)

    // Calls next() immediately when quantity is not provided
    assert.equal(quantityFindMock.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments.length, 0)
  })

  // Test 3 (C1:b1, C2:b2, C3:b1*)
  void it('[BCC Test 3 - C1:b1, C2:b2, C3:b1*]', async () => {
    mock.method(BasketItemModel, 'findOne', async () => null)
    const req = createMockReq({ params: { id: '999' }, body: { quantity: 2 } })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)

    // Forwards error to next() when basket item is not found
    assert.equal(next.mock.calls.length, 1)
    assert.ok(next.mock.calls[0].arguments[0] instanceof Error)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'No such item found!')
  })

  // Test 4 (C1:b1, C2:b3, C3:b1*)
  void it('[BCC Test 4 - C1:b1, C2:b3, C3:b1*]', async () => {
    const dbError = new Error('Database error')
    mock.method(BasketItemModel, 'findOne', async () => { throw dbError })
    const req = createMockReq({ params: { id: '1' }, body: { quantity: 2 } })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)

    // Forwards database error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
  })

  // Test 5 (C1:b1, C2:b1, C3:b2)
  void it('[BCC Test 5 - C1:b1, C2:b1, C3:b2]', async () => {
    mock.method(BasketItemModel, 'findOne', async () => ({ id: 1, ProductId: 999 }) as any)
    mock.method(QuantityModel, 'findOne', async () => null)
    const req = createMockReq({ params: { id: '1' }, body: { quantity: 2 } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    await quantityCheckBeforeBasketItemUpdate()(req as any, res as any, next as any)
    await done

    // Forwards quantityCheck error to next() when product is not found
    assert.equal(next.mock.calls.length, 1)
    assert.ok(next.mock.calls[0].arguments[0] instanceof Error)
    assert.equal((next.mock.calls[0].arguments[0] as Error).message, 'No such product found!')
  })
})
