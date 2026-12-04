# Tonable · text editor examples

Tonable tone checks inside the reply box of a customer conversation, for six
popular text editors:

| Editor | Plugin | Check reply | Tone a selection |
|---|---|---|---|
| [TinyMCE](src/editors/tinymce/tonablePlugin.js) | TinyMCE plugin | toolbar button → TinyMCE dialog | context toolbar or right-click → TinyMCE dialog |
| [CKEditor 5](src/editors/ckeditor/TonablePlugin.js) | CKEditor plugin | toolbar button → CKEditor `Dialog` | balloon toolbar → CKEditor `Dialog` |
| [Quill](src/editors/quill/TonableModule.js) | Quill module | toolbar button → Quill tooltip | tooltip under the selection |
| [ProseMirror](src/editors/prosemirror/tonablePlugin.js) | ProseMirror plugin + menu item | menu bar item → plugin tooltip | tooltip under the selection |
| [Editor.js](src/editors/editorjs/ToneInlineTool.js) | Editor.js inline tool | your own button → `<dialog>` ([checkReply.js](src/editors/editorjs/checkReply.js)) | inline toolbar → the tool's actions area |
| [Jodit](src/editors/jodit/tonablePlugin.js) | Jodit plugin + controls | toolbar button → Jodit dialog | selection popup → Jodit dialog |

Each one uses its editor's own extension API and UI wherever the editor
has one, so it looks and behaves like the rest of that editor. Pick the
editor you use; you don't need the others.

The two checks:

- **Check reply**: checks the whole reply in the context of the thread, and
  shows a score per tone principle and a suggested version, which you can
  use in one click.
- **Tone selection**: like a spell checker. Highlight part of the reply and
  click **Tone**, then accept the suggestion or ask for another one.

Use the **Stream results** switch in the header to compare the two ways of
getting results:

- **On**: the scores appear first, then the suggestion is written out as the
  model produces it.
- **Off**: the result appears once it's complete.

Either way, closing the dialog or tooltip cancels the request all the way to
the API.

## How it fits together

The browser never talks to the Tonable API directly. A small Node service
serves the UI and proxies its requests to the API, adding the brand and a
machine-to-machine token from a Tonable service account.

```
browser: editor + Tonable plugin
   │  POST /api/tonable/check/reply   (no credentials, no brand)
   ▼
node service (server/)
   │  + brandId, + Bearer token (Tonable service account, private key JWT)
   ▼
Tonable API  POST /v1/check/reply   → JSON, or server-sent events piped straight back
```

In the browser, the code is split in two:

```
src/tonable/            shared by every editor, no editor code
  client.js             calls the proxy; streaming; cancelling
  checks.js             runs a check: partial and complete results, retry, another suggestion
  render.js             result panel HTML; sanitising and escaping suggestions
  tonable.css           result panel styles
src/editors/<editor>/   one folder per editor
  <plugin file>         the plugin, written with that editor's API
  mount.js              example glue: creates the editor with the plugin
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

4. Open http://localhost:3020. The log shows `Got a service account token`
   once the key and authentication are working.

The example always uses Tonable's API (`https://api.tonable.ai`) and
authentication (`https://auth.tonable.ai`); there's nothing else to configure.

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

## Adding Tonable to your own app

1. **Server:** add a proxy like [`server/tonableProxy.js`](server/tonableProxy.js),
   with tokens from [`server/serviceAccountAuth.js`](server/serviceAccountAuth.js).
   **Put it behind your app's own login and rate limits**: anyone who can
   reach it is using your service account.
2. **Browser:** copy `src/tonable/` and your editor's folder from
   `src/editors/`. Install `dompurify`, `eventsource-parser` and
   `partial-json` (used by `src/tonable/`), and load `tonable.css`.
3. **Configure the plugin** the way your editor configures plugins. The
   header comment of each plugin file has a complete setup snippet. Every
   plugin takes the same four options:

   | Option | Default | |
   |---|---|---|
   | API URL | `'/api/tonable'` | Your proxy's base URL |
   | Messages | `() => []` | The thread as `[{ from: 'customer' \| 'agent', content, sentAt? }]`, oldest first, `content` as plain text. Called on every check |
   | Context metadata | none | Facts about the conversation for the model, such as the booking reference and the customer's and agent's names (see below). Called on every check |
   | Stream | `true` | Stream results, or wait for the complete result. Pass a function to change it at runtime |

   In TinyMCE these are `tonable_api_url`, `tonable_get_messages`,
   `tonable_get_context_metadata` and `tonable_stream`. In the others they're
   `apiUrl`, `getMessages`, `getContextMetadata` and `stream`, under `tonable` (CKEditor 5, Jodit), `modules.tonable` (Quill),
   the plugin's argument (ProseMirror) or the tool's `config` (Editor.js).

`mount.js` in each folder shows a complete, working editor config. You
don't need it in your app.

### Context metadata

Pass facts from your system about the conversation, and the model uses them
where relevant: for example, to get the customer's name and the booking
reference right, or to sign off as the right agent. Each value is either a
plain value, or an object with notes on what it is and how to use it:

```js
getContextMetadata: () => ({
  bookingRef: ticket.bookingRef,
  customerName: ticket.customer.name,
  agentName: {
    value: currentAgent.name,
    description: 'The agent writing this reply',
    usage: "Sign off with the agent's first name",
  },
}),
```

