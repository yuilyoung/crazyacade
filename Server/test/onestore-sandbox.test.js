import test from 'node:test';
import assert from 'node:assert/strict';
import { createOneStoreSandbox } from '../src/onestore-sandbox.js';

const config = {clientId:'arena-app', clientSecret:'fixture-secret', productId:'arena_skin_01'};
const intent = {purchaseToken:'order_token-1', expectedPayload:'intent_01'};
const row = {purchaseId:'order_01',developerPayload:'intent_01',purchaseState:0,consumptionState:0,acknowledgeState:0,quantity:1};
function fixture(purchase = row, access = {client_id:'arena-app',access_token:'fixture-access',token_type:'bearer'}) {
  const calls = [];
  const client = createOneStoreSandbox({...config, fetchImpl:async (url, options) => {
    calls.push([String(url),options]);
    return Response.json(calls.length === 1 ? access : purchase);
  }});
  return {client,calls};
}

test('reads one managed product through the fixed sandbox only', async () => {
  const {client,calls} = fixture();
  assert.deepEqual(await client.readPurchase(intent), {purchaseId:'order_01',status:'purchased',acknowledged:false});
  assert.deepEqual(calls.map(([url,options]) => [url,options.method,options.redirect]), [
    ['https://sbpp.onestore.net/v7/oauth/token','POST','error'],
    ['https://sbpp.onestore.net/v7/apps/arena-app/purchases/inapp/products/arena_skin_01/order_token-1','GET','error']
  ]);
  assert.equal(calls[0][1].body.get('grant_type'),'client_credentials');
  assert.equal(calls[0][1].body.get('client_secret'),'fixture-secret');
  assert.equal(calls[1][1].headers.Authorization,'Bearer fixture-access');
  assert.deepEqual(calls.map(([,options]) => options.headers['x-market-code']),
    ['MKT_ONE','MKT_ONE']);
});

test('distinguishes a cancellation from a purchase and rejects mismatched data', async () => {
  assert.equal((await fixture({...row,purchaseState:1}).client.readPurchase(intent)).status,'cancelled');
  for (const change of [{developerPayload:'other-user'}, {quantity:2}, {consumptionState:1}, {purchaseState:3}, {acknowledgeState:'0'}, {purchaseId:''}]) {
    await assert.rejects(fixture({...row,...change}).client.readPurchase(intent), /invalid purchase/);
  }
});

test('rejects invalid inputs before traffic, and refuses a token for a different app', async () => {
  const {client,calls} = fixture();
  await assert.rejects(client.readPurchase({...intent,purchaseToken:'../other'}), /invalid purchase input/);
  assert.equal(calls.length,0);
  const other = fixture(row,{client_id:'other-app',access_token:'fixture-access',token_type:'bearer'});
  await assert.rejects(other.client.readPurchase(intent),/invalid access token/);
  assert.equal(other.calls.length,1);
});

test('does not echo credentials or response detail in upstream errors', async () => {
  const client = createOneStoreSandbox({...config,fetchImpl:async () => { throw new Error('fixture-secret'); }});
  await assert.rejects(client.readPurchase(intent), {message:'ONE store sandbox unavailable'});
});
