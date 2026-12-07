export async function request(path, method, payload, signal) {
  const headers = method === 'GET' ? {} : { 'X-Maturak-Request': '1' };
  const file = payload instanceof File;
  if (file) {
    headers['Content-Type'] = 'application/octet-stream';
    headers['X-Maturak-Filename'] = encodeURIComponent(payload.name);
  } else if (payload !== undefined) headers['Content-Type'] = 'application/json';
  let response;
  try {
    response = await fetch(`/api${path}`, { method, headers, body: file ? payload : JSON.stringify(payload), signal });
  } catch {
    signal?.throwIfAborted();
    throw new Error('Spojení se serverem se přerušilo. Zkuste to znovu.');
  }
  const result = await response.json();
  signal?.throwIfAborted();
  if (!response.ok) throw Object.assign(new Error(result.error), { status: response.status });
  return result;
}
