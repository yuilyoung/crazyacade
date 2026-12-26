const loopback = new Set(['127.0.0.1', 'localhost', '[::1]']);

/** Only absolute origins from a trusted build or server setting. No paths, credentials or wildcards. */
export function checkedOrigin(value, secureProtocol = 'https:') {
  const origin = new URL(value);
  const localProtocol = secureProtocol === 'wss:' ? 'ws:' : 'http:';
  const local = origin.protocol === localProtocol && loopback.has(origin.hostname);
  if ((!local && origin.protocol !== secureProtocol) || origin.host.includes('*') ||
      (value !== origin.origin && value !== origin.origin + '/')) {
    throw new TypeError('Expected a secure origin or a loopback development origin');
  }
  return origin.origin;
}

/** Package settings come only from deployment.js, never an invitation or local storage. */
export function gameEndpoints(href, deployment) {
  const page = new URL(href);
  if (deployment === null) {
    return Object.freeze({
      apiUrl: path => path,
      socketOrigin: (page.protocol === 'https:' ? 'wss://' : 'ws://') + page.host,
      publicHref: href, emailHref: href
    });
  }
  const api = checkedOrigin(deployment.apiOrigin);
  const publicOrigin = checkedOrigin(deployment.publicOrigin);
  const email = checkedOrigin(deployment.emailReturnOrigin ?? publicOrigin);
  return Object.freeze({
    apiUrl: path => api + path,
    socketOrigin: checkedOrigin(deployment.socketOrigin, 'wss:'),
    publicHref: publicOrigin + '/', emailHref: email + '/'
  });
}
