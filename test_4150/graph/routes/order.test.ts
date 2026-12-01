/*
 * Copyright (c) 2014-2026 Bjoern Kimminich & the OWASP Juice Shop contributors.
 * SPDX-License-Identifier: MIT
 */

import { describe, it, afterEach, mock } from 'node:test'
import assert from 'node:assert/strict'
import fs from 'node:fs'
import { Writable } from 'node:stream'

import { placeOrder } from '../../../routes/order'
import { BasketModel } from '../../../models/basket'
import { BasketItemModel } from '../../../models/basketitem'
import { QuantityModel } from '../../../models/quantity'
import { DeliveryModel } from '../../../models/delivery'
import { WalletModel } from '../../../models/wallet'
import * as db from '../../../data/mongodb'
import { challenges } from '../../../data/datacache'
import * as security from '../../../lib/insecurity'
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
    body: {},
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
  next.mock.mockImplementation((error?: Error) => { reject(error) })
})

const waitForError = (next: MockNext) => new Promise<Error>((resolve) => {
  next.mock.mockImplementation((error: Error) => { resolve(error) })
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

interface ProductFixture {
  id: number
  name: string
  price: number
  deluxePrice: number
  BasketItem: { ProductId: number, quantity: number } | null
}

interface OrderFixtureOptions {
  products?: ProductFixture[]
  coupon?: string
  couponData?: string
  quantityRows?: Record<number, { quantity: number }>
  quantityFindError?: Error
  quantityUpdateError?: Error
  deliveryMethodId?: number
  deliveryRow?: { price: number, deluxePrice: number, eta: number } | null
  userId?: number
  paymentId?: string
  walletBalance?: number
  walletIncrementError?: Error
  orderInsertError?: Error
  basketItemDestroyError?: Error
  deluxe?: boolean
}

const createOrderFixture = ({
  products = [],
  coupon,
  couponData,
  quantityRows = {},
  quantityFindError,
  quantityUpdateError,
  deliveryMethodId,
  deliveryRow = null,
  userId,
  paymentId,
  walletBalance = 0,
  walletIncrementError,
  orderInsertError,
  basketItemDestroyError,
  deluxe = false
}: OrderFixtureOptions = {}) => {
  const basket = {
    coupon: coupon ?? null,
    Products: products,
    update: mock.fn(async () => {})
  }
  const basketFindOne = mock.method(BasketModel, 'findOne', async () => basket)
  const quantityFindOne = mock.method(QuantityModel, 'findOne', async (options: any) => {
    if (quantityFindError) throw quantityFindError
    return quantityRows[options.where.ProductId] ?? null
  })
  const quantityUpdate = mock.method(QuantityModel, 'update', async () => {
    if (quantityUpdateError) throw quantityUpdateError
    return [1]
  })
  const deliveryFindOne = mock.method(DeliveryModel, 'findOne', async () => deliveryRow)
  const walletFindOne = mock.method(WalletModel, 'findOne', async () => ({ balance: walletBalance }))
  const walletDecrement = mock.method(WalletModel, 'decrement', async () => [1])
  const walletIncrement = mock.method(WalletModel, 'increment', async () => {
    if (walletIncrementError) throw walletIncrementError
  })
  const basketItemDestroy = mock.method(BasketItemModel, 'destroy', async () => {
    if (basketItemDestroyError) throw basketItemDestroyError
    return 1
  })
  const orderInsert = mock.method(db.ordersCollection, 'insert', async () => {
    if (orderInsertError) throw orderInsertError
    return {}
  })
  const createWriteStream = mockPdfWriter()
  const { req, res, next } = createBaseContext()
  if (userId !== undefined) {
    req.body.UserId = userId
  }
  if (couponData !== undefined) {
    req.body.couponData = couponData
  }
  if (paymentId !== undefined || deliveryMethodId !== undefined) {
    req.body.orderDetails = { paymentId, deliveryMethodId }
  }
  if (deluxe) {
    const email = 'deluxe@example.com'
    mock.method(security.authenticatedUsers, 'from', () => ({ data: { email } }))
    const token = security.authorize({
      data: {
        email,
        role: security.roles.deluxe,
        deluxeToken: security.deluxeToken(email)
      }
    })
    req.headers.authorization = `Bearer ${token}`
  }
  const completed = waitForCompletion(res, next)

  return {
    basket,
    basketFindOne,
    quantityFindOne,
    quantityUpdate,
    deliveryFindOne,
    walletFindOne,
    walletDecrement,
    walletIncrement,
    basketItemDestroy,
    orderInsert,
    createWriteStream,
    req,
    res,
    next,
    completed
  }
}

const createEmptyOrderFixture = () => createOrderFixture()

const assertNoChallengesSolved = () => {
  const solvedChallenges = Object.entries(challenges)
    .filter(([, challenge]) => challenge.solved)
    .map(([key]) => key)
  assert.deepEqual(solvedChallenges, [], 'Expected no challenges to be solved')
}

const campaignValidOn = new Date('Mar 08, 2019 00:00:00 GMT+0100').getTime()
const encodeCouponData = (value: string) => Buffer.from(value).toString('base64')

interface DiscountOrderOptions {
  storedDiscount?: number
  couponData?: string
}

const createDiscountOrderFixture = ({ storedDiscount, couponData }: DiscountOrderOptions = {}) => {
  mock.timers.enable({ apis: ['Date'], now: campaignValidOn })
  return createOrderFixture({
    products: [{
      id: 1,
      name: 'Product',
      price: 10,
      deluxePrice: 20,
      BasketItem: { ProductId: 1, quantity: 2 }
    }],
    coupon: storedDiscount === undefined
      ? undefined
      : security.generateCoupon(storedDiscount, new Date(campaignValidOn)),
    couponData
  })
}

const assertDiscountOrder = (
  fixture: ReturnType<typeof createOrderFixture>,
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
  assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
}

afterEach(() => {
  try {
    assertNoChallengesSolved()
  } finally {
    mock.timers.reset()
    mock.restoreAll()
  }
})

void describe('Graph Coverage (CFG): placeOrder', () => {
  void it('[PO-TP01 | EC]: forwards basket lookup errors', async () => {
    const lookupError = new Error('Basket lookup failed')
    const basketFindOne = mock.method(BasketModel, 'findOne', async () => { throw lookupError })
    const { req, res, next } = createBaseContext()
    const errorReceived = waitForError(next)

    placeOrder()(req as any, res as any, next)
    const error = await errorReceived

    assert.equal(error, lookupError)
    assert.equal(basketFindOne.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(res.json.mock.calls.length, 0)
  })

  void it('[PO-TP02 | EC]: rejects checkout when the basket does not exist', async () => {
    const basketFindOne = mock.method(BasketModel, 'findOne', async () => null)
    const { req, res, next } = createBaseContext()
    const errorReceived = waitForError(next)

    placeOrder()(req as any, res as any, next)
    const error = await errorReceived

    assert.ok(error instanceof Error)
    assert.equal(error.message, 'Basket with id=1 does not exist.')
    assert.equal(basketFindOne.mock.calls.length, 1)
    assert.equal(next.mock.calls.length, 1)
    assert.equal(res.json.mock.calls.length, 0)
  })

  void it('[PO-TP03 | EC]: completes an empty order without optional operations', async () => {
    const {
      basket,
      basketFindOne,
      basketItemDestroy,
      orderInsert,
      createWriteStream,
      req,
      res,
      next,
      completed
    } = createEmptyOrderFixture()

    placeOrder()(req as any, res as any, next)
    await completed

    assert.equal(next.mock.calls.length, 0)
    assert.equal(basketFindOne.mock.calls.length, 1)
    assert.equal(createWriteStream.mock.calls.length, 1)
    assert.equal(orderInsert.mock.calls.length, 1)
    const order = orderInsert.mock.calls[0].arguments[0]
    assert.match(order.orderId, /^[0-9a-f]{4}-[0-9a-f]{16}$/)
    assert.equal(order.promotionalAmount, '0')
    assert.equal(order.paymentId, null)
    assert.equal(order.addressId, null)
    assert.equal(order.delivered, false)
    assert.equal(order.email, undefined)
    assert.equal(order.totalPrice, 0)
    assert.deepEqual(order.products, [])
    assert.equal(order.bonus, 0)
    assert.equal(order.deliveryPrice, 0)
    assert.equal(order.eta, '5')
    assert.deepEqual(basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.deepEqual(basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.deepEqual(res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-TP04 | EC]: completes basket cleanup when the file writer finishes', async () => {
    const {
      basket,
      basketItemDestroy,
      orderInsert,
      req,
      res,
      next,
      completed
    } = createEmptyOrderFixture()

    placeOrder()(req as any, res as any, next)
    await completed

    assert.equal(next.mock.calls.length, 0)
    assert.equal(basket.update.mock.calls.length, 1)
    assert.deepEqual(basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.equal(basketItemDestroy.mock.calls.length, 1)
    assert.deepEqual(basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.equal(res.json.mock.calls.length, 1)
    assert.equal(orderInsert.mock.calls.length, 1)
    const order = orderInsert.mock.calls[0].arguments[0]
    assert.deepEqual(res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-TP05 | EC]: processes product variants with discount, delivery, and wallet payment', async () => {
    const fixture = createOrderFixture({
      products: [
        { id: 1, name: 'Skipped Product', price: 100, deluxePrice: 100, BasketItem: null },
        {
          id: 2,
          name: 'Tracked Product',
          price: 10,
          deluxePrice: 20,
          BasketItem: { ProductId: 2, quantity: 2 }
        },
        {
          id: 3,
          name: 'Untracked Product',
          price: 5,
          deluxePrice: 10,
          BasketItem: { ProductId: 3, quantity: 1 }
        }
      ],
      quantityRows: { 2: { quantity: 5 } },
      deluxe: true,
      coupon: security.generateCoupon(10),
      deliveryMethodId: 1,
      deliveryRow: { price: 3, deluxePrice: 5, eta: 2 },
      userId: 1,
      paymentId: 'wallet',
      walletBalance: 100
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.equal(fixture.quantityFindOne.mock.calls.length, 2)
    assert.equal(fixture.quantityUpdate.mock.calls.length, 1)
    assert.deepEqual(fixture.quantityUpdate.mock.calls[0].arguments, [
      { quantity: 3 },
      { where: { ProductId: 2 } }
    ])
    assert.deepEqual(fixture.deliveryFindOne.mock.calls[0].arguments, [{ where: { id: 1 } }])
    assert.deepEqual(fixture.walletFindOne.mock.calls[0].arguments, [{ where: { UserId: 1 } }])
    assert.deepEqual(fixture.walletDecrement.mock.calls[0].arguments, [
      { balance: 50 },
      { where: { UserId: 1 } }
    ])
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: 5 },
      { where: { UserId: 1 } }
    ])

    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.promotionalAmount, '5.00')
    assert.equal(order.paymentId, 'wallet')
    assert.equal(order.totalPrice, 50)
    assert.deepEqual(order.products, [
      { quantity: 2, id: 2, name: 'Tracked Product', price: 20, total: 40, bonus: 4 },
      { quantity: 1, id: 3, name: 'Untracked Product', price: 10, total: 10, bonus: 1 }
    ])
    assert.equal(order.bonus, 5)
    assert.equal(order.deliveryPrice, 5)
    assert.equal(order.eta, '2')
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-TP06 | EC]: uses regular pricing and defaults for an unknown delivery method', async () => {
    const fixture = createOrderFixture({
      products: [{
        id: 1,
        name: 'Regular Product',
        price: 5,
        deluxePrice: 10,
        BasketItem: { ProductId: 1, quantity: 1 }
      }],
      deliveryMethodId: 99,
      deliveryRow: null,
      userId: 1,
      paymentId: 'card'
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assert.equal(fixture.next.mock.calls.length, 0)
    assert.deepEqual(fixture.quantityFindOne.mock.calls[0].arguments, [{ where: { ProductId: 1 } }])
    assert.equal(fixture.quantityUpdate.mock.calls.length, 0)
    assert.deepEqual(fixture.deliveryFindOne.mock.calls[0].arguments, [{ where: { id: 99 } }])
    assert.equal(fixture.walletFindOne.mock.calls.length, 0)
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: 1 },
      { where: { UserId: 1 } }
    ])

    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    const order = fixture.orderInsert.mock.calls[0].arguments[0]
    assert.equal(order.promotionalAmount, '0')
    assert.equal(order.paymentId, 'card')
    assert.equal(order.totalPrice, 5)
    assert.deepEqual(order.products, [
      { quantity: 1, id: 1, name: 'Regular Product', price: 5, total: 5, bonus: 1 }
    ])
    assert.equal(order.bonus, 1)
    assert.equal(order.deliveryPrice, 0)
    assert.equal(order.eta, '5')
    assert.deepEqual(fixture.res._body, { orderConfirmation: order.orderId })
  })

  void it('[PO-TP07 | EC]: forwards quantity lookup errors', async () => {
    const lookupError = new Error('Quantity lookup failed')
    const fixture = createOrderFixture({
      products: [{
        id: 1,
        name: 'Product',
        price: 5,
        deluxePrice: 10,
        BasketItem: { ProductId: 1, quantity: 1 }
      }],
      quantityFindError: lookupError
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === lookupError)

    assert.equal(fixture.quantityFindOne.mock.calls.length, 1)
    assert.equal(fixture.quantityUpdate.mock.calls.length, 0)
    assert.equal(fixture.deliveryFindOne.mock.calls.length, 0)
    assert.equal(fixture.walletIncrement.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 0)
    assert.equal(fixture.basket.update.mock.calls.length, 0)
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 0)
    assert.equal(fixture.res.json.mock.calls.length, 0)
    assert.equal(fixture.next.mock.calls.length, 1)
    assert.equal(fixture.next.mock.calls[0].arguments[0], lookupError)
  })

  void it('[PO-TP08 | EC]: forwards quantity update errors', async () => {
    const updateError = new Error('Quantity update failed')
    const fixture = createOrderFixture({
      products: [{
        id: 1,
        name: 'Product',
        price: 5,
        deluxePrice: 10,
        BasketItem: { ProductId: 1, quantity: 1 }
      }],
      quantityRows: { 1: { quantity: 5 } },
      quantityUpdateError: updateError
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === updateError)

    assert.equal(fixture.quantityFindOne.mock.calls.length, 1)
    assert.equal(fixture.quantityUpdate.mock.calls.length, 1)
    assert.equal(fixture.deliveryFindOne.mock.calls.length, 0)
    assert.equal(fixture.walletIncrement.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 0)
    assert.equal(fixture.basket.update.mock.calls.length, 0)
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 0)
    assert.equal(fixture.res.json.mock.calls.length, 0)
    assert.equal(fixture.next.mock.calls.length, 1)
    assert.equal(fixture.next.mock.calls[0].arguments[0], updateError)
  })

  void it('[PO-TP09 | EC]: rejects wallet payment when the balance is insufficient', async () => {
    const fixture = createOrderFixture({
      products: [{
        id: 1,
        name: 'Product',
        price: 5,
        deluxePrice: 10,
        BasketItem: { ProductId: 1, quantity: 1 }
      }],
      userId: 1,
      paymentId: 'wallet',
      walletBalance: 0
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(
      fixture.completed,
      (error) => error instanceof Error && error.message === 'Insufficient wallet balance.'
    )

    assert.deepEqual(fixture.walletFindOne.mock.calls[0].arguments, [{ where: { UserId: 1 } }])
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assert.equal(fixture.walletIncrement.mock.calls.length, 0)
    assert.equal(fixture.orderInsert.mock.calls.length, 0)
    assert.equal(fixture.basket.update.mock.calls.length, 0)
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 0)
    assert.equal(fixture.res.json.mock.calls.length, 0)
    assert.equal(fixture.next.mock.calls.length, 1)
    const error = fixture.next.mock.calls[0].arguments[0]
    assert.ok(error instanceof Error)
    assert.equal(error.message, 'Insufficient wallet balance.')
  })

  void it('[PO-TP10 | EC]: forwards bonus-point increment errors', async () => {
    const incrementError = new Error('Wallet increment failed')
    const fixture = createOrderFixture({
      userId: 1,
      paymentId: 'card',
      walletIncrementError: incrementError
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === incrementError)

    assert.equal(fixture.walletFindOne.mock.calls.length, 0)
    assert.equal(fixture.walletDecrement.mock.calls.length, 0)
    assert.deepEqual(fixture.walletIncrement.mock.calls[0].arguments, [
      { balance: 0 },
      { where: { UserId: 1 } }
    ])
    assert.equal(fixture.orderInsert.mock.calls.length, 0)
    assert.equal(fixture.basket.update.mock.calls.length, 0)
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 0)
    assert.equal(fixture.res.json.mock.calls.length, 0)
    assert.equal(fixture.next.mock.calls.length, 1)
    assert.equal(fixture.next.mock.calls[0].arguments[0], incrementError)
  })

  void it('[PO-TP11 | EC]: forwards order insertion errors', async () => {
    const insertError = new Error('Order insertion failed')
    const fixture = createOrderFixture({ orderInsertError: insertError })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === insertError)

    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    assert.equal(fixture.walletIncrement.mock.calls.length, 0)
    assert.equal(fixture.basket.update.mock.calls.length, 0)
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 0)
    assert.equal(fixture.res.json.mock.calls.length, 0)
    assert.equal(fixture.next.mock.calls.length, 1)
    assert.equal(fixture.next.mock.calls[0].arguments[0], insertError)
  })

  void it('[PO-TP12 | EC]: forwards basket cleanup errors from the finish listener', async () => {
    const cleanupError = new Error('Basket cleanup failed')
    const fixture = createOrderFixture({ basketItemDestroyError: cleanupError })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await assert.rejects(fixture.completed, (error) => error === cleanupError)

    assert.equal(fixture.orderInsert.mock.calls.length, 1)
    assert.equal(fixture.basket.update.mock.calls.length, 1)
    assert.deepEqual(fixture.basket.update.mock.calls[0].arguments, [{ coupon: null }])
    assert.equal(fixture.basketItemDestroy.mock.calls.length, 1)
    assert.deepEqual(fixture.basketItemDestroy.mock.calls[0].arguments, [{ where: { BasketId: '1' } }])
    assert.equal(fixture.res.json.mock.calls.length, 0)
    assert.equal(fixture.next.mock.calls.length, 1)
    assert.equal(fixture.next.mock.calls[0].arguments[0], cleanupError)
  })
})

void describe('Graph Coverage (CFG): calculateApplicableDiscount', () => {
  void it('[CD-TP01 | EC]: returns a truthy stored-coupon discount', async () => {
    const fixture = createDiscountOrderFixture({ storedDiscount: 10 })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertDiscountOrder(fixture, '2.00', 18)
  })

  void it('[CD-TP02 | EC]: returns zero without a stored discount or coupon data', async () => {
    const fixture = createDiscountOrderFixture()

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertDiscountOrder(fixture, '0', 20)
  })

  void it('[CD-TP03 | EC]: returns the discount for a valid campaign coupon', async () => {
    const fixture = createDiscountOrderFixture({
      couponData: encodeCouponData(`WMNSDY2019-${campaignValidOn}`)
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertDiscountOrder(fixture, '15.00', 5)
  })

  void it('[CD-TP04 | EC]: returns zero when the campaign coupon date does not match', async () => {
    const fixture = createDiscountOrderFixture({
      couponData: encodeCouponData(`WMNSDY2019-${campaignValidOn + 1}`)
    })

    placeOrder()(fixture.req as any, fixture.res as any, fixture.next)
    await fixture.completed

    assertDiscountOrder(fixture, '0', 20)
  })
})
