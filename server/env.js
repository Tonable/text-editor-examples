const {
  NODE_ENV = 'development',
  PORT = '3020',
  KEEP_ALIVE_TIMEOUT = '620',

  // The brand to check against, provided by Tonable.
  BRAND_ID,

  // The service account key issued by Tonable: a path to the file, or its contents.
  AUTH_KEY_PATH,
  AUTH_KEY_JSON,
  // Optional OAuth scopes to request (default 'openid').
  AUTH_SCOPE,
} = process.env;

// Tonable's production API (base URL, without /v1) and authentication.
const API_URL = 'https://api.tonable.ai';
const AUTH_URL = 'https://auth.tonable.ai';

const missing = BRAND_ID ? [] : ['BRAND_ID'];

if (!AUTH_KEY_PATH && !AUTH_KEY_JSON) missing.push('AUTH_KEY_PATH or AUTH_KEY_JSON');

if (missing.length) {
  throw new Error(`Missing environment variables: ${missing.join(', ')}`);
}

export default {
  NODE_ENV,
  PORT: Number(PORT),
  KEEP_ALIVE_TIMEOUT: Number(KEEP_ALIVE_TIMEOUT),
  API_URL,
  BRAND_ID,
  AUTH_URL,
  AUTH_KEY_PATH,
  AUTH_KEY_JSON,
  AUTH_SCOPE: AUTH_SCOPE || undefined,
};
