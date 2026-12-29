import { checkedOrigin } from '../public/game-endpoints.js';
import { accountMethods } from './account-http.js';

/** Opt-in transport policy. Account and game authentication remain mandatory. */
export function packagedUiPolicy(env) {
  const ui = env.PACKAGED_UI_ORIGIN ? checkedOrigin(env.PACKAGED_UI_ORIGIN) : null;
  function preflight(req, res, path, respond) {
    if (!ui || req.headers.origin !== ui) return false;
    const methods = path === '/api/config' || path === '/api/leaderboard'
      ? ['GET', 'HEAD'] : accountMethods(path);
    if (!methods) return false;
    const options = req.method === 'OPTIONS';
    const method = options ? req.headers['access-control-request-method'] : req.method;
    if (!methods.includes(method)) return false;
    const headers = req.headers['access-control-request-headers'];
    if (options && headers && headers.split(',').some(name => !/^(authorization|content-type)$/i.test(name.trim()))) {
      respond(403, 'Unsupported headers');
      return true;
    }
    res.setHeader('Vary', 'Origin');
    res.setHeader('Access-Control-Allow-Origin', ui);
    if (!options) return false;
    res.setHeader('Access-Control-Allow-Methods', method);
    res.setHeader('Access-Control-Allow-Headers', 'Authorization, Content-Type');
    respond(204, '');
    return true;
  }

  // Keep same-host browsers and non-browser game clients working when the app is enabled.
  function allowSocket({ origin, req }) {
    if (!ui || origin === undefined || origin === ui) return true;
    const host = req.headers.host;
    return Boolean(host && (origin === 'https://' + host || origin === 'http://' + host));
  }
  return { preflight, allowSocket };
}
