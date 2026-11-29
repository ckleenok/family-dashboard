import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import handler from '../api/asset-import.js';
import { applyBalanceCorrections, reviewAssetImport, filterSmallBalances } from '../lib/asset-import.mjs';
import { logoRegion } from '../public/assets/image-regions.mjs';

test('balances at or below 100,000 KRW are excluded and scoped totals are adjusted', () => {
  const entries = [-1, 0, 99999, 100000, 100001].map(balance => ({ balance, currency: 'KRW' }));
  entries.push({ balance: null, currency: 'KRW' }, { balance: 10, currency: 'USD' });
  const result = filterSmallBalances(entries, [
    { label: 'total', entryIndexes: [1, 2, 3, 4], amount: 300000 },
    { label: 'small', entryIndexes: [2, 3], amount: 199999 },
  ]);
  assert.deepEqual(result.entries, entries.slice(4));
  assert.equal(result.ignoredCount, 4);
  assert.deepEqual(result.totals, [{ label: 'total', entryIndexes: [0], amount: 100001 }]);
  const corrected = applyBalanceCorrections([{ balance: null, currency: 'KRW' }], [100000]);
  assert.equal(filterSmallBalances(corrected).entries.length, 0);
  assert.deepEqual(filterSmallBalances(entries, [{ entryIndexes: [99], amount: 1 }]).totals[0].entryIndexes, [-1]);
});

test('logo crops reference the correct image and remain inside its bounds', () => {
  const dimensions = [{ width: 1000, height: 2000 }, { width: 600, height: 1200 }];
  assert.deepEqual(logoRegion({ imageIndex: 1, x: 100, y: 200, width: 50, height: 25 }, dimensions),
    { imageIndex: 1, x: 60, y: 240, width: 30, height: 30 });
  assert.deepEqual(logoRegion({ imageIndex: 0, x: 950, y: 950, width: 50, height: 50 }, dimensions),
    { imageIndex: 0, x: 950, y: 1900, width: 50, height: 100 });
  for (const icon of [null, {}, { imageIndex: 2, x: 0, y: 0, width: 10, height: 10 },
    { imageIndex: 0, x: -1, y: 0, width: 10, height: 10 },
    { imageIndex: 0, x: 990, y: 0, width: 20, height: 10 },
    { imageIndex: 0, x: 0, y: 0, width: 0, height: 10 },
    { imageIndex: 0, x: 0.5, y: 0, width: 10, height: 10 }]) {
    assert.equal(logoRegion(icon, dimensions), null);
  }
});

test('unreadable and foreign-currency entries require manual KRW balances and account matching', () => {
  const accounts = [{ id: 2, label: 'CMA', balance: 100 }];
  for (const balance of [0, 12345]) {
    for (const entry of [
      { id: 0, label: 'CMA', balance: null, currency: 'KRW', uncertain: true },
      { id: 0, label: 'CMA', balance: 12, currency: 'USD', uncertain: false },
    ]) {
      assert.equal(reviewAssetImport(accounts, [entry]).readyForApproval, false);
      const [corrected] = applyBalanceCorrections([entry], [balance]);
      assert.equal(reviewAssetImport(accounts, [corrected]).readyForApproval, false);
      const matched = { ...corrected, confirmedAccountId: 2 };
      const result = reviewAssetImport(accounts, [matched]);
      assert.equal(result.readyForApproval, true);
      assert.equal(result.proposedTotal, balance);
      assert.equal(reviewAssetImport(accounts, [matched], [{ id: 0, accountIds: [2], total: balance + 1 }]).readyForApproval, false);
    }
  }
});

test('manual balance corrections reject malformed amounts and preserve extracted balances', () => {
  const entries = [{ label: 'CMA', balance: null, currency: 'KRW' }];
  for (const corrections of [[], {}, ['100'], [1.5], [NaN], [Infinity], [Number.MAX_SAFE_INTEGER + 1]]) {
    assert.throws(() => applyBalanceCorrections(entries, corrections));
  }
  assert.deepEqual(applyBalanceCorrections(entries, [null]), entries);
  assert.equal(applyBalanceCorrections(entries, undefined), entries);
  assert.throws(() => applyBalanceCorrections([{ balance: 10, currency: 'KRW' }], [20]));
});

