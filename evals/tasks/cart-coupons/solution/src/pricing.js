import { PRODUCTS, TAX_RATES } from './products.js';

export function priceCart(cart) {
  const coupons = cart.coupons ?? [];
  const has = (c) => coupons.includes(c);
  const saved = { BREAD2: 0, SAVE10: 0, FIVEOFF: 0 };
  const lines = [];
  let taxCents = 0;
  for (const [sku, qty] of cart.items) {
    const p = PRODUCTS[sku];
    const totalCents = p.priceCents * qty;
    let paid = totalCents;
    if (has('BREAD2') && sku === 'bread') {
      const free = Math.floor(qty / 2) * p.priceCents;
      saved.BREAD2 += free;
      paid -= free;
    }
    if (has('SAVE10') && p.category !== 'alcohol') {
      const off = Math.round(paid * 0.1);
      saved.SAVE10 += off;
      paid -= off;
    }
    taxCents += Math.round(paid * TAX_RATES[p.category]);
    lines.push({ sku, name: p.name, qty, unitCents: p.priceCents, totalCents, category: p.category });
  }
  const subtotalCents = lines.reduce((sum, l) => sum + l.totalCents, 0);
  if (has('FIVEOFF') && subtotalCents >= 2000) saved.FIVEOFF = 500;
  const discounts = coupons.map((code) => ({ code, cents: saved[code] }));
  const discountCents = discounts.reduce((sum, d) => sum + d.cents, 0);
  return { lines, subtotalCents, discounts, discountCents, taxCents, totalCents: subtotalCents - discountCents + taxCents };
}
