import { test, before, after } from 'node:test';
import assert from 'node:assert/strict';
import { createApp } from '../src/app.js';
import { hashPassword } from '../src/auth.js';
import { migrate, openDb } from '../src/db.js';

let db, app;
const origin = 'http://localhost';

before(async () => {
  db = await openDb();
  await migrate(db);
  app = createApp(db);
  await db.query(
    'INSERT INTO users(email,name,password_hash,is_admin,must_change_password) VALUES ($1,$2,$3,true,false)',
    ['admin@test.dev', 'Admin', await hashPassword('adminpass1')]);
});
after(() => db.close());

function client() {
  let cookie = '';
  const call = async (method, path, body) => {
    const response = await app(new Request(origin + path, {
      method,
      headers: { 'content-type': 'application/json', origin, ...(cookie ? { cookie } : {}) },
      body: body === undefined ? undefined : JSON.stringify(body),
    }));
    const set = response.headers.get('set-cookie');
    if (set) cookie = set.split(';')[0];
    const type = response.headers.get('content-type') ?? '';
    return { status: response.status, data: type.includes('json') ? await response.json() : await response.text() };
  };
  return { call };
}

async function loginAs(email, password) {
  const c = client();
  const res = await c.call('POST', '/api/auth/login', { email, password });
  assert.equal(res.status, 200, JSON.stringify(res.data));
  return c;
}

const order = (over = {}) => ({
  client_name: 'Aisha', client_phone: '9999999999', date: '2030-05-10', time: '10:00', duration_min: 120,
  venue: 'Hotel', notes: '', items: [{ name: 'Bridal makeup', price: 1000000, qty: 1 }], discount: 0, ...over,
});

test('requires login and rejects bad credentials', async () => {
  assert.equal((await client().call('GET', '/api/orders')).status, 401);
  const bad = await client().call('POST', '/api/auth/login', { email: 'admin@test.dev', password: 'wrong' });
  assert.equal(bad.status, 401);
});

test('admin creates an MUA who must change the temporary password first', async () => {
  const admin = await loginAs('admin@test.dev', 'adminpass1');
  const created = await admin.call('POST', '/api/admin/users', { email: 'Mua1@Test.dev', name: 'Mua One' });
  assert.equal(created.status, 201);
  const mua = await loginAs('mua1@test.dev', created.data.tempPassword);
  const blocked = await mua.call('GET', '/api/summary');
  assert.equal(blocked.status, 403);
  assert.equal(blocked.data.code, 'PASSWORD_CHANGE_REQUIRED');
  assert.equal((await mua.call('POST', '/api/auth/password', { current: created.data.tempPassword, next: 'short' })).status, 400);
  assert.equal((await mua.call('POST', '/api/auth/password', { current: created.data.tempPassword, next: 'newpassword1' })).status, 200);
  assert.equal((await mua.call('GET', '/api/summary')).status, 200);
  const duplicate = await admin.call('POST', '/api/admin/users', { email: 'mua1@test.dev' });
  assert.equal(duplicate.status, 409);
});

test('non-admins cannot reach admin endpoints', async () => {
  const admin = await loginAs('admin@test.dev', 'adminpass1');
  const created = await admin.call('POST', '/api/admin/users', { email: 'plain@test.dev' });
  const plain = await loginAs('plain@test.dev', created.data.tempPassword);
  await plain.call('POST', '/api/auth/password', { current: created.data.tempPassword, next: 'newpassword1' });
  assert.equal((await plain.call('GET', '/api/admin/users')).status, 404);
  assert.equal((await plain.call('POST', '/api/admin/users', { email: 'x@test.dev' })).status, 404);
});

