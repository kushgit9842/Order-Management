// Ready-to-send WhatsApp messages. Plain text, so they read like the MUA wrote them.
import { fmtDate, inr } from './util.js';

const sign = user => '\n\n' + (user.business_name || user.name || '').trim();
const payLine = user => user.upi_id ? `\nPay by UPI: ${user.upi_id}` : '';

export function confirmationMessage(o, user) {
  const balance = o.total - o.paid;
  const lines = [`Hi ${o.client_name}, your booking is confirmed.`, '',
    `Date: ${fmtDate(o.date, { weekday: 'long', day: 'numeric', month: 'long' })}`];
  if (o.venue) lines.push(`Venue: ${o.venue}`);
  if (o.items?.length) lines.push(`Services: ${o.items.map(i => i.qty > 1 ? `${i.name} x${i.qty}` : i.name).join(', ')}`);
  lines.push('', `Total: ${inr(o.total)}`);
  if (o.paid > 0) lines.push(`Received: ${inr(o.paid)}`);
  lines.push(balance > 0 ? `Balance: ${inr(balance)}` : 'Fully paid, thank you!');
  return lines.join('\n') + (balance > 0 ? payLine(user) : '') + sign(user);
}

export function balanceMessage(client, user) {
  return `Hi ${client.name}, a gentle reminder that ${inr(client.due)} is pending for your booking`
    + (client.orders > 1 ? 's' : '') + '.' + payLine(user) + '\nThank you!' + sign(user);
}
