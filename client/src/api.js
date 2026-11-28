async function req(method, url, body) {
  const r = await fetch(url, {
    method,
    credentials: 'same-origin',
    headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sleep-app' },
    body: body === undefined ? undefined : JSON.stringify(body)
  });
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const err = new Error(data?.error || `Request failed (${r.status})`);
    err.status = r.status;
    throw err;
  }
  return data;
}

export const api = {
  get: url => req('GET', url),
  put: (url, body) => req('PUT', url, body),
  post: (url, body) => req('POST', url, body ?? {}),
  del: url => req('DELETE', url)
};