test('each user only sees their own data', async () => {
  const admin = await loginAs('admin@test.dev', 'adminpass1');
  const a = await admin.call('POST', '/api/admin/users', { email: 'a@test.dev' });
  const b = await admin.call('POST', '/api/admin/users', { email: 'b@test.dev' });
  const userA = await loginAs('a@test.dev', a.data.tempPassword);
  const userB = await loginAs('b@test.dev', b.data.tempPassword);
  await userA.call('POST', '/api/auth/password', { current: a.data.tempPassword, next: 'passwordA123' });
  await userB.call('POST', '/api/auth/password', { current: b.data.tempPassword, next: 'passwordB123' });
  const a2 = await loginAs('a@test.dev', 'passwordA123');
  const b2 = await loginAs('b@test.dev', 'passwordB123');

  const made = await a2.call('POST', '/api/orders', order());
  assert.equal(made.status, 201);
  const svc = await a2.call('POST', '/api/services', { name: 'Hair', price: 50000 });
  assert.equal(svc.status, 201);

  assert.equal((await b2.call('GET', '/api/orders')).data.orders.length, 0);
  assert.equal((await b2.call('GET', '/api/orders/' + made.data.id)).status, 404);
  assert.equal((await b2.call('PUT', '/api/orders/' + made.data.id, order({ client_name: 'Hacked' }))).status, 404);
  assert.equal((await b2.call('POST', `/api/orders/${made.data.id}/payments`, { amount: 100, method: 'Cash', date: '2030-05-01' })).status, 404);
  assert.equal((await b2.call('GET', '/api/services')).data.services.length, 0);
  assert.equal((await b2.call('PUT', '/api/services/' + svc.data.id, { name: 'x', price: 1 })).status, 404);
  assert.equal((await b2.call('GET', '/api/clients')).data.clients.length, 0);
  assert.equal((await a2.call('GET', '/api/orders')).data.orders.length, 1);
});

test('orders, schedule conflicts and payments', async () => {
  const admin = await loginAs('admin@test.dev', 'adminpass1');
  const created = await admin.call('POST', '/api/admin/users', { email: 'flow@test.dev' });
  const first = await loginAs('flow@test.dev', created.data.tempPassword);
  await first.call('POST', '/api/auth/password', { current: created.data.tempPassword, next: 'flowpass123' });
  const u = await loginAs('flow@test.dev', 'flowpass123');

  const o1 = await u.call('POST', '/api/orders', order());
  assert.equal(o1.status, 201);
  // Overlaps 10:00-12:00 (+30 min buffer): 12:15 clashes, 12:30 does not.
  const clash = await u.call('POST', '/api/orders', order({ client_name: 'Zoya', time: '12:15' }));
  assert.equal(clash.status, 409);
  assert.equal(clash.data.conflict.client_name, 'Aisha');
  assert.equal((await u.call('POST', '/api/orders', order({ client_name: 'Zoya', time: '12:15', allowConflict: true }))).status, 201);
  assert.equal((await u.call('POST', '/api/orders', order({ client_name: 'Mira', time: '16:00' }))).status, 201);

  const id = o1.data.id;
  assert.equal((await u.call('POST', `/api/orders/${id}/payments`, { amount: 400000, method: 'UPI', date: '2030-05-01' })).status, 201);
  assert.equal((await u.call('POST', `/api/orders/${id}/payments`, { amount: 700000, method: 'Cash', date: '2030-05-02' })).status, 409);
  assert.equal((await u.call('POST', `/api/orders/${id}/payments`, { amount: 600000, method: 'Cash', date: '2030-05-09' })).status, 201);
  const full = await u.call('GET', '/api/orders/' + id);
  assert.equal(full.data.paid, 1000000);
  assert.equal(full.data.payments.length, 2);
  // Lowering the total below what was received is refused.
  const cheaper = await u.call('PUT', '/api/orders/' + id, order({ items: [{ name: 'Bridal makeup', price: 500000, qty: 1 }] }));
  assert.equal(cheaper.status, 409);
  // Same client (by phone) is reused.
  assert.equal((await u.call('GET', '/api/clients')).data.clients.filter(c => c.phone === '9999999999').length, 1);
  // Deleting a payment frees the balance.
  const pid = full.data.payments[0].id;
  assert.equal((await u.call('DELETE', '/api/payments/' + pid)).status, 200);
  assert.equal((await u.call('GET', '/api/orders/' + id)).data.paid, 600000);

  const csv = await u.call('GET', '/api/export');
  assert.equal(csv.status, 200);
  assert.match(csv.data, /Aisha/);
});

