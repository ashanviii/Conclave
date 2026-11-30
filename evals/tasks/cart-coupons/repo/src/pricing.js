import { PRODUCTS, TAX_RATES } from './products.js';

export function priceCart(cart) {
  const lines = [];
  for (const [sku, qty] of cart.items) {
    const p = PRODUCTS[sku];
    lines.push({ sku, name: p.name, qty, unitCents: p.priceCents, totalCents: p.priceCents * qty, category: p.category });
  }
  const subtotalCents = lines.reduce((sum, l) => sum + l.totalCents, 0);
  const taxCents = lines.reduce((sum, l) => sum + Math.round(l.totalCents * TAX_RATES[l.category]), 0);
  return { lines, subtotalCents, taxCents, totalCents: subtotalCents + taxCents };
}
