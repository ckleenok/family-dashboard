import { test } from 'node:test';
import assert from 'node:assert/strict';
import { createHash, createHmac } from 'node:crypto';
import handler from '../api/asset-import.js';
import { applyBalanceCorrections, reviewAssetImport, filterSmallBalances, deduplicateImageEntries, reconcileImageReading } from '../lib/asset-import.mjs';
import { logoRegion, accountRowRegion } from '../public/assets/image-regions.mjs';

test('the reported 214,769,255 versus 247,738,866 mismatch cannot be approved by account mapping alone', () => {
  const entry = { id: 0, label: '미래 연금', balance: 214769255, currency: 'KRW', suggestedId: 2 };
  const reading = { label: '연금', balance: 247738866, currency: 'KRW', sameAccount: true, singleAccount: true, uncertain: false };
  const mismatched = reconcileImageReading(entry, reading);
  assert.equal(mismatched.balance, null);
  assert.equal(mismatched.verification, 'review');
  assert.equal(mismatched.suggestedId, undefined);
  const accounts = [{ id: 2, label: '미래 연금', balance: 210000000 }];
  assert.equal(reviewAssetImport(accounts, [{ ...mismatched, confirmedAccountId: 2 }]).readyForApproval, false);
  const [manual] = applyBalanceCorrections([mismatched], [247738866]);
  assert.equal(reviewAssetImport(accounts, [{ ...manual, confirmedAccountId: 2 }]).readyForApproval, true);
  const same = { ...reading, balance: entry.balance };
  assert.equal(reconcileImageReading(entry, same).verification, 'verified');
  for (const unsafe of [{ ...same, sameAccount: false }, { ...same, singleAccount: false },
    { ...same, uncertain: true }, { ...same, currency: 'USD' }, { ...same, balance: null }]) {
    assert.equal(reconcileImageReading(entry, unsafe).verification, 'review');
  }
});

test('API separates screenshot reads, signs crop checks, and blocks incomplete or mismatched verification', async () => {
  const names = ['ASSET_IMPORT_SECRET', 'ASSET_IMPORT_ACCESS', 'ASSET_IMPORT_ACCESS_SHA256', 'ASSET_IMPORT_SCRIPT_URL', 'OPENAI_API_KEY'];
  const prior = Object.fromEntries(names.map(name => [name, process.env[name]]));
  const originalFetch = globalThis.fetch;
  process.env.ASSET_IMPORT_SECRET = 'test-signing-secret-'.repeat(3);
  process.env.ASSET_IMPORT_ACCESS = 'test1234';
  process.env.ASSET_IMPORT_SCRIPT_URL = 'https://script.google.com/macros/s/test/exec';
  process.env.OPENAI_API_KEY = 'test-only';
  delete process.env.ASSET_IMPORT_ACCESS_SHA256;
  const png = suffix => 'data:image/png;base64,' + Buffer.from('89504e470d0a1a0a' + suffix, 'hex').toString('base64');
  const images = [png('00'), png('01')];
  const accounts = [{ id: 2, label: '연금', balance: 210000000 }, { id: 3, label: 'CMA', balance: 300000 }];
  let reads = 0;
  globalThis.fetch = async (url, options) => {
    if (String(url).startsWith('https://script.google.com')) {
      const action = JSON.parse(JSON.parse(options.body).payload).action;
      assert.equal(action, 'snapshot', 'verification must not write to the sheet');
      return Response.json({ ok: true, revision: 'v1', accounts });
    }
    assert.equal(url, 'https://api.openai.com/v1/responses');
    const body = JSON.parse(options.body);
    assert.equal(body.model, 'gpt-4.1');
    const content = body.input[0].content;
    let output;
    if (body.text.format.name === 'account_balances') {
      reads++;
      assert.equal(content.filter(item => item.type === 'input_image').length, 1);
      const index = images.indexOf(content.find(item => item.type === 'input_image').image_url);
      output = { entries: [{ label: index === 0 ? '연금' : 'CMA', balance: index === 0 ? 214769255 : 300001,
        currency: 'KRW', uncertain: false, row: { imageIndex: 0, x: 0, y: 0, width: 1000, height: 1000 }, icon: null }], totals: [] };
    } else {
      assert.equal(content.filter(item => item.type === 'input_image').length, 2);
      assert.ok(!content.filter(item => item.type === 'input_text').some(item => item.text.includes('214769255')));
      output = { readings: [
        { id: 0, label: '연금', balance: 247738866, currency: 'KRW', uncertain: false, sameAccount: true, singleAccount: true },
        { id: 1, label: 'CMA', balance: 300001, currency: 'KRW', uncertain: false, sameAccount: true, singleAccount: true },
      ] };
    }
    return Response.json({ status: 'completed', output: [{ content: [{ type: 'output_text', text: JSON.stringify(output) }] }] });
  };
  async function request(body) {
    const res = { code: 200, setHeader() {}, status(code) { this.code = code; return this; }, json(value) { this.body = value; } };
    await handler({ method: 'POST', headers: { 'x-asset-access': 'test1234' }, body }, res);
    return res;
  }
  try {
    const extracted = await request({ stage: 'extract', images });
    assert.equal(extracted.code, 200);
    assert.equal(reads, 2);
    assert.equal(extracted.body.entries[1].row.imageIndex, 1);
    assert.equal((await request({ stage: 'review', token: extracted.body.token, mapping: [2, 3] })).code, 409);
    const verified = await request({ stage: 'verify-images', token: extracted.body.token, entryIds: [0, 1], images });
    assert.equal(verified.code, 200);
    assert.equal(verified.body.entries[0].balance, null);
    assert.equal(verified.body.entries[1].verification, 'verified');
    const review = await request({ stage: 'review', token: verified.body.token, mapping: [2, 3], corrections: [null, null] });
    assert.equal(review.body.readyForApproval, false);
    assert.equal(review.body.token, null);
    const corrected = await request({ stage: 'review', token: verified.body.token, mapping: [2, 3], corrections: [247738866, null] });
    assert.equal(corrected.body.readyForApproval, true);
    assert.ok(corrected.body.token);
  } finally {
    globalThis.fetch = originalFetch;
    for (const name of names) {
      if (prior[name] === undefined) delete process.env[name];
      else process.env[name] = prior[name];
    }
  }
});

