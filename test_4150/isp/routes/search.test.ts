import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { searchProducts } from '../../../routes/search'
import * as models from '../../../models/index'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'

/**
 *
 * Route under test: routes/search.ts -> searchProducts()
 *
 * Characteristic C1: req.query.q
 * - Block b1: standard search string ('apple')
 * - Block b2: missing or 'undefined'
 * - Block b3: string longer than 200 characters
 *
 * Characteristic C2: models.sequelize.query()
 * - Block b1: returns 1 or more products without alternateImages string
 * - Block b2: returns 1 or more products with alternateImages JSON string
 * - Block b3: returns 0 products ([])
 * - Block b4: database error (with parent error)
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 (C1:b1, C2:b1) (Base)
 * - Test 2 (C1:b2, C2:b1)
 * - Test 3 (C1:b3, C2:b1)
 * - Test 4 (C1:b1, C2:b2)
 * - Test 5 (C1:b1, C2:b3)
 * - Test 6 (C1:b1, C2:b4)
 */

void describe('Input Space Partitioning (ISP): searchProducts (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext
  let translateMock: ReturnType<typeof mock.fn>

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    translateMock = mock.fn((text: string) => text)
  })

  // Test 1 (C1:b1, C2:b1) (Base)
  void it('[BCC Test 1 - C1:b1, C2:b1]', async () => {
    const products = [{ id: 1, name: 'Apple Juice', description: 'Fresh apple juice' }]
    const queryMock = mock.method(models.sequelize, 'query', async () => [products] as any)
    const req = createMockReq({ query: { q: 'apple' }, __: translateMock } as any)
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    searchProducts()(req as any, res as any, next as any)
    await done

    // Queries with search term, translates product fields, and returns products
    assert.ok((queryMock.mock.calls[0].arguments[0] as string).includes("'%apple%'"))
    assert.equal(translateMock.mock.calls.length, 2)
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: products })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 2 (C1:b2, C2:b1)
  void it('[BCC Test 2 - C1:b2, C2:b1]', async () => {
    const products = [{ id: 1, name: 'Apple Juice', description: 'Fresh apple juice' }]
    const queryMock = mock.method(models.sequelize, 'query', async () => [products] as any)
    const req = createMockReq({ query: { q: 'undefined' }, __: translateMock } as any)
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    searchProducts()(req as any, res as any, next as any)
    await done

    // Treats 'undefined' query as empty string and returns products
    assert.ok((queryMock.mock.calls[0].arguments[0] as string).includes("'%%'"))
    assert.equal(res.json.mock.calls.length, 1)
    assert.deepEqual(res._body, { status: 'success', data: products })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 3 (C1:b3, C2:b1)
  void it('[BCC Test 3 - C1:b3, C2:b1]', async () => {
    const longQuery = 'a'.repeat(250)
    const products = [{ id: 1, name: 'Apple Juice', description: 'Fresh apple juice' }]
    const queryMock = mock.method(models.sequelize, 'query', async () => [products] as any)
    const req = createMockReq({ query: { q: longQuery }, __: translateMock } as any)
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    searchProducts()(req as any, res as any, next as any)
    await done

    // Truncates search criteria to 200 characters in SQL query
    assert.ok((queryMock.mock.calls[0].arguments[0] as string).includes(`'%${'a'.repeat(200)}%'`))
    assert.equal((queryMock.mock.calls[0].arguments[0] as string).includes('a'.repeat(201)), false)
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 4 (C1:b1, C2:b2)
  void it('[BCC Test 4 - C1:b1, C2:b2]', async () => {
    const products = [{
      id: 1,
      name: 'Apple Juice',
      description: 'Fresh apple juice',
      alternateImages: '["img1.jpg","img2.jpg"]'
    }]
    mock.method(models.sequelize, 'query', async () => [products] as any)
    const req = createMockReq({ query: { q: 'apple' }, __: translateMock } as any)
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    searchProducts()(req as any, res as any, next as any)
    await done

    // Parses alternateImages JSON string into an array
    assert.deepEqual(res._body.data[0].alternateImages, ['img1.jpg', 'img2.jpg'])
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 5 (C1:b1, C2:b3)
  void it('[BCC Test 5 - C1:b1, C2:b3]', async () => {
    mock.method(models.sequelize, 'query', async () => [[]] as any)
    const req = createMockReq({ query: { q: 'nonexistent' }, __: translateMock } as any)
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    searchProducts()(req as any, res as any, next as any)
    await done

    // Returns empty data array without calling translation when no products match
    assert.equal(translateMock.mock.calls.length, 0)
    assert.deepEqual(res._body, { status: 'success', data: [] })
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 6 (C1:b1, C2:b4)
  void it('[BCC Test 6 - C1:b1, C2:b4]', async () => {
    const parentError = new Error('SQLite syntax error')
    const queryError = Object.assign(new Error('Sequelize error'), { parent: parentError })
    mock.method(models.sequelize, 'query', async () => { throw queryError })
    const req = createMockReq({ query: { q: 'apple' }, __: translateMock } as any)
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    searchProducts()(req as any, res as any, next as any)
    await done

    // Forwards error.parent to next() on database query failure
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], parentError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})