test('upload login sessions enforce authentication, expiry, and request isolation', async () => {
  const names = ['ASSET_IMPORT_SECRET', 'ASSET_IMPORT_ACCESS', 'ASSET_IMPORT_ACCESS_SHA256'];
  const prior = Object.fromEntries(names.map(name => [name, process.env[name]]));
  process.env.ASSET_IMPORT_SECRET = 'test-signing-secret-'.repeat(3);
  process.env.ASSET_IMPORT_ACCESS = 'test1234';
  delete process.env.ASSET_IMPORT_ACCESS_SHA256;
  async function request(stage, headers = {}, body = { stage }) {
    const res = {
      statusCode: 200, headers: {},
      setHeader(name, value) { this.headers[name] = value; },
      status(value) { this.statusCode = value; return this; },
      json(value) { this.body = value; return this; },
    };
    await handler({ method: 'POST', headers: {
      host: 'dashboard.example', origin: 'https://dashboard.example', 'x-asset-request': '1', ...headers,
    }, body }, res);
    return res;
  }
  function signed(stage, expiry) {
    const value = Buffer.from(JSON.stringify({ stage, data: {}, expiry })).toString('base64url');
    return value + '.' + createHmac('sha256', process.env.ASSET_IMPORT_SECRET).update(value).digest('base64url');
  }
  try {
    assert.equal((await request('session')).body.authenticated, false);
    process.env.ASSET_IMPORT_ACCESS = 'test123';
    assert.equal((await request('login', { 'x-asset-access': 'test123' })).statusCode, 401);
    process.env.ASSET_IMPORT_ACCESS = 'test1234';
    assert.equal((await request('login', { 'x-asset-access': 'wrong' })).statusCode, 401);
    const login = await request('login', { 'x-asset-access': process.env.ASSET_IMPORT_ACCESS });
    assert.equal(login.body.authenticated, true);
    const setCookie = login.headers['Set-Cookie'];
    assert.match(setCookie, /HttpOnly; Secure; SameSite=Strict; Max-Age=2592000/);
    const cookie = setCookie.split(';')[0];
    assert.equal((await request('session', { cookie })).body.authenticated, true);
    assert.equal((await request('session', { cookie: cookie + 'x' })).body.authenticated, false);
    for (const token of [signed('session', Date.now() - 1000), signed('extract', Date.now() + 10000)]) {
      assert.equal((await request('session', { cookie: '__Host-asset-session=' + token })).body.authenticated, false);
    }
    assert.equal((await request('session', { cookie, 'x-asset-request': undefined })).statusCode, 401);
    assert.equal((await request('logout', { cookie, origin: 'https://other.example' })).statusCode, 403);
    assert.equal((await request('extract')).statusCode, 401);
    assert.equal((await request('login', {}, '{')).statusCode, 400);
    const logout = await request('logout', { cookie });
    assert.match(logout.headers['Set-Cookie'], /Max-Age=0/);
    assert.equal(logout.body.authenticated, false);
    process.env.ASSET_IMPORT_ACCESS_SHA256 = createHash('sha256').update(process.env.ASSET_IMPORT_ACCESS).digest('hex');
    assert.equal((await request('login', { 'x-asset-access': process.env.ASSET_IMPORT_ACCESS })).body.authenticated, true);
    process.env.ASSET_IMPORT_SECRET = 'rotated-secret-'.repeat(4);
    assert.equal((await request('session', { cookie })).body.authenticated, false);
  } finally {
    for (const name of names) {
      if (prior[name] === undefined) delete process.env[name];
      else process.env[name] = prior[name];
    }
  }
});