test('validation rejects bad input', async () => {
  const admin = await loginAs('admin@test.dev', 'adminpass1');
  assert.equal((await admin.call('POST', '/api/orders', order({ date: '2030-02-31' }))).status, 400);
  assert.equal((await admin.call('POST', '/api/orders', order({ time: '25:00' }))).status, 400);
  assert.equal((await admin.call('POST', '/api/orders', order({ items: [] }))).status, 400);
  assert.equal((await admin.call('POST', '/api/orders', order({ discount: 99999999 }))).status, 400);
  assert.equal((await admin.call('GET', '/api/orders/not-a-uuid')).status, 404);
});

test('login locks out after repeated failures; disabled users cannot sign in', async () => {
  const admin = await loginAs('admin@test.dev', 'adminpass1');
  const created = await admin.call('POST', '/api/admin/users', { email: 'lock@test.dev' });
  for (let i = 0; i < 5; i++) await client().call('POST', '/api/auth/login', { email: 'lock@test.dev', password: 'nope' + i });
  assert.equal((await client().call('POST', '/api/auth/login', { email: 'lock@test.dev', password: created.data.tempPassword })).status, 429);

  const other = await admin.call('POST', '/api/admin/users', { email: 'off@test.dev' });
  const session = await loginAs('off@test.dev', other.data.tempPassword);
  assert.equal((await admin.call('POST', `/api/admin/${other.data.user.id}/active`, { active: false })).status, 200);
  assert.equal((await session.call('GET', '/api/me')).status, 401);
  assert.equal((await client().call('POST', '/api/auth/login', { email: 'off@test.dev', password: other.data.tempPassword })).status, 401);
});

test('cross-site writes are rejected', async () => {
  const response = await app(new Request(origin + '/api/auth/login', {
    method: 'POST', headers: { 'content-type': 'application/json', origin: 'https://evil.example' }, body: '{}',
  }));
  assert.equal(response.status, 403);
});

async function readyUser(email) {
  await db.query('INSERT INTO users(email,name,password_hash,must_change_password) VALUES ($1,$2,$3,false)',
    [email, email.split('@')[0], await hashPassword('password1')]);
  return loginAs(email, 'password1');
}

test('profile saves UPI id and goal, and rejects a malformed UPI id', async () => {
  const mua = await readyUser('upi@test.dev');
  const profile = { name: 'U', business_name: 'U Studio', phone: '', buffer_min: 30 };
  const bad = await mua.call('POST', '/api/me', { ...profile, upi_id: 'not a upi', monthly_goal: 0 });
  assert.equal(bad.status, 400);
  const ok = await mua.call('POST', '/api/me', { ...profile, upi_id: 'u.studio@okbank', monthly_goal: 5000000 });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.upi_id, 'u.studio@okbank');
  assert.equal((await mua.call('GET', '/api/me')).data.user.monthly_goal, 5000000);
});

test('money to collect groups balances per client and stays private', async () => {
  const a = await readyUser('collect-a@test.dev');
  const b = await readyUser('collect-b@test.dev');
  const one = await a.call('POST', '/api/orders', order({ date: '2030-06-01', total: undefined }));
  await a.call('POST', '/api/orders', order({ date: '2030-06-02', time: '15:00' }));
  await a.call('POST', `/api/orders/${one.data.id}/payments`, { amount: 400000, method: 'UPI', date: '2030-06-01' });
  const res = await a.call('GET', '/api/collect');
  assert.equal(res.status, 200);
  assert.equal(res.data.clients.length, 1);
  assert.equal(res.data.clients[0].orders, 2);
  assert.equal(res.data.clients[0].due, 1600000);
  assert.equal(res.data.total, 1600000);
  assert.equal((await a.call('GET', '/api/summary')).data.owed.total, 1600000);
  assert.deepEqual((await b.call('GET', '/api/collect')).data.clients, []);
});

