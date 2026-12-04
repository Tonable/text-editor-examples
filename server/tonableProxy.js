/**
 * Tonable API proxy
 * =================
 *
 * An Express router that forwards the browser's tone-check requests to the
 * Tonable API, adding the two things the browser must never hold:
 *
 *   - the brand ID (which brand's tone of voice to check against), and
 *   - a machine-to-machine access token for the Tonable API (see serviceAccountAuth.js).
 *
 * Usage
 * -----
 *   app.use('/api/tonable', createTonableProxy({ apiUrl, brandId, getToken }));
 *
 * Then point the editor plugin at it: `apiUrl: '/api/tonable'` (TinyMCE:
 * `tonable_api_url`). See src/editors/.
 *
 * Endpoints
 * ---------
 *   POST /check/reply  →  POST {apiUrl}/v1/check/reply
 *
 *   Request body (JSON), passed through unchanged:
 *     draft, selection, previousSuggestions, messages, contextMetadata,
 *     include, textFormat, stream
 *   Any other field is dropped, and `brandId` is always set from config.
 *
 *   Response: the API's status, content type and body, passed straight back.
 *     - stream: false → one JSON body.
 *     - stream: true  → server-sent events, forwarded as they arrive.
 *     - API errors    → the API's JSON error body, { errors: [{ code, message }] }.
 *     - API unreachable or token failure → 502 with the same error shape,
 *       code UPSTREAM_ERROR.
 *
 *   If the browser disconnects (e.g. a dialog is closed mid-check), the
 *   request to the API is cancelled too, which stops the model run.
 *
 * Security
 * --------
 * Only the endpoints and fields listed in ROUTES are forwarded, so this can't
 * be used as an open proxy to the API. It does not authenticate its callers:
 * in a real host app, mount it behind that app's own login and rate limiting,
 * because anyone who can reach it is using your service account.
 */

import { Readable } from 'node:stream';
import { pipeline } from 'node:stream/promises';
import express from 'express';

/**
 * The endpoints forwarded, and the request body fields each accepts.
 * Add an entry here to expose another Tonable API endpoint.
 */
const ROUTES = {
  '/check/reply': {
    upstreamPath: '/v1/check/reply',
    fields: ['draft', 'selection', 'previousSuggestions', 'messages', 'contextMetadata', 'include', 'textFormat', 'stream'],
  },
};

/** Copies only the allowed fields that are present. */
const pick = (body, fields) => Object.fromEntries(fields
  .filter((field) => body?.[field] !== undefined)
  .map((field) => [field, body[field]]));

const upstreamError = (res) => res.status(502).json({
  errors: [{ code: 'UPSTREAM_ERROR', message: 'Could not reach the Tonable API' }],
});

/**
 * Creates the proxy router.
 *
 * @param {object} options
 * @param {string} options.apiUrl  Tonable API base URL, without /v1 and with
 *   no trailing slash, e.g. https://api.tonable.ai
 * @param {string} options.brandId  Brand to check against.
 * @param {() => Promise<string>} options.getToken  Resolves to a valid access
 *   token for the Tonable API. Called per request, so it should cache (as
 *   createTokenProvider in serviceAccountAuth.js does).
 * @returns {import('express').Router}
 */
export const createTonableProxy = ({ apiUrl, brandId, getToken }) => {
  const router = express.Router();

  router.use(express.json({ limit: '1mb' }));

  Object.entries(ROUTES).forEach(([path, { upstreamPath, fields }]) => {
    router.post(path, async (req, res) => {
      // Cancels the API request if the browser goes away before we finish.
      const upstreamAbort = new AbortController();
      res.on('close', () => {
        if (!res.writableFinished) upstreamAbort.abort();
      });

      try {
        const token = await getToken();

        const upstream = await fetch(`${apiUrl}${upstreamPath}`, {
          method: 'POST',
          headers: {
            'Content-Type': 'application/json',
            Authorization: `Bearer ${token}`,
          },
          body: JSON.stringify({ ...pick(req.body, fields), brandId }),
          signal: upstreamAbort.signal,
        });

        // Mirror the API's response: status, content type and body.
        const contentType = upstream.headers.get('content-type') ?? 'application/json';
        res.status(upstream.status);
        res.type(contentType);

        if (contentType.includes('text/event-stream')) {
          // Send headers now and tell any reverse proxy (e.g. nginx) not to
          // buffer, so each event reaches the browser as soon as it arrives.
          res.set({ 'Cache-Control': 'no-cache', 'X-Accel-Buffering': 'no' });
          res.flushHeaders();
        }

        // pipeline, unlike .pipe(), handles errors on either side (such as
        // the browser disconnecting mid-stream) instead of crashing the
        // process with an unhandled stream error.
        await pipeline(Readable.fromWeb(upstream.body), res);
      } catch (error) {
        // The browser went away: there's nobody to respond to.
        if (upstreamAbort.signal.aborted) return;

        console.error(`Tonable proxy ${path} failed:`, error.message);

        // Once the response has started (mid-stream), an error status can't
        // be sent; closing the connection tells the browser it failed.
        if (res.headersSent) {
          res.destroy();
          return;
        }
        upstreamError(res);
      }
    });
  });

  return router;
};
