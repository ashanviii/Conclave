import { PRODUCTS } from './products.js';

export const COUPONS = new Set(['BREAD2', 'SAVE10', 'FIVEOFF']);

export function createCart() {
  return { items: new Map(), coupons: [] };
}

export function addItem(cart, sku, qty = 1) {
  if (!PRODUCTS[sku]) throw new Error(`Unknown product: ${sku}`);
  if (!Number.isInteger(qty) || qty < 1) throw new Error('Quantity must be a positive integer');
  cart.items.set(sku, (cart.items.get(sku) ?? 0) + qty);
  return cart;
}

export function applyCoupon(cart, code) {
  const c = String(code).trim().toUpperCase();
  if (!COUPONS.has(c)) throw new Error(`Unknown coupon: ${code}`);
  cart.coupons ??= [];
  if (cart.coupons.includes(c)) return cart;
  if (cart.coupons.length >= 2) throw new Error('A cart can have at most two coupons');
  cart.coupons.push(c);
  return cart;
}
