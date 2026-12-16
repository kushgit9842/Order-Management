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

test('health check is public and touches only the database', async () => {
  const res = await client().call('GET', '/api/health');
  assert.equal(res.status, 200);
  assert.deepEqual(res.data, { ok: true });
});

test('invite requests: public form, admin review, spam guards', async () => {
  const visitor = client();
  const ok = await visitor.call('POST', '/api/invite', { name: 'Asha Rao', email: 'Asha@Example.com', phone: '98765 43210', services: 'Bridal, party' });
  assert.equal(ok.status, 201);
  assert.equal((await visitor.call('POST', '/api/invite', { name: 'Asha R', email: 'asha@example.com' })).status, 201); // same email updates
  assert.equal((await visitor.call('POST', '/api/invite', { name: 'Bot', email: 'bot@example.com', company: 'spam' })).status, 201); // hidden field filled: ignored
  assert.equal((await visitor.call('POST', '/api/invite', { name: 'X', email: 'not-an-email' })).status, 400);
  assert.equal((await visitor.call('POST', '/api/invite', { email: 'x@example.com' })).status, 400);
  assert.equal((await visitor.call('GET', '/api/admin/invites')).status, 401);

  const admin = await loginAs('admin@test.dev', 'adminpass1');
  const list = await admin.call('GET', '/api/admin/invites');
  assert.equal(list.status, 200);
  assert.equal(list.data.invites.length, 1);
  assert.equal(list.data.invites[0].name, 'Asha R');
  assert.equal(list.data.invites.some(i => i.email === 'bot@example.com'), false);
  assert.equal((await admin.call('POST', '/api/admin/invites/' + list.data.invites[0].id + '/dismiss', {})).status, 200);
  assert.equal((await admin.call('GET', '/api/admin/invites')).data.invites.length, 0);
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

test('orders and payments', async () => {
  const admin = await loginAs('admin@test.dev', 'adminpass1');
  const created = await admin.call('POST', '/api/admin/users', { email: 'flow@test.dev' });
  const first = await loginAs('flow@test.dev', created.data.tempPassword);
  await first.call('POST', '/api/auth/password', { current: created.data.tempPassword, next: 'flowpass123' });
  const u = await loginAs('flow@test.dev', 'flowpass123');

  const o1 = await u.call('POST', '/api/orders', order());
  assert.equal(o1.status, 201);
  // Orders are booked by day: several on the same day are fine, and time is optional.
  assert.equal((await u.call('POST', '/api/orders', order({ client_name: 'Zoya', time: '12:15' }))).status, 201);
  const noTime = { ...order({ client_name: 'Mira' }) };
  delete noTime.time; delete noTime.duration_min;
  const mira = await u.call('POST', '/api/orders', noTime);
  assert.equal(mira.status, 201);
  assert.equal((await u.call('GET', '/api/orders/' + mira.data.id)).data.time, '09:00');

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

test('profile saves the UPI id and rejects a malformed one', async () => {
  const mua = await readyUser('upi@test.dev');
  const profile = { name: 'U', business_name: 'U Studio', phone: '' };
  const bad = await mua.call('POST', '/api/me', { ...profile, upi_id: 'not a upi' });
  assert.equal(bad.status, 400);
  const ok = await mua.call('POST', '/api/me', { ...profile, upi_id: 'u.studio@okbank' });
  assert.equal(ok.status, 200);
  assert.equal(ok.data.user.upi_id, 'u.studio@okbank');
});

test('money to collect groups balances per client and stays private', async () => {
  const a = await readyUser('collect-a@test.dev');
  const b = await readyUser('collect-b@test.dev');
  const one = await a.call('POST', '/api/orders', order({ date: '2030-06-01', total: undefined }));
  await a.call('POST', '/api/orders', order({ date: '2030-06-02', time: '15:00' }));
  await a.call('POST', `/api/orders/${one.data.id}/payments`, { amount: 400000, method: 'UPI', date: '2030-06-01' });
  const owed = (await a.call('GET', '/api/summary')).data.owed;
  assert.equal(owed.clientCount, 1);
  assert.equal(owed.orders.length, 2);
  assert.equal(owed.orders[0].date, '2030-06-01');
  assert.equal(owed.orders[0].total - owed.orders[0].paid, 600000);
  assert.equal(owed.total, 1600000);
  assert.deepEqual((await b.call('GET', '/api/summary')).data.owed.orders, []);
});

test('summary returns a six-month earnings trend', async () => {
  const mua = await readyUser('trend@test.dev');
  const res = (await mua.call('GET', '/api/summary')).data;
  assert.equal(res.trend.length, 6);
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

test('in a month, booked value always equals received plus to collect', async () => {
  const mua = await readyUser('books@test.dev');
  const inMonth = await mua.call('POST', '/api/orders', order({ date: '2030-12-10', items: [{ name: 'Bridal', price: 1000000, qty: 1 }] }));
  const other = await mua.call('POST', '/api/orders', order({ date: '2030-11-20', items: [{ name: 'Party', price: 500000, qty: 1 }] }));
  // An advance paid in November for a December order, and a December payment for a November order.
  await mua.call('POST', `/api/orders/${inMonth.data.id}/payments`, { amount: 300000, method: 'UPI', date: '2030-11-25' });
  await mua.call('POST', `/api/orders/${other.data.id}/payments`, { amount: 200000, method: 'Cash', date: '2030-12-02' });
  const dec = (await mua.call('GET', '/api/summary?month=2030-12')).data.stats;
  assert.equal(dec.revenue, 1000000);
  assert.equal(dec.received, 300000);
  assert.equal(dec.due, 700000);
  assert.equal(dec.received + dec.due, dec.revenue);
  const all = (await mua.call('GET', '/api/summary?month=all')).data.stats;
  assert.equal(all.received + all.due, all.revenue);
});

test('summary counts today\'s orders, ignoring cancelled ones', async () => {
  const { istToday } = await import('../src/app.js');
  const mua = await readyUser('today@test.dev');
  const today = istToday();
  await mua.call('POST', '/api/orders', order({ date: today }));
  await mua.call('POST', '/api/orders', order({ date: today, client_name: 'Second' }));
  await mua.call('POST', '/api/orders', order({ date: today, client_name: 'Gone', status: 'Cancelled' }));
  const s = (await mua.call('GET', '/api/summary')).data;
  assert.equal(s.todayCount, 2);
  assert.equal(s.orderCount, 3);
});
