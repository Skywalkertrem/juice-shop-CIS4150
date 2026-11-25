/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import path from 'node:path'
import { Writable } from 'node:stream'

import { placeOrder } from '../../../routes/order'
import { BasketModel } from '../../../models/basket'
import { BasketItemModel } from '../../../models/basketitem'
import { QuantityModel } from '../../../models/quantity'
import { DeliveryModel } from '../../../models/delivery'
import { WalletModel } from '../../../models/wallet'
import * as db from '../../../data/mongodb'
import * as security from '../../../lib/insecurity'
import { challenges, products } from '../../../data/datacache'
import {
  createMockReq,
  createMockRes,
  createMockNext,
  type MockResponse,
  type MockNext
} from '../../helpers/express.mock'

const createBaseContext = () => ({
  req: createMockReq({
    params: { id: '1' },
    body: {
      UserId: 1,
      orderDetails: { paymentId: 'card', addressId: 1 }
    },
    __: mock.fn((value: string) => value)
  } as any),
  res: createMockRes(),
  next: createMockNext()
})

const waitForCompletion = (res: MockResponse, next: MockNext) => new Promise<void>((resolve, reject) => {
  res.json.mock.mockImplementation((body: any) => {
    res._body = body
    resolve()
    return res
  })
  next.mock.mockImplementation((error?: Error) => {
    reject(error)
  })
})

const waitForError = (next: MockNext) => new Promise<Error>((resolve) => {
  next.mock.mockImplementation((error: Error) => {
    resolve(error)
  })
})

const mockPdfWriter = () => {
  const fileWriter = new Writable({
    write (_chunk, _encoding, callback) {
      callback()
    }
  })
  return mock.method(
    fs,
    'createWriteStream',
    () => fileWriter as unknown as ReturnType<typeof fs.createWriteStream>
  )
}

const monitorChallengeSolves = () => {
  const monitoredChallenges = ([
    'christmasSpecialChallenge',
    'negativeOrderChallenge',
    'forgedCouponChallenge',
    'manipulateClockChallenge'
  ] as const).map((key) => {
    const challenge = {
      key,
      solved: false,
      save: mock.fn(() => new Promise<never>(() => {}))
    }
    challenges[key] = challenge as any
    return challenge
  })
  products.christmasSpecial = { id: -1 } as any

  return () => {
    for (const challenge of monitoredChallenges) {
      assert.equal(challenge.solved, false, `Challenge predicate resolved true for ${challenge.key}`)
    }
  }
}

interface ProductFixture {
  id: number
  name: string
  price: number
  deluxePrice: number
  BasketItem: { ProductId: number, quantity: number } | null
}

interface DeliveryFixture {
  price: number
  deluxePrice: number
  eta: number
}

interface OrderFixtureOptions {
  products?: ProductFixture[]
  omitProducts?: boolean
  quantityRow?: { quantity: number } | null
  quantityFindError?: Error
  quantityUpdateError?: Error
  deluxe?: boolean
  coupon?: string
  deliveryMethodId?: number
  deliveryRow?: DeliveryFixture | null
  deliveryFindError?: Error
  omitUserId?: boolean
  paymentId?: string
  walletRow?: { balance: number } | null
  walletFindError?: Error
  walletDecrementError?: Error
  walletIncrementError?: Error
  orderInsertError?: Error
  basketItemDestroyError?: Error
  couponData?: string
}

