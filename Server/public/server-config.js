/** The same public-config request is used at startup and on online recovery.
 * Keep each call uncached and independently bounded; callers own UI and retry. */
export async function fetchServerConfig({
  fetchImpl = globalThis.fetch,
  signalAfter = milliseconds => AbortSignal.timeout(milliseconds)
} = {}) {
  const response = await fetchImpl('/api/config', { cache: 'no-store', signal: signalAfter(5000) });
  if (!response.ok) throw new Error('config unavailable');
  return response.json();
}
