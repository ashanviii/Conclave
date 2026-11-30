import { priceCart } from './pricing.js';

const money = (cents) => `$${(cents / 100).toFixed(2)}`;

export function formatReceipt(cart) {
  const t = priceCart(cart);
  const rows = t.lines.map((l) => `${l.qty} x ${l.name} ${money(l.totalCents)}`);
  rows.push(`Subtotal ${money(t.subtotalCents)}`);
  for (const d of t.discounts) rows.push(`Discount ${d.code} -${money(d.cents)}`);
  rows.push(`Tax ${money(t.taxCents)}`, `Total ${money(t.totalCents)}`);
  return rows.join('\n');
}
