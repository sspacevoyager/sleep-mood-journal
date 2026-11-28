/**
 * Queue of writes made while offline, replayed in order when the connection returns.
 * Every write the app makes is idempotent (PUT/DELETE by key, check-ins keyed by a client id),
 * so replaying is safe, and a newer write to the same URL replaces an older queued one.
 */
export function createOutbox(storage, key = 'outbox.v1') {
  const read = () => { try { return JSON.parse(storage.getItem(key)) || []; } catch { return []; } };
  const write = ops => { try { ops.length ? storage.setItem(key, JSON.stringify(ops)) : storage.removeItem(key); } catch {} };

  return {
    list: read,
    size: () => read().length,
    clear: () => write([]),
    add(op) {
      const ops = read().filter(o => o.url !== op.url);
      ops.push({ method: op.method, url: op.url, body: op.body, at: Date.now() });
      write(ops);
    },
    /**
     * Sends queued writes in order. Stops at the first network failure or 401 (to retry later),
     * drops writes the server rejects as invalid (4xx), and returns a summary.
     */
    async flush(send) {
      let sent = 0, dropped = 0, stopped = null;
      for (const op of read()) {
        try { await send(op); sent++; }
        catch (e) {
          if (e.network || e.status === 401 || e.status === 408 || e.status === 429 || e.status >= 500) { stopped = e; break; }
          dropped++;
        }
        write(read().filter(o => !(o.url === op.url && o.at === op.at)));
      }
      return { sent, dropped, remaining: read().length, stopped };
    }
  };
}

export const isNetworkError = e => !!e?.network;
