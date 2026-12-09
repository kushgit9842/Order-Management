// Framework-free API. `createApp(db)` returns `(Request) => Response`, so the same code
// serves the local dev server, the Vercel function, and the tests.
import {
  createSession, destroySession, destroyUserSessions, hashPassword, readCookie,
  sessionCookie, tempPassword, userForToken, verifyPassword,
} from './auth.js';

const TZ = 'Asia/Kolkata';
const STATUSES = ['Confirmed', 'Completed', 'Cancelled'];
const METHODS = ['UPI', 'Cash', 'Card', 'Bank transfer'];
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const MAX_MONEY = 100_000_000; // paise => ₹10,00,000
const MAX_FAILS = 5;
const LOCK_MINUTES = 15;

class HttpError extends Error {
  constructor(message, status = 400, extra = {}) {
    super(message);
    this.status = status;
    this.extra = extra;
  }
}

const json = (data, status = 200, headers = {}) => Response.json(data, {
  status,
  headers: { 'cache-control': 'no-store', 'x-content-type-options': 'nosniff', ...headers },
});

export const istToday = (now = new Date()) => new Intl.DateTimeFormat('en-CA', { timeZone: TZ }).format(now);

// ---------- validation ----------
function text(body, name, limit, required = false) {
  const value = body[name] ?? '';
  if (typeof value !== 'string') throw new HttpError(`Check the ${name.replace(/_/g, ' ')} field.`);
  const trimmed = value.trim();
  if (trimmed.length > limit || (required && !trimmed)) throw new HttpError(`Check the ${name.replace(/_/g, ' ')} field.`);
  return trimmed;
}
const int = (value, min, max, message) => {
  if (!Number.isInteger(value) || value < min || value > max) throw new HttpError(message);
  return value;
};
const money = (value, allowZero = false) =>
  int(value, allowZero ? 0 : 1, MAX_MONEY, 'Enter a valid amount up to ₹10,00,000.');
function date(value) {
  if (typeof value !== 'string' || !/^20\d{2}-\d{2}-\d{2}$/.test(value)) throw new HttpError('Choose a valid date.');
  const d = new Date(value + 'T00:00:00Z');
  if (isNaN(+d) || d.toISOString().slice(0, 10) !== value) throw new HttpError('Choose a valid date.');
  return value;
}
function time(value) {
  if (typeof value !== 'string' || !/^([01]\d|2[0-3]):[0-5]\d$/.test(value)) throw new HttpError('Choose a valid time.');
  return value;
}
const uuid = value => {
  if (!UUID.test(value ?? '')) throw new HttpError('Not found.', 404);
  return value;
};
const minutes = t => Number(t.slice(0, 2)) * 60 + Number(t.slice(3));
const normEmail = value => {
  const email = (typeof value === 'string' ? value : '').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email) || email.length > 200) throw new HttpError('Enter a valid email address.');
  return email;
};
const checkPassword = value => {
  if (typeof value !== 'string' || value.length < 8 || value.length > 200) {
    throw new HttpError('Use a password with at least 8 characters.');
  }
  return value;
};

const publicUser = u => ({
  id: u.id, email: u.email, name: u.name, business_name: u.business_name, phone: u.phone,
  is_admin: u.is_admin, must_change_password: u.must_change_password, buffer_min: u.buffer_min,
  upi_id: u.upi_id, monthly_goal: u.monthly_goal,
});