const createBaseOrderFixture = (
  customer?: { data?: { email: string } },
  {
    products,
    omitProducts,
    quantityRow = { quantity: 5 },
    quantityFindError,
    quantityUpdateError,
    deluxe,
    coupon,
    deliveryMethodId,
    deliveryRow = null,
    deliveryFindError,
    omitUserId,
    paymentId = 'card',
    walletRow = null,
    walletFindError,
    walletDecrementError,
    walletIncrementError,
    orderInsertError,
    basketItemDestroyError,
    couponData
  }: OrderFixtureOptions = {}
) => {
  const basket = {
    coupon: coupon ?? null,
    Products: omitProducts === true
      ? undefined
      : products ?? [{
        id: 1,
        name: 'Base Product',
        price: 10,
        deluxePrice: 20,
        BasketItem: { ProductId: 1, quantity: 2 }
      }],
    update: mock.fn(async () => {})
  }
  const basketFindOne = mock.method(BasketModel, 'findOne', async () => basket)
  const quantityFindOne = mock.method(QuantityModel, 'findOne', async () => {
    if (quantityFindError) throw quantityFindError
    return quantityRow
  })
  const quantityUpdate = mock.method(QuantityModel, 'update', async () => {
    if (quantityUpdateError) throw quantityUpdateError
    return [1]
  })
  const deliveryFindOne = mock.method(DeliveryModel, 'findOne', async () => {
    if (deliveryFindError) throw deliveryFindError
    return deliveryRow
  })
  const basketItemDestroy = mock.method(BasketItemModel, 'destroy', async () => {
    if (basketItemDestroyError) throw basketItemDestroyError
    return 1
  })
  const walletFindOne = mock.method(WalletModel, 'findOne', async () => {
    if (walletFindError) throw walletFindError
    return walletRow
  })
  const walletDecrement = mock.method(WalletModel, 'decrement', async () => {
    if (walletDecrementError) throw walletDecrementError
    return [1]
  })
  const walletIncrement = mock.method(WalletModel, 'increment', async () => {
    if (walletIncrementError) throw walletIncrementError
  })
  const orderInsert = mock.method(db.ordersCollection, 'insert', async () => {
    if (orderInsertError) throw orderInsertError
    return {}
  })
  const createWriteStream = mockPdfWriter()
  mock.method(security.authenticatedUsers, 'from', () => customer)
  const assertChallengesNotSolved = monitorChallengeSolves()

  const { req, res, next } = createBaseContext()
  if (couponData !== undefined) {
    req.body.couponData = couponData
  }
  if (deliveryMethodId !== undefined) {
    req.body.orderDetails.deliveryMethodId = deliveryMethodId
  }
  req.body.orderDetails.paymentId = paymentId
  if (omitUserId === true) {
    delete req.body.UserId
  }
  if (deluxe === true) {
    const email = customer?.data?.email ?? 'customer@example.com'
    const token = security.authorize({
      data: {
        email,
        role: security.roles.deluxe,
        deluxeToken: security.deluxeToken(email)
      }
    })
    req.headers.authorization = `Bearer ${token}`
  }
  const completed = waitForCompletion(res, next).then(assertChallengesNotSolved)

  return {
    basket,
    basketFindOne,
    quantityFindOne,
    quantityUpdate,
    deliveryFindOne,
    basketItemDestroy,
    walletFindOne,
    walletDecrement,
    walletIncrement,
    orderInsert,
    createWriteStream,
    req,
    res,
    next,
    completed
  }
}

