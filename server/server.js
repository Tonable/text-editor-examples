/**
 * Example server
 * ==============
 *
 * One process that:
 *   - proxies the UI's tone checks to the Tonable API at /api/tonable,
 *     adding the brand and a service account token (tonableProxy.js,
 *     serviceAccountAuth.js), and
 *   - serves the UI: the built files in production, or through Vite (with hot
 *     reload) in development, on the same port.
 *
 * Configuration is from environment variables; see env.js and the README.
 */

import http from 'node:http';
import path from 'node:path';
import express from 'express';

import env from './env.js';
import { createTokenProvider, loadServiceAccountKey } from './serviceAccountAuth.js';
import { createTonableProxy } from './tonableProxy.js';

const {
  NODE_ENV, PORT, KEEP_ALIVE_TIMEOUT, API_URL, BRAND_ID,
  AUTH_URL, AUTH_KEY_PATH, AUTH_KEY_JSON, AUTH_SCOPE,
} = env;

const getToken = createTokenProvider({
  authUrl: AUTH_URL,
  serviceAccountKey: await loadServiceAccountKey({ keyJson: AUTH_KEY_JSON, keyPath: AUTH_KEY_PATH }),
  scope: AUTH_SCOPE,
});

const app = express();
app.disable('x-powered-by');

const server = http.createServer(app);
server.keepAliveTimeout = KEEP_ALIVE_TIMEOUT * 1000;

app.use('/api/tonable', createTonableProxy({ apiUrl: API_URL, brandId: BRAND_ID, getToken }));

if (NODE_ENV === 'production') {
  app.use(express.static(path.join(import.meta.dirname, '../dist'), { maxAge: '5m' }));
} else {
  // Development: serve the UI through Vite, so the app and proxy share one port.
  const { createServer } = await import('vite');
  const vite = await createServer({
    server: { middlewareMode: true, hmr: { server } },
    appType: 'spa',
  });
  app.use(vite.middlewares);
}

server.listen(PORT, () => {
  console.info(`Running on http://localhost:${PORT} (${NODE_ENV})`);

  // Surface key or authentication misconfiguration at startup rather than on first use.
  getToken()
    .then(() => console.info(`Got a service account token from ${AUTH_URL}`))
    .catch((error) => console.error(error.message));
});
