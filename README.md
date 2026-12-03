# Tonable · TinyMCE example

An agent replying to a customer thread, with Tonable tone checks built into
the TinyMCE reply box:

- **Check reply**: checks the whole reply in the context of the thread and
  shows a score per principle and a suggested version, which you can use in
  one click (undoable).
- **Tone selection**: highlight part of the reply, then click **Tone** (or
  right-click). Accept the suggestion, or ask for another one.

Use the **Stream results** switch in the header to compare the two ways of
getting results:

- **On**: the scores appear first, then the suggestion is written out as the
  model produces it.
- **Off**: the dialog waits, then shows the complete result.

Either way, closing a dialog cancels the request all the way to the API.

The browser never talks to the Tonable API directly. A small Node service
serves the UI and proxies its requests to the API, adding the brand and a
machine-to-machine token from a Tonable service account.

```
browser (Vue + TinyMCE + tonable plugin)
   │  POST /api/tonable/check/reply   (no auth, no brand; stream: true)
   ▼
node service (server/)
   │  + brandId, + Bearer token (Tonable service account, private key JWT)
   ▼
Tonable API  POST /v1/check/reply   → server-sent events, piped straight back
```

## Run it

Tonable gives you two things: your **brand ID** and your **service account
key file** (`*.json`). Keep the key secret, as you would a password.

1. Save the key file as `keys/service-account.json`. (`keys/` is git- and
   docker-ignored.)
2. Set `BRAND_ID` in `dev.sh` to your brand ID, or export it in your shell.
3. Run:

   ```sh
   pnpm install
   ./dev.sh
   ```

The example always uses Tonable's API (`https://api.tonable.ai`) and
authentication (`https://auth.tonable.ai`); there's nothing else to configure.

4. Open http://localhost:3020. The log shows `Got a service account token`
   once the key and authentication are working.

## Configuration

| Variable | |
|---|---|
| `BRAND_ID` | Your brand ID, from Tonable. Added by the server, never sent from the browser |
| `AUTH_KEY_PATH` / `AUTH_KEY_JSON` | The service account key: a file path, or the JSON itself (e.g. from a secret) |
| `AUTH_SCOPE` | Optional: OAuth scopes to request. Default `openid`; only change it if Tonable asks you to |
| `PORT` | Default `3020` |

## Production

```sh
pnpm run build
NODE_ENV=production node server/server.js   # or: docker build .
```

## Code guide

The two pieces another app would reuse are documented in the code itself:

| File | What it is |
|---|---|
| `src/tinymce/tonablePlugin.js` | The TinyMCE plugin. The header covers setup, options, the request it sends, streaming and security. |
| `server/tonableProxy.js` | The proxy. The header covers the endpoint contract, what's forwarded, errors and security. |
| `server/serviceAccountAuth.js` | Service account tokens: the key-signing flow and caching. |
| `server/server.js` | Wires the proxy and the UI together on one port. |

The rest (`src/App.vue`, `src/components/`, `src/thread.js`) is the example
chat screen around the editor.

## Using the plugin in another app

`src/tinymce/tonablePlugin.js` is plain JavaScript with no Vue dependency.
Register it, then configure the editor:

```js
import registerTonablePlugin from './tonablePlugin.js';

registerTonablePlugin(tinymce);

tinymce.init({
  plugins: 'tonable',
  toolbar: 'tonablecheck',
  contextmenu: 'tonable',
  tonable_api_url: '/api/tonable',
  // Map your thread to Tonable's shape, oldest first
  tonable_get_messages: () => myThread.map((m) => ({
    from: m.fromCustomer ? 'customer' : 'agent',
    content: m.text,
    sentAt: m.date,
  })),
  tonable_stream: true, // or false; can be changed later with editor.options.set
});
```

| Option | Default | |
|---|---|---|
| `tonable_api_url` | `'/api/tonable'` | Your proxy's base URL |
| `tonable_get_messages` | `() => []` | The thread as `[{ from: 'customer' \| 'agent', content, sentAt? }]`, oldest first |
| `tonable_stream` | `true` | Stream results into the dialogs, or wait for the complete result |

The host app needs its own server-side proxy like `server/tonableProxy.js`.
**Put it behind the host app's own login and rate limits**: anyone who can
reach it is using the service account.

## Licence

The code in this repository is MIT licensed; see [LICENSE](LICENSE). You can
copy the plugin and proxy into your own app, open or closed source.

TinyMCE itself is not part of this repository. It's installed from npm and has
its own licence: GPL v2 or later, or a commercial licence from
[Tiny](https://www.tiny.cloud/pricing/).

- This example uses the GPL option (`license_key: 'gpl'`). If you distribute
  a built copy of it (for example `dist/` or a Docker image), that copy
  includes TinyMCE, so the GPL applies to it.
- If you use the plugin in a closed-source app, you need a commercial TinyMCE
  licence. Set your own `license_key` in place of `'gpl'`; the plugin works
  the same either way.

