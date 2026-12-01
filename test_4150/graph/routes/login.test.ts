import { describe, it, beforeEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import { login } from '../../../routes/login'
import { BasketModel } from '../../../models/basket'
import * as models from '../../../models/index'
import * as security from '../../../lib/insecurity'
import { createMockReq, createMockRes, createMockNext, type MockResponse, type MockNext } from '../../helpers/express.mock'

/**
 *
 * Route under test: routes/login.ts -> login()
 *
 * Edges (11 total):
 * - (1, 2), (1, 9), (2, 3), (2, 4), (3, 9), (4, 5), (4, 6), (5, 9), (6, 7), (6, 8), (7, 8)
 *
 * Coverage Criterion: Edge Coverage
 * - Test 1: Path [1, 2, 4, 6, 7, 8] -> covers (1,2), (2,4), (4,6), (6,7), (7,8)
 * - Test 2: Path [1, 2, 3, 9]       -> covers (2,3), (3,9)
 * - Test 3: Path [1, 2, 4, 5, 9]    -> covers (4,5), (5,9)
 * - Test 4: Path [1, 9]             -> covers (1,9)
 * - Test 5: Path [1, 2, 4, 6, 8]    -> covers (6,8)
 */

void describe('Graph Coverage (EC): login (Unit Tests)', () => {
  let res: MockResponse
  let next: MockNext

  beforeEach(() => {
    mock.restoreAll()
    res = createMockRes()
    next = createMockNext()
    ;(res as any).__ = mock.fn((msg: string) => msg)
  })

  // Path [1, 2, 4, 6, 7, 8]
  void it('[EC Test 1 - Path: 1 -> 2 -> 4 -> 6 -> 7 -> 8]', async () => {
    const jsonError = new Error('Auth JSON failed')
    const user = { id: 1, email: 'user@juice-sh.op', totpSecret: '' }
    mock.method(models.sequelize, 'query', async () => user)
    mock.method(BasketModel, 'findOrCreate', async () => [{ id: 5 }, true] as any)
    mock.method(security.authenticatedUsers, 'put', () => {})
    res.json = mock.fn(() => { throw jsonError })
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    login()(req as any, res as any, next as any)
    await done

    // Logs in user, finds/creates basket, and forwards res.json error to next()
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], jsonError)
  })

  // Path [1, 2, 3, 9]
  void it('[EC Test 2 - Path: 1 -> 2 -> 3 -> 9]', async () => {
    const jsonError = new Error('2FA response failed')
    const user = { id: 1, email: 'user@juice-sh.op', totpSecret: 'SECRET2FA' }
    mock.method(models.sequelize, 'query', async () => user)
    res.json = mock.fn(() => { throw jsonError })
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    login()(req as any, res as any, next as any)
    await done

    // Sets 401 for 2FA and forwards res.json error to next()
    assert.equal(res.statusCode, 401)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], jsonError)
  })

  // Path [1, 2, 4, 5, 9]
  void it('[EC Test 3 - Path: 1 -> 2 -> 4 -> 5 -> 9]', async () => {
    const sendError = new Error('401 send failed')
    mock.method(models.sequelize, 'query', async () => null)
    res.send = mock.fn(() => { throw sendError })
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'wrong' } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    login()(req as any, res as any, next as any)
    await done

    // Sets 401 for invalid credentials and forwards res.send error to next()
    assert.equal(res.statusCode, 401)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], sendError)
  })

  // Path [1, 9]
  void it('[EC Test 4 - Path: 1 -> 9]', async () => {
    const dbError = new Error('User query failed')
    mock.method(models.sequelize, 'query', async () => { throw dbError })
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    login()(req as any, res as any, next as any)
    await done

    // Forwards user query error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
  })

  // Path [1, 2, 4, 6, 8]
  void it('[EC Test 5 - Path: 1 -> 2 -> 4 -> 6 -> 8]', async () => {
    const basketError = new Error('Basket lookup failed')
    const user = { id: 1, email: 'user@juice-sh.op', totpSecret: '' }
    mock.method(models.sequelize, 'query', async () => user)
    mock.method(BasketModel, 'findOrCreate', async () => { throw basketError })
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    login()(req as any, res as any, next as any)
    await done

    // Forwards BasketModel.findOrCreate error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], basketError)
  })
})
