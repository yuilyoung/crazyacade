import test from 'node:test';
import assert from 'node:assert/strict';
import { createOneStoreFixture } from './fixtures/onestore-contract.mjs';

const intent = {purchaseToken:'order_token-1', expectedPayload:'intent_01'};
const row = {purchaseId:'order_01',developerPayload:'intent_01',purchaseState:0,consumptionState:0,acknowledgeState:0,quantity:1};
function fixture(purchase = row, access = {client_id:'arena-app',access_token:'fixture-access',token_type:'bearer'}) {
  const calls = [];
  const client = createOneStoreFixture(async (url, options) => {
    calls.push([String(url),options]);
    return Response.json(calls.length === 1 ? access : purchase);
  });
  return {client,calls};
}

test('models a single managed product with only the injected offline responder', async () => {
  const {client,calls} = fixture();
  assert.deepEqual(await client.inspectFixture(intent), {purchaseId:'order_01',status:'purchased',acknowledged:false});
  assert.deepEqual(calls.map(([url,options]) => [url,options.method,options.redirect]), [
    ['https://onestore-contract.invalid/v7/oauth/token','POST','error'],
    ['https://onestore-contract.invalid/v7/apps/arena-app/purchases/inapp/products/arena_skin_01/order_token-1','GET','error']
  ]);
  assert.equal(calls[0][1].body.get('grant_type'),'client_credentials');
  assert.equal(calls[0][1].body.get('client_secret'),'fixture-secret');
  assert.equal(calls[0][1].body.get('client_id'),'arena-app');
  assert.equal(calls[0][1].headers.Authorization,undefined);
  assert.equal(calls[1][1].body,undefined);
  assert.ok(calls.every(([url,request]) => !url.includes('fixture-secret') &&
    !JSON.stringify(request.headers).includes('fixture-secret')));
  assert.equal(calls[1][1].headers.Authorization,'Bearer fixture-access');
  assert.deepEqual(calls.map(([,options]) => options.headers['x-market-code']),
    ['MKT_ONE','MKT_ONE']);
});

test('distinguishes a cancellation from a purchase and rejects mismatched data', async () => {
  assert.equal((await fixture({...row,purchaseState:1}).client.inspectFixture(intent)).status,'cancelled');
  for (const change of [{developerPayload:'other-user'}, {quantity:2}, {consumptionState:1}, {purchaseState:3}, {acknowledgeState:'0'}, {purchaseId:''}]) {
    await assert.rejects(fixture({...row,...change}).client.inspectFixture(intent), /invalid purchase/);
  }
});

test('rejects invalid inputs before traffic, and refuses a token for a different app', async () => {
  const {client,calls} = fixture();
  await assert.rejects(client.inspectFixture({...intent,purchaseToken:'../other'}), /invalid purchase input/);
  assert.equal(calls.length,0);
  const other = fixture(row,{client_id:'other-app',access_token:'fixture-access',token_type:'bearer'});
  await assert.rejects(other.client.inspectFixture(intent),/invalid access token/);
  assert.equal(other.calls.length,1);
});

test('does not echo credentials or response detail in upstream errors', async () => {
  const client = createOneStoreFixture(async () => { throw new Error('fixture-secret'); });
  await assert.rejects(client.inspectFixture(intent), {message:'fixture response unavailable'});
});

test('requires a mock transport even when the runtime provides global fetch', () => {
  assert.throws(() => createOneStoreFixture(), /mock transport required/);
});

test('reports prior acknowledgement with no follow-up call', async () => {
  const {client,calls} = fixture({...row,acknowledgeState:1});
  assert.deepEqual(await client.inspectFixture(intent),
    {purchaseId:'order_01',status:'purchased',acknowledged:true});
  assert.equal(calls.length,2);
});

test('a failed detail lookup or unreadable reply exposes only a fixed message', async () => {
  for (const status of [503,200]) {
    let count = 0;
    const client = createOneStoreFixture(async () => {
      if (++count === 1) return Response.json({client_id:'arena-app',token_type:'bearer',access_token:'fixture-access'});
      return new Response('mock-detail-not-for-display', {status});
    });
    await assert.rejects(client.inspectFixture(intent), {message:'fixture response unavailable'});
    assert.equal(count,2);
  }
});
