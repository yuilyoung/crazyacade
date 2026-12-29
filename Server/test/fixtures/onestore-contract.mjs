// Fictional destination and app identity for offline tests only. No live or sandbox client.
const origin = 'https://onestore-contract.invalid';
const clientId = 'arena-app';
const productId = 'arena_skin_01';
const clientSecret = 'fixture-secret';
const market = 'MKT_ONE';
const identifier = (value, max) => typeof value === 'string' &&
  value.length <= max && /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(value);

export function createOneStoreFixture(mockRequest) {
  if (typeof mockRequest !== 'function') throw new TypeError('mock transport required');
  async function json(path, request) {
    try {
      const response = await mockRequest(origin + path, {
        ...request,
        headers:{...request.headers, 'x-market-code':market},
        redirect:'error',
        signal:AbortSignal.timeout(5000)
      });
      if (response.ok) return await response.json();
    } catch {
      // Never propagate the transport body or URL.
    }
    throw new Error('fixture response unavailable');
  }
  return Object.freeze({
    async inspectFixture({purchaseToken,expectedPayload}) {
      if (!identifier(purchaseToken,20) || !identifier(expectedPayload,200)) {
        throw new TypeError('invalid purchase input');
      }
      const access = await json('/v7/oauth/token',{
        method:'POST',
        headers:{'Content-Type':'application/x-www-form-urlencoded'},
        body:new URLSearchParams({grant_type:'client_credentials',client_id:clientId,client_secret:clientSecret})
      });
      if (access?.client_id !== clientId || access.token_type !== 'bearer' ||
          !identifier(access.access_token,36)) {
        throw new Error('invalid access token');
      }
      const item = await json('/v7/apps/' + encodeURIComponent(clientId) + '/purchases/inapp/products/' +
        encodeURIComponent(productId) + '/' + encodeURIComponent(purchaseToken), {
        method:'GET',
        headers:{Authorization:'Bearer ' + access.access_token, 'Content-Type':'application/json'}
      });
      if (!identifier(item?.purchaseId,20) || item.developerPayload !== expectedPayload ||
          ![0,1].includes(item.purchaseState) || item.consumptionState !== 0 ||
          ![0,1].includes(item.acknowledgeState) || item.quantity !== 1) {
        throw new Error('invalid purchase');
      }
      return Object.freeze({
        purchaseId:item.purchaseId,
        status:item.purchaseState === 0 ? 'purchased' : 'cancelled',
        acknowledged:item.acknowledgeState === 1
      });
    }
  });
}
