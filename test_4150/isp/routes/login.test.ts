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
 * Characteristic C1: req.body.email / req.body.password
 * - Block b1: valid non-empty email and password
 * - Block b2: missing or empty email and password
 *
 * Characteristic C2: models.sequelize.query() (user lookup)
 * - Block b1: user found with totpSecret: '' (2FA disabled)
 * - Block b2: user found with non-empty totpSecret (2FA enabled)
 * - Block b3: user not found (null)
 * - Block b4: database error
 *
 * Characteristic C3: BasketModel.findOrCreate()
 * - Block b1: basket found or created
 * - Block b2: database error
 *
 * Coverage Criterion: Base Choice Coverage (BCC)
 * - Test 1 (C1:b1, C2:b1, C3:b1) (Base)
 * - Test 2 (C1:b2, C2:b3*, C3:b1*) (empty credentials do not match a user)
 * - Test 3 (C1:b1, C2:b2, C3:b1*) (BasketModel not reached when 2FA is required)
 * - Test 4 (C1:b1, C2:b3, C3:b1*)
 * - Test 5 (C1:b1, C2:b4, C3:b1*)
 * - Test 6 (C1:b1, C2:b1, C3:b2)
 */

void describe('Input Space Partitioning (ISP): login (Unit Tests)', () => {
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
    const user = { id: 1, email: 'user@juice-sh.op', totpSecret: '' }
    mock.method(models.sequelize, 'query', async () => user)
    mock.method(BasketModel, 'findOrCreate', async () => [{ id: 5 }, true] as any)
    const putMock = mock.method(security.authenticatedUsers, 'put', () => {})
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    login()(req as any, res as any, next as any)
    await done

    // Returns authentication token, bid, and umail when credentials are valid and 2FA is disabled
    assert.equal(putMock.mock.calls.length, 1)
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(res._body.authentication.bid, 5)
    assert.equal(res._body.authentication.umail, 'user@juice-sh.op')
    assert.equal(typeof res._body.authentication.token, 'string')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 2 (C1:b2, C2:b3*, C3:b1*)
  void it('[BCC Test 2 - C1:b2, C2:b3*, C3:b1*]', async () => {
    mock.method(models.sequelize, 'query', async () => null)
    const req = createMockReq({ body: {} })
    const done = new Promise<void>((resolve) => {
      res.send = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    login()(req as any, res as any, next as any)
    await done

    // Returns 401 when email and password are missing
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Invalid email or password.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 3 (C1:b1, C2:b2, C3:b1*)
  void it('[BCC Test 3 - C1:b1, C2:b2, C3:b1*]', async () => {
    const user = { id: 1, email: 'user@juice-sh.op', totpSecret: 'SECRET2FA' }
    mock.method(models.sequelize, 'query', async () => user)
    const basketMock = mock.method(BasketModel, 'findOrCreate', async () => [{ id: 5 }, true] as any)
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      res.json = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    login()(req as any, res as any, next as any)
    await done

    // Returns 401 totp_token_required with tmpToken when 2FA is enabled
    assert.equal(res.statusCode, 401)
    assert.equal(res._body.status, 'totp_token_required')
    assert.equal(typeof res._body.data.tmpToken, 'string')
    assert.equal(basketMock.mock.calls.length, 0)
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 4 (C1:b1, C2:b3, C3:b1*)
  void it('[BCC Test 4 - C1:b1, C2:b3, C3:b1*]', async () => {
    mock.method(models.sequelize, 'query', async () => null)
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'wrongpassword' } })
    const done = new Promise<void>((resolve) => {
      res.send = mock.fn((body: any) => {
        res._body = body
        resolve()
        return res
      })
    })

    login()(req as any, res as any, next as any)
    await done

    // Returns 401 when user is not found
    assert.equal(res.statusCode, 401)
    assert.equal(res._body, 'Invalid email or password.')
    assert.equal(next.mock.calls.length, 0)
  })

  // Test 5 (C1:b1, C2:b4, C3:b1*)
  void it('[BCC Test 5 - C1:b1, C2:b4, C3:b1*]', async () => {
    const dbError = new Error('Query failed')
    mock.method(models.sequelize, 'query', async () => { throw dbError })
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    login()(req as any, res as any, next as any)
    await done

    // Forwards user query database error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })

  // Test 6 (C1:b1, C2:b1, C3:b2)
  void it('[BCC Test 6 - C1:b1, C2:b1, C3:b2]', async () => {
    const user = { id: 1, email: 'user@juice-sh.op', totpSecret: '' }
    const dbError = new Error('Basket query failed')
    mock.method(models.sequelize, 'query', async () => user)
    mock.method(BasketModel, 'findOrCreate', async () => { throw dbError })
    const req = createMockReq({ body: { email: 'user@juice-sh.op', password: 'password123' } })
    const done = new Promise<void>((resolve) => {
      next = mock.fn(() => resolve()) as unknown as MockNext
    })

    login()(req as any, res as any, next as any)
    await done

    // Forwards BasketModel database error to next()
    assert.equal(next.mock.calls.length, 1)
    assert.equal(next.mock.calls[0].arguments[0], dbError)
    assert.equal(res.json.mock.calls.length, 0)
  })
})