test('account previews use full image width and include the whole icon with vertical padding', () => {
  const dimensions = [{ width: 1000, height: 2000 }, { width: 600, height: 1200 }];
  const row = { imageIndex: 0, x: 300, y: 200, width: 200, height: 40 };
  const icon = { imageIndex: 0, x: 20, y: 220, width: 60, height: 50 };
  const region = accountRowRegion(row, icon, dimensions);
  assert.equal(region.x, 0);
  assert.equal(region.width, 1000);
  assert.ok(region.y < 400);
  assert.ok(region.y + region.height > 540);
  assert.equal(accountRowRegion(row, { ...icon, imageIndex: 1 }, dimensions).imageIndex, 0);
  const edge = accountRowRegion({ imageIndex: 0, x: 0, y: 990, width: 1000, height: 10 }, null, dimensions);
  assert.equal(edge.y + edge.height, 2000);
  assert.equal(accountRowRegion(null, icon, dimensions).width, 1000);
  assert.equal(accountRowRegion(null, null, dimensions), null);
});

test('overlapping screenshots merge identical entries and remap statement components', () => {
  const a = { label: 'CMA 계좌', balance: 200001, currency: 'KRW', uncertain: false, icon: null };
  const icon = { imageIndex: 1, x: 10, y: 10, width: 20, height: 20 };
  const b = { label: '예금', balance: 300000, currency: 'KRW', uncertain: false };
  const row = { imageIndex: 1, x: 0, y: 10, width: 1000, height: 80 };
  const entries = [a, b, { ...a, label: ' cma  계좌 ', uncertain: true, icon, row }, { ...b }];
  const totals = [{ label: 'total', amount: 500001, entryIndexes: [2, 3] }];
  const result = deduplicateImageEntries(entries, totals);
  assert.equal(result.duplicateCount, 2);
  assert.equal(result.entries.length, 2);
  assert.equal(result.entries[0].uncertain, true);
  assert.deepEqual(result.entries[0].icon, icon);
  assert.deepEqual(result.entries[0].row, row);
  assert.deepEqual(result.totals[0].entryIndexes, [0, 1]);
  assert.equal(a.icon, null);
  assert.equal(a.uncertain, false);
  const matched = result.entries.map((entry, index) => ({ ...entry, confirmedAccountId: index + 1 }));
  assert.equal(reviewAssetImport([{ id: 1, label: 'a', balance: 0 }, { id: 2, label: 'b', balance: 0 }], matched,
    [{ id: 0, total: result.totals[0].amount, accountIds: [1, 2] }]).readyForApproval, true);
});

test('different balances, currencies, labels and unreadable entries are preserved', () => {
  const entry = { label: 'CMA', balance: 200000, currency: 'KRW' };
  const entries = [entry, { ...entry, balance: 200001 }, { ...entry, currency: 'USD' },
    { ...entry, label: '예금' }, { ...entry, balance: null }, { ...entry, balance: null }];
  assert.equal(deduplicateImageEntries(entries).entries.length, entries.length);
  const result = deduplicateImageEntries([entry, { ...entry }], [{ amount: 200000, entryIndexes: [0, 1, 99] }]);
  assert.deepEqual(result.totals[0].entryIndexes, [0, -1]);
});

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
  assert.deepEqual(logoRegion({ imageIndex: 1, x: 0, y: 100, width: 1000, height: 100 }, dimensions),
    { imageIndex: 1, x: 0, y: 120, width: 600, height: 120 });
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