The example app passes exactly this (see `toTonableContextMetadata` in
`src/thread.js`). Values can be text, numbers or true/false; lists and
nested objects aren't supported. See "Context metadata" in the Tonable API
docs for the limits and how the model treats them.

## What each plugin does

Every plugin does the same five things in its own editor's way.

| | Draft as plain text | Saving the selection | Replacing it | Undo |
|---|---|---|---|---|
| TinyMCE | `getContent({ format: 'text' })` | DOM Range (`getRng().cloneRange()`) | `selection.setContent()` | `undoManager.transact()`: one step |
| CKEditor 5 | `viewToPlainText()` of the model | `ModelLiveRange`, which moves with edits | `model.insertContent()` | One step per `model.change()` |
| Quill | `getText()` | `{ index, length }`, checked again before replacing | One Delta via `updateContents()` | `history.cutoff()` around it: one step |
| ProseMirror | `doc.textBetween()` | Plugin state, mapped through each transaction | `tr.insertText()` / `tr.replaceRange()` | One transaction: one step |
| Editor.js | Text of each block | DOM Range from the inline tool's `surround()` | Text node into the range | **None**: Editor.js has no undo |
| Jodit | `innerText` of the editable area | DOM Range (`s.range.cloneRange()`) | `s.insertHTML()` | Jodit's history |

A few things are the same everywhere:

- **Plain text in, two formats out.** The plugins send plain text, and ask
  for the whole-reply suggestion as HTML (so paragraphs and lists survive)
  and the selection suggestion as plain text (so it drops into the
  surrounding formatting).
- **Untrusted output.** Suggestions are model output and can echo the
  customer's words. HTML is sanitised to a few formatting tags, and plain
  text is escaped or inserted as a text node.
- **Accept waits for the complete result.** While a result streams in, the
  accept button stays disabled, so a half-written suggestion can't be used.
- **Another suggestion.** Each suggestion already shown is sent back as
  `previousSuggestions`, so the next one is different.

Editor notes:

- **CKEditor 5**: the selection button goes in `balloonToolbar`, which needs
  the `BalloonToolbar` plugin.
- **Quill**: toolbar handlers must be in the toolbar config (the toolbar is
  built before other modules), so use `TonableModule.toolbarHandler`.
- **ProseMirror**: the tooltip is positioned inside the editor's parent,
  which must be positioned. It works the same way with Tiptap: add the
  plugin through an Extension's `addProseMirrorPlugins()`.
- **Editor.js**: there's no toolbar or dialog API for document-wide actions,
  so "Check reply" runs from a button in your own UI and shows a native
  `<dialog>`. The suggestion is converted to paragraph and list blocks.
  Accepting can't be undone unless you add an undo plugin.
- **Jodit**: the ESM build doesn't include the `select` plugin, which the
  selection popup needs, so import `jodit/esm/plugins/select/select.js`. Use
  `Jodit.atom([...])` for `popup.selection`, or Jodit merges your list into
  its defaults.

## Another editor?

Copy the plugin for the editor closest to yours, and replace the editor
calls. Everything else is in `src/tonable/` and stays the same:

1. Get the whole reply, and the selection, as plain text.
2. Save the selection in a form that survives the editor losing focus,
   ideally one that tracks edits.
3. Show `startReplyCheck` / `startSelectionCheck` results (`onRender` gives
   you HTML) in the editor's own dialog or popover, and disable your accept
   button until `onReady(true)`.
4. On accept, replace the content (`sanitise(html)`) or the saved selection
   (the suggestion as text) as one undo step.
5. Cancel the check when your dialog closes.

## Code guide

| Path | What it is |
|---|---|
| `src/editors/*/` | One plugin per editor; each header covers setup, options and that editor's specifics |
| `src/tonable/client.js` | The request the plugins send, and reading streamed results |
| `src/tonable/checks.js` | Running a check in any UI |
| `src/tonable/render.js` | Result panels, and making suggestions safe to insert |
| `server/tonableProxy.js` | The proxy: endpoint contract, what's forwarded, errors, security |
| `server/serviceAccountAuth.js` | Service account tokens: the key-signing flow and caching |
| `server/server.js` | Wires the proxy and the UI together on one port |

The rest (`src/App.vue`, `src/components/`, `src/thread.js`) is the example
chat screen around the editors.

## Licence

The code in this repository is MIT licensed; see [LICENSE](LICENSE). You can
copy the plugins and proxy into your own app, open or closed source.

The editors aren't part of this repository. They're installed from npm and
have their own licences:

| Editor | Licence |
|---|---|
| TinyMCE | GPL v2 or later, or commercial from [Tiny](https://www.tiny.cloud/pricing/) |
| CKEditor 5 | GPL v2 or later, or commercial from [CKSource](https://ckeditor.com/pricing/) |
| Quill | BSD-3-Clause |
| ProseMirror | MIT |
| Editor.js | Apache-2.0 |
| Jodit | MIT |

- This example uses TinyMCE and CKEditor 5 under the GPL
  (`license_key: 'gpl'`, `licenseKey: 'GPL'`). If you distribute a built
  copy of it (for example `dist/` or a Docker image), that copy includes
  them, so the GPL applies to it.
- To use the TinyMCE or CKEditor 5 plugin in a closed-source app, you need
  that editor's commercial licence. Set your own licence key; the plugins
  work the same either way.
