import { Agent, request } from 'node:https';

// Reuse TLS connections to the configured sender. Never retry an ambiguous POST.
const pool = new Agent({ keepAlive: true, maxSockets: 16, maxFreeSockets: 4, timeout: 55000 });
export function sendWithPool(url, { headers, body }) {
  return new Promise((resolve, reject) => {
    const start = performance.now();
    const req = request(url, {
      method: 'POST', agent: pool, signal: AbortSignal.timeout(25000),
      headers: { ...headers, 'content-length': Buffer.byteLength(body) },
    }, response => {
      const status = response.statusCode;
      response.once('error', () => reject(new Error('WhatsApp connection interrupted.')));
      response.once('end', () => {
        console.info('sender-duration', status, Math.round(performance.now() - start), req.reusedSocket);
        resolve({ ok: status >= 200 && status < 300 });
      });
      response.resume();
    });
    req.once('error', () => reject(new Error('WhatsApp connection interrupted. Please try again.')));
    req.end(body);
  });
}
