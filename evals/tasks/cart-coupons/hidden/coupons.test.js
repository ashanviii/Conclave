import test from 'node:test';
import assert from 'node:assert/strict';
import { addItem, applyCoupon, createCart } from '../src/cart.js';
import { priceCart } from '../src/pricing.js';
import { formatReceipt } from '../src/receipt.js';

const cart = (items, coupons = []) => {
  const c = createCart();
  for (const [sku, qty] of items) addItem(c, sku, qty);
  for (const code of coupons) applyCoupon(c, code);
  return c;
};

test('no coupons: totals unchanged, new fields empty', () => {
  const t = priceCart(cart([['coffee', 1], ['wine', 1]]));
  assert.equal(t.subtotalCents, 3149);
  assert.equal(t.taxCents, 435);
  assert.equal(t.totalCents, 3584);
  assert.deepEqual(t.discounts, []);
  assert.equal(t.discountCents, 0);
});
test('BREAD2 then SAVE10 per line, tax on discounted lines', () => {
  const t = priceCart(cart([['bread', 3], ['coffee', 1], ['wine', 1]], ['bread2', 'Save10']));
  assert.deepEqual(t.discounts, [{ code: 'BREAD2', cents: 325 }, { code: 'SAVE10', cents: 195 }]);
  assert.equal(t.discountCents, 520);
  assert.equal(t.taxCents, 428);
  assert.equal(t.totalCents, 4032);
});
test('line order of coupons does not depend on the order they were added', () => {
  const t = priceCart(cart([['bread', 3], ['coffee', 1], ['wine', 1]], ['SAVE10', 'BREAD2']));
  assert.deepEqual(t.discounts, [{ code: 'SAVE10', cents: 195 }, { code: 'BREAD2', cents: 325 }]);
  assert.equal(t.totalCents, 4032);
});
test('FIVEOFF after tax, only from $20', () => {
  const t = priceCart(cart([['coffee', 2]], ['fiveoff']));
  assert.equal(t.taxCents, 130);
  assert.equal(t.totalCents, 2228);
  const small = priceCart(cart([['apple', 4]], ['FIVEOFF']));
  assert.deepEqual(small.discounts, [{ code: 'FIVEOFF', cents: 0 }]);
  assert.equal(small.totalCents, 200);
});
test('SAVE10 with FIVEOFF', () => {
  const t = priceCart(cart([['coffee', 2]], ['SAVE10', 'FIVEOFF']));
  assert.equal(t.discountCents, 760);
  assert.equal(t.taxCents, 117);
  assert.equal(t.totalCents, 1955);
});
test('coupon rules', () => {
  const c = cart([['apple', 1]]);
  assert.throws(() => applyCoupon(c, 'NOPE'), Error);
  applyCoupon(c, 'SAVE10');
  applyCoupon(c, 'save10');
  applyCoupon(c, 'BREAD2');
  assert.equal(priceCart(c).discounts.length, 2);
  assert.throws(() => applyCoupon(c, 'FIVEOFF'), Error);
});
test('receipt lists discounts between subtotal and tax', () => {
  const r = formatReceipt(cart([['bread', 3], ['coffee', 1], ['wine', 1]], ['BREAD2', 'SAVE10']));
  assert.equal(
    r,
    ['3 x Bread $9.75', '1 x Coffee beans $12.99', '1 x Red wine $18.50', 'Subtotal $41.24',
      'Discount BREAD2 -$3.25', 'Discount SAVE10 -$1.95', 'Tax $4.28', 'Total $40.32'].join('\n'),
  );
});