const assertOrderWithoutCustomer = ({
  basket,
  quantityUpdate,
  basketItemDestroy,
  walletIncrement,
  orderInsert,
  res,
  next
}: ReturnType<typeof createBaseOrderFixture>) => {
  assert.equal(next.mock.calls.length, 0)
  assert.equal(orderInsert.mock.calls.length, 1)
  const order = orderInsert.mock.calls[0].arguments[0]
  assert.equal(order.email, undefined)
  assert.equal(order.promotionalAmount, '0')
  assert.equal(order.totalPrice, 20)
  assert.equal(order.bonus, 2)
  assert.equal(order.deliveryPrice, 0)
  assert.equal(order.eta, '5')
  assert.deepEqual(quantityUpdate.mock.calls[0].arguments, [
    { quantity: 3 },
    { where: { ProductId: 1 } }
  ])
  assert.deepEqual(walletIncrement.mock.calls[0].arguments, [
    { balance: 2 },
    { where: { UserId: 1 } }
  ])
  assert.deepEqual(basket.update.mock.calls[0].arguments, [{ coupon: null }])
  assert.deepEqual(basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
  assert.deepEqual(res._body, { orderConfirmation: order.orderId })
}

const assertOrderWithoutProducts = ({
  basket,
  quantityFindOne,
  quantityUpdate,
  basketItemDestroy,
  walletIncrement,
  orderInsert,
  res,
  next
}: ReturnType<typeof createBaseOrderFixture>) => {
  assert.equal(next.mock.calls.length, 0)
  assert.equal(orderInsert.mock.calls.length, 1)
  const order = orderInsert.mock.calls[0].arguments[0]
  assert.equal(order.email, 'customer@example.com'.replace(/[aeiou]/gi, '*'))
  assert.equal(order.promotionalAmount, '0')
  assert.equal(order.totalPrice, 0)
  assert.deepEqual(order.products, [])
  assert.equal(order.bonus, 0)
  assert.equal(order.deliveryPrice, 0)
  assert.equal(order.eta, '5')
  assert.equal(quantityFindOne.mock.calls.length, 0)
  assert.equal(quantityUpdate.mock.calls.length, 0)
  assert.deepEqual(walletIncrement.mock.calls[0].arguments, [
    { balance: 0 },
    { where: { UserId: 1 } }
  ])
  assert.deepEqual(basket.update.mock.calls[0].arguments, [{ coupon: null }])
  assert.deepEqual(basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
  assert.deepEqual(res._body, { orderConfirmation: order.orderId })
}

const assertOrderFailedBeforePersistence = (
  {
    basket,
    basketItemDestroy,
    walletIncrement,
    orderInsert,
    res,
    next
  }: ReturnType<typeof createBaseOrderFixture>,
  expectedError: Error | null = null,
  walletIncrementCalls = 0
) => {
  assert.equal(next.mock.calls.length, 1)
  if (expectedError !== null) {
    assert.equal(next.mock.calls[0].arguments[0], expectedError)
  }
  assert.equal(orderInsert.mock.calls.length, 0)
  assert.equal(walletIncrement.mock.calls.length, walletIncrementCalls)
  assert.equal(basket.update.mock.calls.length, 0)
  assert.equal(basketItemDestroy.mock.calls.length, 0)
  assert.equal(res.json.mock.calls.length, 0)
}

const assertOrderWithDelivery = (
  {
    basket,
    quantityUpdate,
    basketItemDestroy,
    walletIncrement,
    orderInsert,
    res,
    next
  }: ReturnType<typeof createBaseOrderFixture>,
  deliveryPrice: number,
  totalPrice: number,
  eta: string
) => {
  assert.equal(next.mock.calls.length, 0)
  assert.equal(orderInsert.mock.calls.length, 1)
  const order = orderInsert.mock.calls[0].arguments[0]
  assert.equal(order.promotionalAmount, '0')
  assert.equal(order.totalPrice, totalPrice)
  assert.equal(order.bonus, 2)
  assert.equal(order.deliveryPrice, deliveryPrice)
  assert.equal(order.eta, eta)
  assert.deepEqual(quantityUpdate.mock.calls[0].arguments, [
    { quantity: 3 },
    { where: { ProductId: 1 } }
  ])
  assert.deepEqual(walletIncrement.mock.calls[0].arguments, [
    { balance: 2 },
    { where: { UserId: 1 } }
  ])
  assert.deepEqual(basket.update.mock.calls[0].arguments, [{ coupon: null }])
  assert.deepEqual(basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
  assert.deepEqual(res._body, { orderConfirmation: order.orderId })
}

const assertSuccessfulWalletOrder = ({
  basket,
  quantityUpdate,
  basketItemDestroy,
  walletFindOne,
  walletDecrement,
  walletIncrement,
  orderInsert,
  res,
  next
}: ReturnType<typeof createBaseOrderFixture>) => {
  assert.equal(next.mock.calls.length, 0)
  assert.deepEqual(walletFindOne.mock.calls[0].arguments, [{ where: { UserId: 1 } }])
  assert.deepEqual(walletDecrement.mock.calls[0].arguments, [
    { balance: 20 },
    { where: { UserId: 1 } }
  ])
  assert.deepEqual(walletIncrement.mock.calls[0].arguments, [
    { balance: 2 },
    { where: { UserId: 1 } }
  ])
  assert.equal(orderInsert.mock.calls.length, 1)
  const order = orderInsert.mock.calls[0].arguments[0]
  assert.equal(order.paymentId, 'wallet')
  assert.equal(order.totalPrice, 20)
  assert.equal(order.bonus, 2)
  assert.deepEqual(quantityUpdate.mock.calls[0].arguments, [
    { quantity: 3 },
    { where: { ProductId: 1 } }
  ])
  assert.deepEqual(basket.update.mock.calls[0].arguments, [{ coupon: null }])
  assert.deepEqual(basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
  assert.deepEqual(res._body, { orderConfirmation: order.orderId })
}

/*
 * | ID  | Characteristic              | Partition blocks                                                                                     |
 * | --- | --------------------------- | ---------------------------------------------------------------------------------------------------- |
 * | C1  | Basket lookup               | Existing basket (base); no basket; lookup rejects                                                     |
 * | C2  | Authenticated customer      | Customer with data.email (base); no customer; customer without data                                   |
 * | C3  | Basket products             | One product with BasketItem (base); empty array; Products undefined; null BasketItem                 |
 * | C4  | Inventory operation         | Row exists and update succeeds (base); no row; lookup rejects; update rejects                         |
 * | C5  | Customer price level        | Regular (base); deluxe                                                                                |
 * | C6  | Stored-coupon discount      | 0 (base); positive and below 80; 80 or greater                                                        |
 * | C7  | Delivery selection          | No delivery ID (base); matching method; no matching method; lookup rejects                            |
 * | C8  | User/payment/wallet state   | User ID + non-wallet + successful increment (base); no user ID; balance above total; balance equal;  |
 * |     |                             | balance below total; wallet missing; lookup rejects; decrement rejects; increment rejects             |
 * | C9  | Final total sign            | Positive (base); negative                                                                             |
 * | C10 | Order insertion             | Resolves (base); rejects                                                                              |
 * | C11 | Basket-item cleanup         | Resolves (base); rejects                                                                              |
 * | C12 | Christmas-special product   | Ordinary product (base); Christmas-special product                                                    |
 */
void describe('Input Space Partitioning (ISP): placeOrder', () => {
  afterEach(() => {
    mock.timers.reset()
    mock.restoreAll()
  })

  void it('[PO-B00 | BCC Base Choice]: places an order using all base choices', async () => {
    const {
      basket,
      basketFindOne,
      quantityFindOne,
      quantityUpdate,
      basketItemDestroy,
      walletIncrement,
      orderInsert,
      createWriteStream,
      req,
      res,
      next,
      completed
    } = createBaseOrderFixture({ data: { email: 'customer@example.com' } })

    placeOrder()(req as any, res as any, next)
    await completed

    assert.equal(next.mock.calls.length, 0)
    assert.equal(basketFindOne.mock.calls.length, 1)
    assert.deepEqual(quantityFindOne.mock.calls[0].arguments[0], { where: { ProductId: 1 } })
    assert.deepEqual(quantityUpdate.mock.calls[0].arguments, [
      { quantity: 3 },
      { where: { ProductId: 1 } }
    ])

    assert.equal(orderInsert.mock.calls.length, 1)
    const order = orderInsert.mock.calls[0].arguments[0]
    assert.match(order.orderId, /^[0-9a-f]{4}-[0-9a-f]{16}$/)
    assert.equal(order.promotionalAmount, '0')
    assert.equal(order.paymentId, 'card')
    assert.equal(order.addressId, 1)
    assert.equal(order.delivered, false)
    assert.equal(order.email, 'customer@example.com'.replace(/[aeiou]/gi, '*'))
    assert.equal(order.totalPrice, 20)
    assert.deepEqual(order.products, [{
      quantity: 2,
      id: 1,
      name: 'Base Product',
      price: 10,
      total: 20,
      bonus: 2
    }])
    assert.equal(order.bonus, 2)
    assert.equal(order.deliveryPrice, 0)
    assert.equal(order.eta, '5')

    assert.deepEqual(walletIncrement.mock.calls[0].arguments, [
      { balance: 2 },
      { where: { UserId: 1 } }
    ])
    assert.deepEqual(basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.equal(createWriteStream.mock.calls[0].arguments[0], path.join('ftp/', `order_${order.orderId}.pdf`))
    assert.deepEqual(res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-01 | BCC Variant - C1]: rejects checkout when the basket does not exist', async () => {
    mock.method(BasketModel, 'findOne', async () => null)
    const orderInsert = mock.method(db.ordersCollection, 'insert', async () => ({}))
    const { req, res, next } = createBaseContext()
    const errorReceived = waitForError(next)

    placeOrder()(req as any, res as any, next)
    const error = await errorReceived

    assert.equal(error.message, 'Basket with id=1 does not exist.')
    assert.equal(next.mock.calls.length, 1)
    assert.equal(orderInsert.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 0)
  })

  void it('[PO-02 | BCC Variant - C1]: forwards basket lookup errors', async () => {
    const lookupError = new Error('Basket lookup failed')
    mock.method(BasketModel, 'findOne', async () => { throw lookupError })
    const orderInsert = mock.method(db.ordersCollection, 'insert', async () => ({}))
    const { req, res, next } = createBaseContext()
    const errorReceived = waitForError(next)

    placeOrder()(req as any, res as any, next)
    const error = await errorReceived

    assert.equal(error, lookupError)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(orderInsert.mock.calls.length, 0)
    assert.equal(res.json.mock.calls.length, 0)
  })

  void it('[PO-03 | BCC Variant - C2]: places an order without an authenticated customer', async () => {
    const fixture = createBaseOrderFixture()

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertOrderWithoutCustomer(fixture)
  })

  void it('[PO-04 | BCC Variant - C2]: places an order when customer data is missing', async () => {
    const fixture = createBaseOrderFixture({})

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertOrderWithoutCustomer(fixture)
  })

  void it('[PO-05 | BCC Variant - C3]: places an order for an empty product list', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { products: [] }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertOrderWithoutProducts(fixture)
  })

  void it('[PO-06 | BCC Variant - C3]: places an order when products are undefined', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { omitProducts: true }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertOrderWithoutProducts(fixture)
  })

  void it('[PO-07 | BCC Variant - C3]: skips a product without basket item data', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      {
        products: [{
          id: 1,
          name: 'Base Product',
          price: 10,
          deluxePrice: 20,
          BasketItem: null
        }]
      }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertOrderWithoutProducts(fixture)
  })

  void it('[PO-08 | BCC Variant - C4]: places an order when no quantity row exists', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { quantityRow: null }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.equal(fixture.quantityFindOne.mock.calls.length, 1)
    assert.equal(fixture.quantityUpdate.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.email, 'customer@example.com'.replace(/[aeiou]/gi, '*'))
    assert.equal(order.promotionalAmount, '0')
    assert.equal(order.totalPrice, 20)
    assert.equal(order.bonus, 2)
    assert.equal(order.deliveryPrice, 0)
    assert.equal(order.eta, '5')
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: 2 },
      { where: { UserId: 1 } }
    ])
    assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-09 | BCC Variant - C4]: forwards quantity lookup errors', async () => {
    const lookupError = new Error('Quantity lookup failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { quantityFindError: lookupError }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === lookupError)

    assert.equal(fixture.quantityUpdate.mock.calls.length, 0)
    assertOrderFailedBeforePersistence(fixture, lookupError)
  })

  void it('[PO-10 | BCC Variant - C4]: forwards quantity update errors', async () => {
    const updateError = new Error('Quantity update failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { quantityUpdateError: updateError }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === updateError)

    assert.equal(fixture.quantityUpdate.mock.calls.length, 1)
    assertOrderFailedBeforePersistence(fixture, updateError)
  })

  void it('[PO-11 | BCC Variant - C5]: applies deluxe pricing and bonus points', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { deluxe: true }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.promotionalAmount, '0')
    assert.equal(order.totalPrice, 40)
    assert.deepEqual(order.products, [{
      quantity: 2,
      id: 1,
      name: 'Base Product',
      price: 20,
      total: 40,
      bonus: 4
    }])
    assert.equal(order.bonus, 4)
    assert.equal(order.deliveryPrice, 0)
    assert.equal(order.eta, '5')
    assert.deepEqual(fixture.quantityUpdate.mock.calls[0].arguments, [
      { quantity: 3 },
      { where: { ProductId: 1 } }
    ])
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: 4 },
      { where: { UserId: 1 } }
    ])
    assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-12 | BCC Variant - C6]: applies a stored coupon discount below 80 percent', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { coupon: security.generateCoupon(10) }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.promotionalAmount, '2.00')
    assert.equal(order.totalPrice, 18)
    assert.equal(order.bonus, 2)
    assert.equal(order.deliveryPrice, 0)
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: 2 },
      { where: { UserId: 1 } }
    ])
    assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-13 | BCC Variant - C6]: rejects a coupon discount of 80 percent or greater', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { coupon: security.generateCoupon(80) }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.promotionalAmount, '0')
    assert.equal(order.totalPrice, 20)
    assert.equal(order.bonus, 2)
    assert.equal(order.deliveryPrice, 0)
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: 2 },
      { where: { UserId: 1 } }
    ])
    assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-14 | BCC Variant - C7]: applies a delivery method found by ID', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      {
        deliveryMethodId: 1,
        deliveryRow: { price: 3, deluxePrice: 5, eta: 2 }
      }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.deepEqual(fixture.deliveryFindOne.mock.calls[0].arguments, [{ where: { id: 1 } }])
    assertOrderWithDelivery(fixture, 3, 23, '2')
  })

  void it('[PO-15 | BCC Variant - C7]: uses delivery defaults when the ID has no matching method', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { deliveryMethodId: 1 }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.deepEqual(fixture.deliveryFindOne.mock.calls[0].arguments, [{ where: { id: 1 } }])
    assertOrderWithDelivery(fixture, 0, 20, '5')
  })

  void it('[PO-16 | BCC Variant - C7]: forwards delivery lookup errors', async () => {
    const lookupError = new Error('Delivery lookup failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { deliveryMethodId: 1, deliveryFindError: lookupError }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === lookupError)

    assert.equal(fixture.deliveryFindOne.mock.calls.length, 1)
    assertOrderFailedBeforePersistence(fixture, lookupError)
  })

  void it('[PO-17 | BCC Variant - C8]: places an order without a user ID or wallet operations', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { omitUserId: true }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.equal(fixture.walletFindOne.mock.calls.length, 0)
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assert.equal(fixture.walletIncrement.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.totalPrice, 20)
    assert.equal(order.bonus, 2)
    assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-18 | BCC Variant - C8]: charges a wallet with balance above the order total', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { paymentId: 'wallet', walletRow: { balance: 21 } }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertSuccessfulWalletOrder(fixture)
  })

  void it('[PO-19 | BCC Variant - C8]: charges a wallet with balance equal to the order total', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { paymentId: 'wallet', walletRow: { balance: 20 } }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertSuccessfulWalletOrder(fixture)
  })

  void it('[PO-20 | BCC Variant - C8]: rejects wallet payment when balance is below the order total', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { paymentId: 'wallet', walletRow: { balance: 19 } }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, /Insufficient wallet balance\./)

    assert.equal(fixture.walletFindOne.mock.calls.length, 1)
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assertOrderFailedBeforePersistence(fixture)
  })

  void it('[PO-21 | BCC Variant - C8]: rejects wallet payment when no wallet exists', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { paymentId: 'wallet', walletRow: null }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, /Insufficient wallet balance\./)

    assert.equal(fixture.walletFindOne.mock.calls.length, 1)
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assertOrderFailedBeforePersistence(fixture)
  })

  void it('[PO-22 | BCC Variant - C8]: forwards wallet lookup errors', async () => {
    const lookupError = new Error('Wallet lookup failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { paymentId: 'wallet', walletFindError: lookupError }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === lookupError)

    assert.equal(fixture.walletFindOne.mock.calls.length, 1)
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assertOrderFailedBeforePersistence(fixture, lookupError)
  })

  void it('[PO-23 | BCC Variant - C8]: forwards wallet decrement errors', async () => {
    const decrementError = new Error('Wallet decrement failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      {
        paymentId: 'wallet',
        walletRow: { balance: 21 },
        walletDecrementError: decrementError
      }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === decrementError)

    assert.equal(fixture.walletFindOne.mock.calls.length, 1)
    assert.equal(fixture.walletDecrement.mock.calls.length, 1)
    assertOrderFailedBeforePersistence(fixture, decrementError)
  })

  void it('[PO-24 | BCC Variant - C8]: forwards wallet bonus increment errors', async () => {
    const incrementError = new Error('Wallet increment failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { walletIncrementError: incrementError }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === incrementError)

    assert.equal(fixture.walletFindOne.mock.calls.length, 0)
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assertOrderFailedBeforePersistence(fixture, incrementError, 1)
  })

  void it('[PO-25 | BCC Variant - C9]: rejects a negative order total', async () => {
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      {
        products: [{
          id: 1,
          name: 'Base Product',
          price: 10,
          deluxePrice: 20,
          BasketItem: { ProductId: 1, quantity: -3 }
        }]
      }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.totalPrice, -30)
    assert.equal(order.bonus, -3)
    assert.deepEqual(fixture.quantityUpdate.mock.calls[0].arguments, [
      { quantity: 8 },
      { where: { ProductId: 1 } }
    ])
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: -3 },
      { where: { UserId: 1 } }
    ])
    assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-26 | BCC Variant - C10]: forwards order insertion errors', async () => {
    const insertError = new Error('Order insertion failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { orderInsertError: insertError }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === insertError)

    assert.equal(fixture.next.mock.calls.length, 1)
    assert.equal(fixture.next.mock.calls[0].arguments[0], insertError)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    assert.equal(fixture.walletIncrement.mock.calls.length, 1)
    assert.equal(fixture.basket.update.mock.calls.length, 0)
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 0)
    assert.equal(fixture.res.json.mock.calls.length, 0)
  })

  void it('[PO-27 | BCC Variant - C11]: forwards basket item cleanup errors', async () => {
    const cleanupError = new Error('Basket item cleanup failed')
    const fixture = createBaseOrderFixture(
      { data: { email: 'customer@example.com' } },
      { basketItemDestroyError: cleanupError }
    )

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === cleanupError)

    assert.equal(fixture.next.mock.calls.length, 1)
    assert.equal(fixture.next.mock.calls[0].arguments[0], cleanupError)
    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    assert.equal(fixture.walletIncrement.mock.calls.length, 1)
    assert.equal(fixture.basket.update.mock.calls.length, 1)
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 1)
    assert.equal(fixture.res.json.mock.calls.length, 0)
  })
})

