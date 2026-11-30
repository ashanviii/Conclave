import { PRODUCTS } from './products.js';

export function createCart() {
  return { items: new Map() };
}

export function addItem(cart, sku, qty = 1) {
  if (!PRODUCTS[sku]) throw new Error(`Unknown product: ${sku}`);
  if (!Number.isInteger(qty) || qty < 1) throw new Error('Quantity must be a positive integer');
  cart.items.set(sku, (cart.items.get(sku) ?? 0) + qty);
  return cart;
}
