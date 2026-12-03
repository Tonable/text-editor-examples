/**
 * Machine-to-machine tokens for the Tonable API
 * =============================================
 *
 * Gets access tokens from Tonable's authentication platform without a user
 * logging in, using a service account key issued by Tonable (the OAuth 2.0
 * JWT bearer grant, RFC 7523, also known as "private key JWT"):
 *
 *   1. Sign a short-lived JWT with the service account's private key:
 *        header   { alg: RS256, kid: <keyId> }
 *        payload  { iss: <userId>, sub: <userId>, aud: <authentication URL>, iat, exp }
 *   2. Exchange it at {authentication URL}/oauth/v2/token with
 *        grant_type=urn:ietf:params:oauth:grant-type:jwt-bearer
 *   3. Use the returned access_token as `Authorization: Bearer …` on API calls.
 *
 * Tokens are cached until a minute before they expire, so the authentication
 * platform is called about once per token lifetime, not once per request.
 *
 * Service accounts are issued by Tonable, configured to receive JWT access
 * tokens, which the Tonable API verifies against the authentication
 * platform's published signing keys.
 */

import { createPrivateKey } from 'node:crypto';
import { readFile } from 'node:fs/promises';
import { SignJWT } from 'jose';

const GRANT_TYPE = 'urn:ietf:params:oauth:grant-type:jwt-bearer';

/** Fetch a new token this long before the current one expires. */
const REFRESH_MARGIN_MS = 60_000;

/**
 * Loads a service account key file, as issued by Tonable:
 *   { "type": "serviceaccount", "keyId": "…", "key": "-----BEGIN RSA PRIVATE KEY-----…", "userId": "…" }
 *
 * Pass either the JSON itself (e.g. from a secret in an environment variable)
 * or a path to the file.
 *
 * @param {object} source
 * @param {string} [source.keyJson]
 * @param {string} [source.keyPath]
 * @returns {Promise<{ keyId: string, userId: string, privateKey: import('node:crypto').KeyObject }>}
 * @throws If the JSON isn't a service account key.
 */
export const loadServiceAccountKey = async ({ keyJson, keyPath }) => {
  const {
    type, keyId, key, userId,
  } = JSON.parse(keyJson ?? await readFile(keyPath, 'utf8'));

  if (type !== 'serviceaccount' || !keyId || !key || !userId) {
    throw new Error('Not a service account key: expected type "serviceaccount" with keyId, key and userId');
  }

  // The key is PKCS#1 ("BEGIN RSA PRIVATE KEY"). Node's createPrivateKey
  // reads that as well as PKCS#8, which jose's own importers would require.
  return { keyId, userId, privateKey: createPrivateKey(key) };
};

/**
 * Creates a function that returns a valid access token, fetching a new one
 * only when needed. Concurrent callers share one in-flight token request.
 *
 * @param {object} options
 * @param {string} options.authUrl  Tonable authentication URL, no trailing
 *   slash, e.g. https://auth.tonable.ai. Also the JWT's audience.
 * @param {Awaited<ReturnType<typeof loadServiceAccountKey>>} options.serviceAccountKey
 * @param {string} [options.scope]  OAuth scopes to request. Defaults to
 *   'openid'; Tonable will say if anything else is needed.
 * @returns {() => Promise<string>} getToken
 */
export const createTokenProvider = ({ authUrl, serviceAccountKey, scope = 'openid' }) => {
  const { keyId, userId, privateKey } = serviceAccountKey;

  let cached = null; // { token, expiresAt }
  let inFlight = null; // Promise<{ token, expiresAt }>

  const requestToken = async () => {
    const assertion = await new SignJWT({})
      .setProtectedHeader({ alg: 'RS256', kid: keyId })
      .setIssuer(userId)
      .setSubject(userId)
      .setAudience(authUrl)
      .setIssuedAt()
      .setExpirationTime('5m')
      .sign(privateKey);

    const response = await fetch(`${authUrl}/oauth/v2/token`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
      body: new URLSearchParams({ grant_type: GRANT_TYPE, scope, assertion }),
    });

    const body = await response.json().catch(() => ({}));

    if (!response.ok || !body.access_token) {
      throw new Error(`Token request failed (${response.status}): ${body.error_description ?? body.error ?? 'no access token returned'}`);
    }

    return { token: body.access_token, expiresAt: Date.now() + (body.expires_in * 1000) };
  };

  return async () => {
    if (cached && Date.now() < cached.expiresAt - REFRESH_MARGIN_MS) {
      return cached.token;
    }

    inFlight ??= requestToken()
      .then((fresh) => {
        cached = fresh;
        return fresh;
      })
      .finally(() => {
        inFlight = null;
      });

    return (await inFlight).token;
  };
};