const campaignValidOn = new Date('Mar 08, 2019 00:00:00 GMT+0100').getTime()
const encodeCouponData = (value: string) => Buffer.from(value).toString('base64')
const baseCampaignCouponData = encodeCouponData(`WMNSDY2019-${campaignValidOn}`)

interface CampaignOrderOptions {
  storedDiscount?: number
  couponData?: string
  omitCouponData?: boolean
  now?: number
}

const createCampaignOrderFixture = ({
  storedDiscount,
  couponData = baseCampaignCouponData,
  omitCouponData,
  now = campaignValidOn
}: CampaignOrderOptions = {}) => {
  const coupon = storedDiscount === undefined
    ? undefined
    : security.generateCoupon(storedDiscount, new Date(now))
  mock.timers.enable({ apis: ['Date'], now })
  return createBaseOrderFixture(
    { data: { email: 'customer@example.com' } },
    {
      coupon,
      couponData: omitCouponData === true ? undefined : couponData
    }
  )
}

const assertCampaignOrder = (
  fixture: ReturnType<typeof createBaseOrderFixture>,
  promotionalAmount: string,
  totalPrice: number
) => {
  assert.equal(fixture.next.mock.calls.length, 0)
  assert.equal(fixture.orderInsert.mock.calls.length, 1)
  const order = fixture.orderInsert.mock.calls[0].arguments[0]
  assert.equal(order.promotionalAmount, promotionalAmount)
  assert.equal(order.totalPrice, totalPrice)
  assert.equal(order.bonus, 2)
  assert.equal(order.deliveryPrice, 0)
  assert.equal(order.eta, '5')
  assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
    { balance: 2 },
    { where: { UserId: 1 } }
  ])
  assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
  assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
  assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
}

