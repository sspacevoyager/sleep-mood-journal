async function req(method, url, body) {
  let r;
  try {
    r = await fetch(url, {
      method,
      credentials: 'same-origin',
      headers: { 'Content-Type': 'application/json', 'X-Requested-With': 'sleep-app' },
      body: body === undefined ? undefined : JSON.stringify(body)
    });
  } catch {
    // fetch only rejects when the request never got a response: offline, DNS, server down
    throw Object.assign(new Error('You appear to be offline.'), { network: true });
  }
  const data = await r.json().catch(() => null);
  if (!r.ok) {
    const err = new Error(data?.error || `Request failed (${r.status})`);
    err.status = r.status;
    throw err;
  }
  return data;
}

export const send = op => req(op.method, op.url, op.body);

export const api = {
  get: url => req('GET', url),
  put: (url, body) => req('PUT', url, body),
  post: (url, body) => req('POST', url, body ?? {}),
  del: url => req('DELETE', url)
};