export function createApp(db) {
  // ---------- orders ----------
  const orderSelect = `SELECT o.*, COALESCE((SELECT SUM(p.amount) FROM payments p WHERE p.order_id = o.id), 0)::int AS paid,
                         (SELECT string_agg(i.name, ', ' ORDER BY i.name) FROM order_items i WHERE i.order_id = o.id) AS items_summary
                       FROM orders o`;

  async function loadOrder(q, user, id) {
    const { rows } = await q.query(`${orderSelect} WHERE o.id = $1 AND o.owner_id = $2`, [id, user.id]);
    if (!rows[0]) throw new HttpError('Order not found.', 404);
    const [items, payments] = await Promise.all([
      q.query('SELECT id, service_id, name, price, qty FROM order_items WHERE order_id = $1 ORDER BY name', [id]),
      q.query('SELECT id, amount, method, date, note FROM payments WHERE order_id = $1 ORDER BY date, created_at', [id]),
    ]);
    return { ...rows[0], items: items.rows, payments: payments.rows };
  }

  async function listOrders(user, params) {
    const where = ['o.owner_id = $1'];
    const values = [user.id];
    const add = (sql, value) => { values.push(value); where.push(sql.replace('?', '$' + values.length)); };
    if (params.get('from')) add('o.date >= ?', date(params.get('from')));
    if (params.get('to')) add('o.date <= ?', date(params.get('to')));
    if (params.get('status')) {
      if (!STATUSES.includes(params.get('status'))) throw new HttpError('Invalid status.');
      add('o.status = ?', params.get('status'));
    }
    if (params.get('client_id')) add('o.client_id = ?', uuid(params.get('client_id')));
    const search = (params.get('q') ?? '').trim().slice(0, 80);
    if (search) {
      const like = '%' + search.replace(/[%_\\]/g, m => '\\' + m) + '%';
      values.push(like);
      const n = '$' + values.length;
      where.push(`(o.client_name ILIKE ${n} OR o.client_phone ILIKE ${n} OR o.venue ILIKE ${n})`);
    }
    if (params.get('due') === '1') where.push(`o.status <> 'Cancelled' AND o.total > COALESCE((SELECT SUM(amount) FROM payments p WHERE p.order_id = o.id), 0)`);
    const dir = params.get('sort') === 'desc' ? 'DESC' : 'ASC';
    const limit = Math.min(Math.max(parseInt(params.get('limit') ?? '50', 10) || 50, 1), 200);
    const offset = Math.max(parseInt(params.get('offset') ?? '0', 10) || 0, 0);
    const { rows } = await db.query(
      `${orderSelect} WHERE ${where.join(' AND ')} ORDER BY o.date ${dir}, o.time ${dir}, o.created_at ${dir} LIMIT ${limit + 1} OFFSET ${offset}`,
      values);
    return { orders: rows.slice(0, limit), hasMore: rows.length > limit };
  }

  async function findOrCreateClient(t, user, name, phone) {
    const { rows } = phone
      ? await t.query('SELECT id FROM clients WHERE owner_id=$1 AND phone=$2 ORDER BY created_at LIMIT 1', [user.id, phone])
      : await t.query('SELECT id FROM clients WHERE owner_id=$1 AND lower(name)=lower($2) ORDER BY created_at LIMIT 1', [user.id, name]);
    if (rows[0]) return rows[0].id;
    const created = await t.query('INSERT INTO clients(owner_id,name,phone) VALUES ($1,$2,$3) RETURNING id', [user.id, name, phone]);
    return created.rows[0].id;
  }

  async function saveOrder(user, body, existingId) {
    const clientName = text(body, 'client_name', 100, true);
    const clientPhone = text(body, 'client_phone', 30);
    const d = date(body.date);
    const t0 = time(body.time);
    const duration = int(body.duration_min ?? 60, 5, 1440, 'Choose a valid duration.');
    const venue = text(body, 'venue', 180);
    const notes = text(body, 'notes', 2000);
    const status = body.status ?? 'Confirmed';
    if (!STATUSES.includes(status)) throw new HttpError('Choose a valid order status.');
    const discount = money(body.discount ?? 0, true);
    if (!Array.isArray(body.items) || body.items.length < 1 || body.items.length > 30) {
      throw new HttpError('Add at least one service to the order.');
    }
    const items = body.items.map(item => {
      if (!item || typeof item !== 'object') throw new HttpError('Check the services.');
      const serviceId = item.service_id ? uuid(item.service_id) : null;
      return {
        service_id: serviceId, name: text(item, 'name', 120, true),
        price: money(item.price, true), qty: int(item.qty ?? 1, 1, 99, 'Quantity must be from 1 to 99.'),
      };
    });
    const subtotal = items.reduce((sum, item) => sum + item.price * item.qty, 0);
    if (discount > subtotal) throw new HttpError('The discount cannot be more than the services total.');
    const total = subtotal - discount;
    if (total > MAX_MONEY) throw new HttpError('Enter a valid amount up to ₹10,00,000.');

    return db.tx(async t => {
      if (existingId) {
        const { rows } = await t.query('SELECT id FROM orders WHERE id=$1 AND owner_id=$2', [existingId, user.id]);
        if (!rows[0]) throw new HttpError('Order not found.', 404);
        const paid = (await t.query('SELECT COALESCE(SUM(amount),0)::int AS paid FROM payments WHERE order_id=$1', [existingId])).rows[0].paid;
        if (total < paid) throw new HttpError('The total cannot be less than the amount already received.', 409);
      }
      for (const item of items) {
        if (item.service_id) {
          const owned = await t.query('SELECT 1 FROM services WHERE id=$1 AND owner_id=$2', [item.service_id, user.id]);
          if (!owned.rows[0]) item.service_id = null;
        }
      }
      if (status === 'Confirmed' && body.allowConflict !== true) {
        const off = await t.query('SELECT note FROM blocked_dates WHERE owner_id=$1 AND date=$2', [user.id, d]);
        if (off.rows[0]) throw new HttpError('You marked this day as not available.', 409, { conflict: { blocked: true, note: off.rows[0].note } });
        const { rows } = await t.query(
          `SELECT id, client_name, time, duration_min FROM orders
           WHERE owner_id=$1 AND date=$2 AND status='Confirmed' AND id <> $3`,
          [user.id, d, existingId ?? '00000000-0000-0000-0000-000000000000']);
        const start = minutes(t0), end = start + duration, buffer = user.buffer_min;
        const clash = rows.find(o => start < minutes(o.time) + o.duration_min + buffer && minutes(o.time) < end + buffer);
        if (clash) {
          throw new HttpError('This overlaps another order.', 409, {
            conflict: { client_name: clash.client_name, time: clash.time, duration_min: clash.duration_min },
          });
        }
      }
      const clientId = await findOrCreateClient(t, user, clientName, clientPhone);
      let id = existingId;
      if (id) {
        await t.query(
          `UPDATE orders SET client_id=$1,client_name=$2,client_phone=$3,date=$4,time=$5,duration_min=$6,venue=$7,
           notes=$8,status=$9,discount=$10,total=$11,updated_at=now() WHERE id=$12 AND owner_id=$13`,
          [clientId, clientName, clientPhone, d, t0, duration, venue, notes, status, discount, total, id, user.id]);
        await t.query('DELETE FROM order_items WHERE order_id=$1', [id]);
      } else {
        id = (await t.query(
          `INSERT INTO orders(owner_id,client_id,client_name,client_phone,date,time,duration_min,venue,notes,status,discount,total)
           VALUES ($1,$2,$3,$4,$5,$6,$7,$8,$9,$10,$11,$12) RETURNING id`,
          [user.id, clientId, clientName, clientPhone, d, t0, duration, venue, notes, status, discount, total])).rows[0].id;
      }
      for (const item of items) {
        await t.query('INSERT INTO order_items(order_id,service_id,name,price,qty) VALUES ($1,$2,$3,$4,$5)',
          [id, item.service_id, item.name, item.price, item.qty]);
      }
      return { id };
    });
  }

  async function addPayment(user, orderId, body) {
    const amount = money(body.amount);
    const d = date(body.date);
    if (!METHODS.includes(body.method)) throw new HttpError('Choose a payment method.');
    const note = text(body, 'note', 200);
    return db.tx(async t => {
      const { rows } = await t.query('SELECT total FROM orders WHERE id=$1 AND owner_id=$2 FOR UPDATE', [orderId, user.id]);
      if (!rows[0]) throw new HttpError('Order not found.', 404);
      const paid = (await t.query('SELECT COALESCE(SUM(amount),0)::int AS paid FROM payments WHERE order_id=$1', [orderId])).rows[0].paid;
      if (paid + amount > rows[0].total) throw new HttpError('This would make the total received more than the order total.', 409);
      const id = (await t.query(
        'INSERT INTO payments(owner_id,order_id,amount,method,date,note) VALUES ($1,$2,$3,$4,$5,$6) RETURNING id',
        [user.id, orderId, amount, body.method, d, note])).rows[0].id;
      return { id };
    });
  }

  // ---------- services / clients ----------
  async function saveService(user, body, id) {
    const name = text(body, 'name', 120, true);
    const category = text(body, 'category', 60) || 'General';
    const details = text(body, 'details', 2000);
    const price = money(body.price, true);
    const duration = int(body.duration_min ?? 60, 5, 1440, 'Choose a valid duration.');
    const active = body.active !== false;
    if (id) {
      const { rows } = await db.query(
        `UPDATE services SET name=$1,category=$2,details=$3,price=$4,duration_min=$5,active=$6
         WHERE id=$7 AND owner_id=$8 RETURNING *`, [name, category, details, price, duration, active, id, user.id]);
      if (!rows[0]) throw new HttpError('Service not found.', 404);
      return rows[0];
    }
    const count = (await db.query('SELECT count(*)::int AS n FROM services WHERE owner_id=$1', [user.id])).rows[0].n;
    if (count >= 300) throw new HttpError('You have reached the limit of 300 services.');
    return (await db.query(
      'INSERT INTO services(owner_id,name,category,details,price,duration_min,active) VALUES ($1,$2,$3,$4,$5,$6,$7) RETURNING *',
      [user.id, name, category, details, price, duration, active])).rows[0];
  }

  async function listClients(user, params) {
    const values = [user.id];
    let filter = '';
    const search = (params.get('q') ?? '').trim().slice(0, 80);
    if (search) {
      values.push('%' + search.replace(/[%_\\]/g, m => '\\' + m) + '%');
      filter = 'AND (c.name ILIKE $2 OR c.phone ILIKE $2)';
    }
    const { rows } = await db.query(
      `SELECT c.id, c.name, c.phone, c.notes,
         (SELECT count(*)::int FROM orders o WHERE o.client_id = c.id AND o.status <> 'Cancelled') AS orders,
         (SELECT COALESCE(SUM(o.total),0)::int FROM orders o WHERE o.client_id = c.id AND o.status <> 'Cancelled')
           - (SELECT COALESCE(SUM(p.amount),0)::int FROM payments p JOIN orders o ON o.id = p.order_id
              WHERE o.client_id = c.id AND o.status <> 'Cancelled') AS balance
       FROM clients c WHERE c.owner_id = $1 ${filter} ORDER BY lower(c.name) LIMIT 500`, values);
    return { clients: rows };
  }

  async function saveClient(user, body, id) {
    const name = text(body, 'name', 100, true);
    const phone = text(body, 'phone', 30);
    const notes = text(body, 'notes', 2000);
    const { rows } = await db.query(
      'UPDATE clients SET name=$1,phone=$2,notes=$3 WHERE id=$4 AND owner_id=$5 RETURNING id,name,phone,notes', [name, phone, notes, id, user.id]);
    if (!rows[0]) throw new HttpError('Client not found.', 404);
    await db.query('UPDATE orders SET client_name=$1, client_phone=$2 WHERE client_id=$3 AND owner_id=$4', [name, phone, id, user.id]);
    return rows[0];
  }

  // ---------- availability ----------
  const DAY_START = 6 * 60, DAY_END = 22 * 60, MIN_GAP = 60;
  const hhmm = m => String(Math.floor(m / 60)).padStart(2, '0') + ':' + String(m % 60).padStart(2, '0');
  async function freeOn(user, d) {
    const [orders, block] = await Promise.all([
      db.query(`${orderSelect} WHERE o.owner_id=$1 AND o.date=$2 AND o.status='Confirmed' ORDER BY o.time`, [user.id, d]),
      db.query('SELECT id, note FROM blocked_dates WHERE owner_id=$1 AND date=$2', [user.id, d]),
    ]);
    const gaps = [];
    let cursor = DAY_START;
    for (const o of orders.rows) {
      const start = minutes(o.time) - user.buffer_min;
      if (start - cursor >= MIN_GAP) gaps.push({ from: cursor, to: start });
      cursor = Math.max(cursor, minutes(o.time) + o.duration_min + user.buffer_min);
    }
    if (DAY_END - cursor >= MIN_GAP) gaps.push({ from: cursor, to: DAY_END });
    return {
      date: d, orders: orders.rows, block: block.rows[0] ?? null,
      gaps: block.rows[0] ? [] : gaps.map(g => ({ from: hhmm(g.from), to: hhmm(g.to) })),
    };
  }

  async function addBlocks(user, body) {
    const from = date(body.date);
    const to = body.end_date ? date(body.end_date) : from;
    const note = text(body, 'note', 120);
    const days = Math.round((Date.parse(to) - Date.parse(from)) / 86_400_000);
    if (days < 0 || days > 60) throw new HttpError('Choose an end date up to 60 days after the start.');
    for (let i = 0; i <= days; i++) {
      const d = new Date(Date.parse(from) + i * 86_400_000).toISOString().slice(0, 10);
      await db.query('INSERT INTO blocked_dates(owner_id,date,note) VALUES ($1,$2,$3) ON CONFLICT (owner_id,date) DO UPDATE SET note=$3', [user.id, d, note]);
    }
    return { ok: true, days: days + 1 };
  }

  // ---------- dashboards ----------
  async function collect(user) {
    const { rows } = await db.query(
      `SELECT x.client_id, max(x.client_name) AS name, max(x.client_phone) AS phone, count(*)::int AS orders,
              SUM(x.total - x.paid)::int AS due, MIN(x.date) AS oldest
       FROM (${orderSelect} WHERE o.owner_id=$1 AND o.status <> 'Cancelled') x
       WHERE x.total > x.paid GROUP BY x.client_id ORDER BY MIN(x.date)`, [user.id]);
    return { clients: rows, total: rows.reduce((sum, c) => sum + c.due, 0) };
  }

  async function summary(user, params) {
    const today = istToday();
    const month = params.get('month') ?? today.slice(0, 7);
    if (!/^20\d{2}-(0[1-9]|1[0-2])$/.test(month)) throw new HttpError('Choose a valid month.');
    const weekEnd = new Date(Date.now() + 7 * 86_400_000);
    const upto = istToday(weekEnd);
    const [todayRows, upcoming, dues, stats, received, top, owed, tomorrowRows] = await Promise.all([
      db.query(`${orderSelect} WHERE o.owner_id=$1 AND o.date=$2 AND o.status <> 'Cancelled' ORDER BY o.time`, [user.id, today]),
      db.query(`${orderSelect} WHERE o.owner_id=$1 AND o.date > $2 AND o.date <= $3 AND o.status = 'Confirmed' ORDER BY o.date,o.time LIMIT 20`, [user.id, today, upto]),
      db.query(`SELECT * FROM (${orderSelect} WHERE o.owner_id=$1 AND o.status <> 'Cancelled') x WHERE x.total > x.paid ORDER BY x.date LIMIT 20`, [user.id]),
      db.query(`SELECT count(*)::int AS orders, COALESCE(SUM(o.total),0)::int AS revenue,
                  count(*) FILTER (WHERE o.status = 'Confirmed')::int AS upcoming,
                  count(*) FILTER (WHERE o.status = 'Completed')::int AS completed,
                  COALESCE(SUM(o.total - (SELECT COALESCE(SUM(p.amount),0) FROM payments p WHERE p.order_id=o.id)),0)::int AS due
                FROM orders o WHERE o.owner_id=$1 AND o.status <> 'Cancelled' AND left(o.date,7)=$2`, [user.id, month]),
      db.query(`SELECT COALESCE(SUM(amount),0)::int AS received FROM payments WHERE owner_id=$1 AND left(date,7)=$2`, [user.id, month]),
      db.query(`SELECT i.name, SUM(i.qty)::int AS count, SUM(i.qty*i.price)::int AS revenue
                FROM order_items i JOIN orders o ON o.id=i.order_id
                WHERE o.owner_id=$1 AND o.status <> 'Cancelled' AND left(o.date,7)=$2
                GROUP BY i.name ORDER BY revenue DESC LIMIT 8`, [user.id, month]),
      collect(user),
      db.query(`${orderSelect} WHERE o.owner_id=$1 AND o.date=$2 AND o.status = 'Confirmed' ORDER BY o.time`, [user.id, istToday(new Date(Date.now() + 86_400_000))]),
    ]);
    // Last six calendar months (including this one), oldest first, for the earnings trend.
    const [yy, mm] = today.split('-').map(Number);
    const months = Array.from({ length: 6 }, (_, i) => {
      const d = new Date(Date.UTC(yy, mm - 1 - (5 - i), 1));
      return d.toISOString().slice(0, 7);
    });
    const [paid, booked, count] = await Promise.all([
      db.query(`SELECT left(date,7) AS m, SUM(amount)::int AS v FROM payments WHERE owner_id=$1 AND left(date,7) >= $2 GROUP BY 1`, [user.id, months[0]]),
      db.query(`SELECT left(date,7) AS m, SUM(total)::int AS v FROM orders WHERE owner_id=$1 AND status <> 'Cancelled' AND left(date,7) >= $2 GROUP BY 1`, [user.id, months[0]]),
      db.query('SELECT count(*)::int AS n FROM orders WHERE owner_id=$1', [user.id]),
    ]);
    const pick = rows => Object.fromEntries(rows.map(r => [r.m, r.v]));
    const paidBy = pick(paid.rows), bookedBy = pick(booked.rows);
    const trend = months.map(m => ({ month: m, received: paidBy[m] ?? 0, booked: bookedBy[m] ?? 0 }));
    return {
      trend, goal: user.monthly_goal, orderCount: count.rows[0].n,
      today, month, todayOrders: todayRows.rows, upcoming: upcoming.rows, dues: dues.rows,
      stats: { ...stats.rows[0], received: received.rows[0].received }, top: top.rows, owed, tomorrow: tomorrowRows.rows,
    };
  }

  const csvCell = value => {
    let s = String(value ?? '');
    if (/^[=+\-@\t\r]/.test(s)) s = "'" + s;
    return /[",\n\r]/.test(s) ? '"' + s.replace(/"/g, '""') + '"' : s;
  };
  async function exportCsv(user) {
    const { rows } = await db.query(`${orderSelect} WHERE o.owner_id=$1 ORDER BY o.date, o.time`, [user.id]);
    const head = ['Date', 'Time', 'Client', 'Phone', 'Venue', 'Status', 'Total (INR)', 'Received (INR)', 'Balance (INR)', 'Notes'];
    const lines = [head, ...rows.map(o => [o.date, o.time, o.client_name, o.client_phone, o.venue, o.status,
      (o.total / 100).toFixed(2), (o.paid / 100).toFixed(2), ((o.total - o.paid) / 100).toFixed(2), o.notes])];
    return new Response('﻿' + lines.map(l => l.map(csvCell).join(',')).join('\r\n'), {
      headers: {
        'content-type': 'text/csv; charset=utf-8', 'cache-control': 'no-store',
        'content-disposition': 'attachment; filename="orders.csv"', 'x-content-type-options': 'nosniff',
      },
    });
  }

  // ---------- auth ----------
  async function login(request, body, secure) {
    const email = typeof body.email === 'string' ? body.email.trim().toLowerCase() : '';
    const password = typeof body.password === 'string' ? body.password : '';
    if (!email || !password || email.length > 200 || password.length > 200) throw new HttpError('Enter your email and password.');
    const throttle = (await db.query('SELECT fails, locked_until FROM login_throttle WHERE key=$1', [email])).rows[0];
    if (throttle?.locked_until && new Date(throttle.locked_until) > new Date()) {
      throw new HttpError('Too many attempts. Please try again in a few minutes.', 429);
    }
    const user = (await db.query('SELECT * FROM users WHERE lower(email)=$1', [email])).rows[0];
    // Always spend the hashing time so unknown emails are indistinguishable.
    const ok = await verifyPassword(password, user?.password_hash ?? 'scrypt$AAAAAAAAAAAAAAAAAAAAAA==$' + 'A'.repeat(43) + '=');
    if (!user || !ok || !user.active) {
      const fails = (throttle?.fails ?? 0) + 1;
      const lock = fails >= MAX_FAILS ? new Date(Date.now() + LOCK_MINUTES * 60_000) : null;
      await db.query(
        `INSERT INTO login_throttle(key,fails,locked_until) VALUES ($1,$2,$3)
         ON CONFLICT (key) DO UPDATE SET fails=$2, locked_until=$3`, [email, lock ? 0 : fails, lock]);
      throw new HttpError('Incorrect email or password.', 401);
    }
    await db.query('DELETE FROM login_throttle WHERE key=$1', [email]);
    const { token, maxAge } = await createSession(db, user.id);
    return json({ user: publicUser(user) }, 200, { 'set-cookie': sessionCookie(token, maxAge, secure) });
  }

  async function changePassword(user, token, body) {
    if (!(await verifyPassword(typeof body.current === 'string' ? body.current : '', user.password_hash))) {
      throw new HttpError('Your current password is incorrect.', 403);
    }
    const next = checkPassword(body.next);
    if (next === body.current) throw new HttpError('Choose a different password from the current one.');
    await db.query('UPDATE users SET password_hash=$1, must_change_password=false WHERE id=$2', [await hashPassword(next), user.id]);
    await destroyUserSessions(db, user.id, token);
    return { ok: true };
  }

  // ---------- admin ----------
  async function adminCreateUser(body) {
    const email = normEmail(body.email);
    const name = text(body, 'name', 100);
    const business = text(body, 'business_name', 120);
    const password = tempPassword();
    try {
      const { rows } = await db.query(
        `INSERT INTO users(email,name,business_name,password_hash,must_change_password) VALUES ($1,$2,$3,$4,true)
         RETURNING id,email,name,business_name`, [email, name, business, await hashPassword(password)]);
      return { user: rows[0], tempPassword: password };
    } catch (error) {
      if (error.code === '23505') throw new HttpError('An account with this email already exists.', 409);
      throw error;
    }
  }

  // ---------- routing ----------
  async function route(request, url, parts, user, token) {
    const [resource, id, action] = parts;
    const method = request.method;
    const exempt = (method === 'GET' && resource === 'me') || (resource === 'auth' && method === 'POST');
    if (user.must_change_password && !exempt) {
      throw new HttpError('Please set a new password to continue.', 403, { code: 'PASSWORD_CHANGE_REQUIRED' });
    }

    if (method === 'GET') {
      if (resource === 'me') return json({ user: publicUser(user) });
      if (resource === 'summary') return json(await summary(user, url.searchParams));
      if (resource === 'collect') return json(await collect(user));
      if (resource === 'free') return json(await freeOn(user, date(url.searchParams.get('date'))));
      if (resource === 'blocks') {
        const { rows } = await db.query('SELECT id, date, note FROM blocked_dates WHERE owner_id=$1 AND date >= $2 ORDER BY date LIMIT 200', [user.id, istToday()]);
        return json({ blocks: rows });
      }
      if (resource === 'orders' && !id) return json(await listOrders(user, url.searchParams));
      if (resource === 'orders' && id) return json(await loadOrder(db, user, uuid(id)));
      if (resource === 'services') {
        const { rows } = await db.query('SELECT * FROM services WHERE owner_id=$1 ORDER BY category, name', [user.id]);
        return json({ services: rows });
      }
      if (resource === 'clients' && !id) return json(await listClients(user, url.searchParams));
      if (resource === 'export') return exportCsv(user);
      if (resource === 'admin' && id === 'users' && user.is_admin) {
        const { rows } = await db.query(
          `SELECT u.id,u.email,u.name,u.business_name,u.active,u.is_admin,u.created_at,
             (SELECT count(*)::int FROM orders o WHERE o.owner_id=u.id) AS orders
           FROM users u ORDER BY u.created_at`);
        return json({ users: rows });
      }
      throw new HttpError('Not found.', 404);
    }

    if (method === 'POST' && resource === 'auth' && id === 'logout') {
      await destroySession(db, token);
      return json({ ok: true }, 200, { 'set-cookie': sessionCookie('', 0, request.url.startsWith('https')) });
    }
    const body = await readBody(request);
    if (method === 'POST' && resource === 'auth' && id === 'password') return json(await changePassword(user, token, body));

    if (method === 'POST' && resource === 'me') {
      const name = text(body, 'name', 100);
      const business = text(body, 'business_name', 120);
      const phone = text(body, 'phone', 30);
      const buffer = int(body.buffer_min ?? 30, 0, 240, 'Travel buffer must be 0 to 240 minutes.');
      const upi = text(body, 'upi_id', 80);
      if (upi && !/^[\w.-]{2,}@[\w.-]{2,}$/.test(upi)) throw new HttpError('Enter a valid UPI ID, like name@bank.');
      const goal = money(body.monthly_goal ?? 0, true);
      const { rows } = await db.query('UPDATE users SET name=$1,business_name=$2,phone=$3,buffer_min=$4,upi_id=$5,monthly_goal=$6 WHERE id=$7 RETURNING *',
        [name, business, phone, buffer, upi, goal, user.id]);
      return json({ user: publicUser(rows[0]) });
    }
    if (method === 'POST' && resource === 'orders' && !id) return json(await saveOrder(user, body), 201);
    if ((method === 'PUT' || method === 'POST') && resource === 'orders' && id && !action) return json(await saveOrder(user, body, uuid(id)));
    if (method === 'POST' && resource === 'orders' && id && action === 'payments') return json(await addPayment(user, uuid(id), body), 201);
    if (method === 'DELETE' && resource === 'payments' && id) {
      const { rows } = await db.query('DELETE FROM payments WHERE id=$1 AND owner_id=$2 RETURNING id', [uuid(id), user.id]);
      if (!rows[0]) throw new HttpError('Payment not found.', 404);
      return json({ ok: true });
    }
    if (method === 'POST' && resource === 'blocks' && !id) return json(await addBlocks(user, body), 201);
    if (method === 'DELETE' && resource === 'blocks' && id) {
      const { rows } = await db.query('DELETE FROM blocked_dates WHERE id=$1 AND owner_id=$2 RETURNING id', [uuid(id), user.id]);
      if (!rows[0]) throw new HttpError('Not found.', 404);
      return json({ ok: true });
    }
    if (method === 'POST' && resource === 'services' && !id) return json(await saveService(user, body), 201);
    if ((method === 'PUT' || method === 'POST') && resource === 'services' && id) return json(await saveService(user, body, uuid(id)));
    if ((method === 'PUT' || method === 'POST') && resource === 'clients' && id) return json(await saveClient(user, body, uuid(id)));

    if (resource === 'admin' && id === 'users') {
      if (!user.is_admin) throw new HttpError('Not found.', 404);
      if (method === 'POST' && !action) return json(await adminCreateUser(body), 201);
      throw new HttpError('Not found.', 404);
    }
    if (resource === 'admin' && id && user.is_admin && method === 'POST') {
      const target = (await db.query('SELECT * FROM users WHERE id=$1', [uuid(id)])).rows[0];
      if (!target) throw new HttpError('User not found.', 404);
      if (action === 'reset') {
        const password = tempPassword();
        await db.query('UPDATE users SET password_hash=$1, must_change_password=true WHERE id=$2', [await hashPassword(password), target.id]);
        await destroyUserSessions(db, target.id);
        return json({ tempPassword: password });
      }
      if (action === 'active') {
        if (target.id === user.id) throw new HttpError('You cannot disable your own account.');
        await db.query('UPDATE users SET active=$1 WHERE id=$2', [body.active === true, target.id]);
        if (body.active !== true) await destroyUserSessions(db, target.id);
        return json({ ok: true });
      }
    }
    throw new HttpError('Not found.', 404);
  }

  async function readBody(request) {
    if (!/^application\/json(?:;|$)/i.test(request.headers.get('content-type') ?? '')) {
      if (request.method === 'DELETE') return {};
      throw new HttpError('Expected JSON.', 415);
    }
    const raw = await request.text();
    if (raw.length > 32_000) throw new HttpError('Request is too large.', 413);
    if (!raw.trim() && request.method === 'DELETE') return {};
    let body;
    try { body = JSON.parse(raw); } catch { throw new HttpError('Invalid request.'); }
    if (!body || Array.isArray(body) || typeof body !== 'object') throw new HttpError('Invalid request.');
    return body;
  }

  return async function handle(request) {
    const url = new URL(request.url);
    try {
      const parts = url.pathname.replace(/^\/api\/?/, '').split('/').filter(Boolean);
      if (parts.length > 4) throw new HttpError('Not found.', 404);
      const secure = url.protocol === 'https:' || request.headers.get('x-forwarded-proto') === 'https';
      if (!['GET', 'HEAD'].includes(request.method)) {
        const origin = request.headers.get('origin');
        if (origin && origin !== url.origin) throw new HttpError('Invalid request origin.', 403);
      }
      if (request.method === 'POST' && parts[0] === 'auth' && parts[1] === 'login') {
        return await login(request, await readBody(request), secure);
      }
      const token = readCookie(request, 'sid');
      const user = await userForToken(db, token);
      if (!user) throw new HttpError('Please sign in.', 401);
      return await route(request, url, parts, user, token);
    } catch (error) {
      if (error instanceof HttpError) return json({ error: error.message, ...error.extra }, error.status);
      if (error?.code === '22P02') return json({ error: 'Invalid request.' }, 400);
      console.error('API error', error?.code ?? error?.name, error?.message);
      return json({ error: 'Something went wrong. Please try again.' }, 500);
    }
  };
}