test('summary lists tomorrow\'s confirmed orders for reminders', async () => {
  const mua = await readyUser('tomorrow@test.dev');
  const t = new Date(Date.now() + 86_400_000 + 5.5 * 3_600_000).toISOString().slice(0, 10);
  await mua.call('POST', '/api/orders', order({ date: t, client_name: 'Next Day' }));
  await mua.call('POST', '/api/orders', order({ date: t, time: '16:00', client_name: 'Cancelled One', status: 'Cancelled' }));
  const res = await mua.call('GET', '/api/summary');
  assert.deepEqual(res.data.tomorrow.map(o => o.client_name), ['Next Day']);
});

test('availability: open slots respect the travel buffer, days off block bookings and stay private', async () => {
  const mua = await readyUser('free@test.dev');
  const other = await readyUser('free-other@test.dev');
  await mua.call('POST', '/api/orders', order({ date: '2030-07-01', time: '10:00', duration_min: 120 }));
  const day = (await mua.call('GET', '/api/free?date=2030-07-01')).data;
  assert.deepEqual(day.gaps, [{ from: '06:00', to: '09:30' }, { from: '12:30', to: '22:00' }]);

  const made = await mua.call('POST', '/api/blocks', { date: '2030-07-05', end_date: '2030-07-06', note: 'Out of town' });
  assert.equal(made.data.days, 2);
  const blocked = await mua.call('POST', '/api/orders', order({ date: '2030-07-05' }));
  assert.equal(blocked.status, 409);
  assert.equal(blocked.data.conflict.blocked, true);
  assert.equal((await mua.call('POST', '/api/orders', order({ date: '2030-07-05', allowConflict: true }))).status, 201);

  const { blocks } = (await mua.call('GET', '/api/blocks')).data;
  assert.equal(blocks.length, 2);
  assert.equal((await other.call('DELETE', '/api/blocks/' + blocks[0].id)).status, 404);
  assert.deepEqual((await other.call('GET', '/api/blocks')).data.blocks, []);
  assert.equal((await mua.call('DELETE', '/api/blocks/' + blocks[0].id)).status, 200);
});

test('summary returns a six-month earnings trend and the goal', async () => {
  const mua = await readyUser('trend@test.dev');
  await mua.call('POST', '/api/me', { name: 'T', business_name: '', phone: '', buffer_min: 30, upi_id: '', monthly_goal: 2000000 });
  const res = (await mua.call('GET', '/api/summary')).data;
  assert.equal(res.trend.length, 6);
  assert.equal(res.goal, 2000000);
  assert.equal(res.trend[5].month, res.today.slice(0, 7));
  assert.ok(res.trend.every(t => t.received === 0));
});

test('summary reports how many orders a new account has, for the setup checklist', async () => {
  const mua = await readyUser('setup@test.dev');
  assert.equal((await mua.call('GET', '/api/summary')).data.orderCount, 0);
  await mua.call('POST', '/api/orders', order({ date: '2030-08-01' }));
  assert.equal((await mua.call('GET', '/api/summary')).data.orderCount, 1);
});

test('summary supports all time and lists every confirmed order from today on', async () => {
  const mua = await readyUser('alltime@test.dev');
  await mua.call('POST', '/api/orders', order({ date: '2030-09-01', client_name: 'Far Future' }));
  await mua.call('POST', '/api/orders', order({ date: '2020-01-05', client_name: 'Long Ago', status: 'Completed' }));
  const month = (await mua.call('GET', '/api/summary')).data;
  const all = (await mua.call('GET', '/api/summary?month=all')).data;
  assert.equal(all.month, 'all');
  assert.equal(all.stats.orders, 2);
  assert.equal(month.stats.orders, 0);
  assert.deepEqual(all.upcoming.map(o => o.client_name), ['Far Future']);
  assert.equal((await mua.call('GET', '/api/summary?month=bogus')).status, 400);
});
