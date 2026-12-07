// Jednotný HTTP stav chyb a limity pro JSON i binární přílohy.
export function fail(status, message) {
  throw Object.assign(new Error(message), { status });
}

export async function bytes(req, limit) {
  let length = 0;
  const chunks = [];
  for await (const chunk of req) {
    length += chunk.length;
    if (length > limit) fail(413, 'Požadavek je příliš velký.');
    chunks.push(chunk);
  }
  return Buffer.concat(chunks, length);
}

export async function body(req) {
  if (!/^application\/json(?:;|$)/i.test(req.headers['content-type'] || '')) fail(415, 'Požadavek musí obsahovat JSON.');
  const content = await bytes(req, 32_768);
  try {
    const data = JSON.parse(content.toString());
    if (data && typeof data === 'object' && !Array.isArray(data)) return data;
  } catch { /* Invalid JSON is handled below. */ }
  fail(400, 'Požadavek má neplatný formát.');
}