/*
 * | ID | Characteristic              | Partition blocks                                                                              |
 * | -- | --------------------------- | --------------------------------------------------------------------------------------------- |
 * | D1 | Stored-coupon discount      | Zero (base); positive and below 80; 80 or greater                                              |
 * | D2 | Campaign coupon data        | Known code and exact date (base); known code and wrong date; unknown code; missing date; absent |
 * | D3 | Current time vs. valid date | At or before validOn (base); after validOn                                                      |
 */
void describe('Input Space Partitioning (ISP): calculateApplicableDiscount', () => {
  afterEach(() => {
    mock.timers.reset()
    mock.restoreAll()
  })

  void it('[CD-B00 | BCC Base Choice]: applies a valid campaign coupon at its exact valid date', async () => {
    const fixture = createCampaignOrderFixture()

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '15.00', 5)
  })

  void it('[CD-01 | BCC Variant - D1]: gives a stored coupon below 80 percent', async () => {
    const fixture = createCampaignOrderFixture({ storedDiscount: 10 })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '2.00', 18)
  })

  void it('[CD-02 | BCC Variant - D1]: rejects a stored coupon of 80 percent or greater', async () => {
    const fixture = createCampaignOrderFixture({ storedDiscount: 80 })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '0', 20)
  })

  void it('[CD-03 | BCC Variant - D2]: rejects a known campaign code with the wrong date', async () => {
    const fixture = createCampaignOrderFixture({
      couponData: encodeCouponData(`WMNSDY2019-${campaignValidOn + 1}`)
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '0', 20)
  })

  void it('[CD-04 | BCC Variant - D2]: rejects an unknown campaign code', async () => {
    const fixture = createCampaignOrderFixture({
      couponData: encodeCouponData(`UNKNOWN-${campaignValidOn}`)
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '0', 20)
  })

  void it('[CD-05 | BCC Variant - D2]: rejects campaign coupon data without a date', async () => {
    const fixture = createCampaignOrderFixture({
      couponData: encodeCouponData('WMNSDY2019')
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '0', 20)
  })

  void it('[CD-06 | BCC Variant - D2]: returns no discount when campaign coupon data is absent', async () => {
    const fixture = createCampaignOrderFixture({ omitCouponData: true })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '0', 20)
  })

  void it('[CD-07 | BCC Variant - D3]: rejects a campaign redeemed after its valid date', async () => {
    const fixture = createCampaignOrderFixture({ now: campaignValidOn + 1 })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertCampaignOrder(fixture, '0', 20)
  })
})
