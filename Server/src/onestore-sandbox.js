const origin = 'https://sbpp.onestore.net';
const market = 'MKT_GLB';
const identifier = (value, max) => typeof value === 'string' &&
  value.length <= max && /^[A-Za-z0-9_-][A-Za-z0-9._-]*$/.test(value);

// Isolated, read-only test adapter. No route, grants, acknowledgments, or live origin.
export function createOneStoreSandbox({clientId, clientSecret, productId, fetchImpl = fetch}) {
  if (!identifier(clientId,128) || !identifier(productId,150) ||
      typeof clientSecret !== 'string' || !clientSecret.trim()) {
    throw new TypeError('invalid ONE store sandbox config');
  }
  async function json(path, request) {
    try {
      const response = await fetchImpl(origin + path, {
        ...request,
        headers:{...request.headers, 'x-market-code':market},
        redirect:'error',
        signal:AbortSignal.timeout(5000)
      });
      if (response.ok) return await response.json();
    } catch {
      // Fetch/parse errors can name a URL or include a response; do not expose it.
    }
    throw new Error('ONE store sandbox unavailable');
  }
  return Object.freeze({
    async readPurchase({purchaseToken,expectedPayload}) {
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
