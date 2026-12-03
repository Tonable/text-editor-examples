/**
 * Tonable tone checks for TinyMCE
 * ===============================
 *
 * A TinyMCE plugin that checks an agent's reply against a brand's tone of
 * voice using the Tonable API, in the context of the conversation it belongs
 * to. Plain JavaScript with no framework dependency.
 *
 * Features
 * --------
 * Check reply
 *   Scores the whole reply (one score out of 5 per tone principle) and offers
 *   a suggested version. "Use suggested version" replaces the reply in one
 *   undoable step.
 *
 * Tone selection
 *   Works like a spell checker. Highlight part of the reply and a "Tone"
 *   button appears next to it (also on the right-click menu). The plugin
 *   suggests a better-toned replacement for just that passage, which can be
 *   accepted or swapped for another suggestion.
 *
 * Setup
 * -----
 *   import tinymce from 'tinymce';
 *   import registerTonablePlugin from './tonablePlugin.js';
 *
 *   registerTonablePlugin(tinymce);   // once, before tinymce.init
 *
 *   tinymce.init({
 *     plugins: 'tonable',
 *     toolbar: 'tonablecheck',          // the "Check reply" button
 *     contextmenu: 'tonable',           // right-click menu (optional)
 *     tonable_api_url: '/api/tonable',
 *     tonable_get_messages: () => thread.map(toTonableMessage),
 *     tonable_stream: true,
 *   });
 *
 * Options
 * -------
 *   tonable_api_url       string, default '/api/tonable'
 *                         Base URL of your server-side proxy to the Tonable API
 *                         (see server/tonableProxy.js). The plugin POSTs to
 *                         `${tonable_api_url}/check/reply`.
 *
 *   tonable_get_messages  () => ThreadMessage[], default () => []
 *                         The conversation so far, oldest first, as context for
 *                         the check. Called on every check, so it can return
 *                         live data. Map your own message model to this shape.
 *
 *   tonable_stream        boolean, default true
 *                         Stream results into the dialog as the model writes
 *                         them (true), or wait for the complete result (false).
 *                         Read on every check, so it can be changed at runtime
 *                         with editor.options.set('tonable_stream', value).
 *
 * UI registered
 * -------------
 *   Buttons / menu items  `tonablecheck` ("Check reply"),
 *                         `tonableselection` ("Tone" / "Tone selection")
 *   Context toolbar       `tonableselection`, shown while text is selected
 *   Context menu          `tonable`, enable with `contextmenu: 'tonable'`
 *
 * What the plugin sends
 * ---------------------
 * One endpoint, POST `${tonable_api_url}/check/reply`, with a JSON body that
 * the proxy forwards to the Tonable API's POST /v1/check/reply:
 *
 *   draft                 the whole reply as plain text
 *   messages              tonable_get_messages()
 *   selection             (tone selection only) the highlighted passage
 *   previousSuggestions   (tone selection only) suggestions already rejected
 *                         with "Another suggestion", so the next one differs
 *   include               ['revised_version']: return the scores plus a
 *                         suggested version
 *   textFormat            'html' for the whole reply (so formatting survives),
 *                         'text' for a selection (inserted inline)
 *   stream                tonable_stream
 *
 * The brand and authentication are deliberately absent: the proxy adds them,
 * so no credentials ever reach the browser.
 *
 * The response is a CheckResult: either one JSON body (stream: false) or
 * server-sent events (stream: true) whose `delta` events carry the same JSON
 * in pieces. See readEventStream below.
 *
 * Security
 * --------
 * The suggested version is model output and may echo text from the customer's
 * messages, so it is treated as untrusted. HTML is sanitised to a few
 * formatting tags (sanitise), and plain text is escaped, before it is shown in
 * a dialog or inserted into the editor.
 */

import DOMPurify from 'dompurify';
import { EventSourceParserStream } from 'eventsource-parser/stream';
import { Allow, parse as parsePartialJson } from 'partial-json';

/**
 * A message in the conversation, in the Tonable API's neutral shape.
 * @typedef {object} ThreadMessage
 * @property {'customer' | 'agent'} from
 * @property {string} content   Plain text.
 * @property {string} [sentAt]  ISO 8601 date-time.
 */

/**
 * The Tonable API's check result, for the fields this plugin requests.
 * While streaming, any part may be missing or incomplete.
 * @typedef {object} CheckResult
 * @property {{ name: string, score: number }[]} principles  Score out of 5 per principle.
 * @property {string} [revised_version]  The suggested replacement: the whole
 *   reply (HTML) or the selected passage (plain text).
 */

/** The API accepts at most this many previousSuggestions. */
const MAX_PREVIOUS_SUGGESTIONS = 10;

// ---------------------------------------------------------------------------
// Styles
// ---------------------------------------------------------------------------

// Injected once into the host page, since TinyMCE dialogs render there rather
// than in the editor iframe. Scoped under .tox to outrank TinyMCE's own reset
// (`.tox :not(svg):not(rect)`), which otherwise clears backgrounds, borders,
// padding and heights inside dialogs.
const STYLES = `
.tox .tonable-scores { display: grid; grid-template-columns: max-content 1fr max-content; gap: 8px 12px; align-items: center; margin-bottom: 16px; }
.tox .tonable-bar { display: block; height: 8px; border-radius: 4px; background: #e3e6ea; overflow: hidden; }
.tox .tonable-bar > span { display: block; height: 100%; border-radius: 4px; }
.tox .tonable-low { background: #d9534f; }
.tox .tonable-mid { background: #f0ad4e; }
.tox .tonable-high { background: #3c9d5d; }
.tox .tonable-label { font-weight: 600; margin: 14px 0 6px; }
.tox .tonable-text { border: 1px solid #d6dade; border-radius: 6px; padding: 10px 12px; background: #fafbfc; white-space: normal; }
.tox .tonable-text.tonable-plain { white-space: pre-wrap; }
.tox .tonable-original { color: #5f6b77; }
.tox .tonable-text p { margin: 0 0 8px; }
.tox .tonable-text p:last-child { margin-bottom: 0; }
.tox .tonable-error { color: #b52b27; }
.tox .tonable-pending { color: #8a949e; }
.tox .tonable-streaming::after { content: '▍'; color: #1f5fd6; animation: tonable-blink 1s steps(1) infinite; }
@keyframes tonable-blink { 50% { opacity: 0; } }
`;

const injectStyles = () => {
  if (document.getElementById('tonable-plugin-styles')) return;
  const style = document.createElement('style');
  style.id = 'tonable-plugin-styles';
  style.textContent = STYLES;
  document.head.append(style);
};

// ---------------------------------------------------------------------------
// Text and HTML helpers
// ---------------------------------------------------------------------------

/** Escapes text for safe use inside HTML. */
const escapeHtml = (text) => text.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

/** Reduces untrusted HTML from the model to simple formatting, with no attributes. */
const sanitise = (html) => DOMPurify.sanitize(html, {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li'],
  ALLOWED_ATTR: [],
});

/** Plain text to paragraphs: blank lines separate paragraphs, single newlines become <br>. */
const textToParagraphs = (text) => text.trim().split(/\n{2,}/)
  .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
  .join('');

/** Plain text for insertion inside an existing paragraph. */
const textToInline = (text) => escapeHtml(text.trim()).replace(/\n+/g, '<br>');

// ---------------------------------------------------------------------------
// Rendering (dialog body HTML)
// ---------------------------------------------------------------------------

const scoreClass = (score) => {
  if (score <= 2) return 'tonable-low';
  if (score <= 3) return 'tonable-mid';
  return 'tonable-high';
};

/**
 * A bar per principle. While streaming, a principle can arrive before its
 * score: it is shown with an empty bar and a dash.
 * @param {CheckResult['principles']} [principles]
 */
const scoresHtml = (principles = []) => `<div class="tonable-scores">${principles
  .filter((principle) => typeof principle?.name === 'string')
  .map(({ name, score }) => {
    const scored = typeof score === 'number';
    const clamped = scored ? Math.max(0, Math.min(5, score)) : 0;
    return `<span>${escapeHtml(name)}</span>`
      + `<span class="tonable-bar"><span class="${scoreClass(clamped)}" style="width:${clamped * 20}%"></span></span>`
      + `<strong>${scored ? `${clamped}/5` : '–'}</strong>`;
  }).join('')}</div>`;

/** A labelled box. `html` must already be safe. */
const section = (label, html, className = '') => `<div class="tonable-label">${label}</div><div class="tonable-text ${className}">${html}</div>`;

/**
 * A labelled box for a text field that may still be arriving: a placeholder
 * until it starts, then the text with a blinking cursor until it is complete.
 * @param {string} label
 * @param {string | undefined} value  Untrusted model output.
 * @param {(value: string) => string} toSafeHtml  sanitise or escapeHtml.
 * @param {boolean} done  Whether the result is complete.
 * @param {string} [className]
 */
const textSection = (label, value, toSafeHtml, done, className = '') => {
  if (!value) return section(label, `<span class="tonable-pending">${done ? '(none)' : 'Writing…'}</span>`, className);
  return section(label, toSafeHtml(value), `${className}${done ? '' : ' tonable-streaming'}`);
};

const loadingHtml = (message) => `<p class="tonable-pending">${escapeHtml(message)}</p>`;

const errorHtml = (error) => `<p class="tonable-error">${escapeHtml(error.message || 'Something went wrong')}</p>`;

// ---------------------------------------------------------------------------
// Reading streamed results
// ---------------------------------------------------------------------------

/** Parses incomplete JSON, e.g. '{"principles":[{"name":"Emp' → { principles: [{ name: 'Emp' }] }. */
const parsePartial = (text) => {
  try {
    return parsePartialJson(text, Allow.ALL) ?? {};
  } catch {
    return {};
  }
};

/**
 * Reads a streamed check result.
 *
 * The API sends server-sent events:
 *   created, in_progress   the model has started (ignored here)
 *   delta                  { sequence, delta }: the next piece of the JSON
 *                          result, in order
 *   completed              the result is complete
 *   error                  the model failed
 *
 * Concatenating the deltas gives the same JSON as a non-streamed response.
 * After each delta, onPartial is called with everything parsed so far, so the
 * dialog can show scores and text as they arrive.
 *
 * @param {Response} response
 * @param {(partial: CheckResult) => void} onPartial
 * @returns {Promise<CheckResult>} The complete result.
 */
const readEventStream = async (response, onPartial) => {
  const reader = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
    .getReader();

  let json = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    const payload = value.data ? JSON.parse(value.data) : {};

    // `error` events, or a bare `{ error }` if the API fails mid-stream.
    if (value.event === 'error' || payload.error) {
      throw new Error('The tone check failed. Please try again.');
    }
    if (value.event === 'delta') {
      json += payload.delta;
      onPartial(parsePartial(json));
    }
    if (value.event === 'completed') {
      reader.cancel();
      break;
    }
  }

  if (!json) throw new Error('The tone check returned no result. Please try again.');
  return JSON.parse(json);
};

// ---------------------------------------------------------------------------
// Plugin
// ---------------------------------------------------------------------------

/**
 * Registers the `tonable` plugin with TinyMCE. Call once, before tinymce.init.
 * @param {import('tinymce').TinyMCE} tinymce
 */
export default function registerTonablePlugin(tinymce) {
  tinymce.PluginManager.add('tonable', (editor) => {
    editor.options.register('tonable_api_url', { processor: 'string', default: '/api/tonable' });
    editor.options.register('tonable_get_messages', { processor: 'function', default: () => [] });
    editor.options.register('tonable_stream', { processor: 'boolean', default: true });

    injectStyles();

    // ---- API client -------------------------------------------------------

    /**
     * POSTs a check to the proxy. Streams or not according to tonable_stream.
     * @param {object} body  The check-specific fields (draft, selection, ...).
     * @param {AbortSignal} signal  Aborting cancels the request through the
     *   proxy to the API, which stops the model run.
     * @param {(partial: CheckResult) => void} onPartial  Called as a streamed
     *   result arrives. Not called when streaming is off.
     * @returns {Promise<CheckResult>}
     */
    const requestCheck = async (body, signal, onPartial) => {
      const response = await fetch(`${editor.options.get('tonable_api_url')}/check/reply`, {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify({
          ...body,
          messages: editor.options.get('tonable_get_messages')(),
          stream: editor.options.get('tonable_stream'),
        }),
        signal,
      });

      // Errors come back as JSON ({ errors: [{ code, message }] }), even when
      // streaming was requested, because they happen before the stream starts.
      if (!response.ok) {
        const error = await response.json().catch(() => null);
        throw new Error(error?.errors?.[0]?.message ?? `Tone check failed (${response.status})`);
      }

      if (response.headers.get('content-type')?.includes('text/event-stream')) {
        return readEventStream(response, onPartial);
      }
      return response.json();
    };

    // ---- Dialog -----------------------------------------------------------

    let dialogCount = 0;

    /**
     * Opens a dialog that runs a check and shows the result: streamed in as it
     * arrives, or all at once.
     *
     * Custom buttons stay disabled until the result is complete (so a
     * half-written suggestion can't be accepted), unless `alwaysEnabled`.
     *
     * @param {object} config
     * @param {string} config.title
     * @param {string} config.loadingText  Shown until the first result arrives.
     * @param {(signal: AbortSignal, onPartial: Function) => Promise<CheckResult>} config.request
     * @param {(result: CheckResult, done: boolean) => string} config.render
     *   Returns the dialog body HTML for a partial (done: false) or complete
     *   result. Must escape or sanitise anything from the result.
     * @param {object[]} config.buttons  TinyMCE dialog footer buttons, plus
     *   an optional `alwaysEnabled` flag on custom buttons.
     * @param {Record<string, (context: {
     *   api: object, result: CheckResult | null, shown: CheckResult | null, run: () => void
     * }) => void>} config.actions
     *   Handlers for custom buttons, by name. `result` is the complete result
     *   (null until complete), `shown` is whatever is on screen (possibly
     *   partial), and `run()` starts the check again.
     */
    const openCheckDialog = ({
      title, loadingText, request, render, buttons, actions,
    }) => {
      dialogCount += 1;
      const panelId = `tonable-dialog-${dialogCount}`;
      const waitForResult = buttons
        .filter((button) => button.type === 'custom' && !button.alwaysEnabled)
        .map((button) => button.name);

      let dialog = null;
      let controller = null;
      let result = null;
      let shown = null;
      let frame = 0;

      // Updates the dialog body in place. Redialling on every streamed piece
      // would rebuild the dialog, causing flicker and lost focus. Updates are
      // batched to one per animation frame; the last one always wins.
      const show = (html) => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          const panel = document.getElementById(panelId);
          if (panel) panel.innerHTML = html;
        });
      };

      const setReady = (ready) => waitForResult.forEach((name) => dialog.setEnabled(name, ready));

      // Runs (or re-runs) the check, cancelling any check still in progress.
      const run = () => {
        controller?.abort();
        controller = new AbortController();
        const { signal } = controller;

        result = null;
        shown = null;
        setReady(false);
        show(loadingHtml(loadingText));

        request(signal, (partial) => {
          if (signal.aborted) return;
          shown = partial;
          show(render(partial, false));
        })
          .then((complete) => {
            if (signal.aborted) return;
            result = complete;
            shown = complete;
            show(render(complete, true));
            setReady(true);
          })
          .catch((error) => {
            if (signal.aborted) return;
            show(errorHtml(error));
          });
      };

      dialog = editor.windowManager.open({
        title,
        size: 'medium',
        body: {
          type: 'panel',
          items: [{ type: 'htmlpanel', html: `<div id="${panelId}" aria-live="polite">${loadingHtml(loadingText)}</div>` }],
        },
        buttons: buttons.map(({ alwaysEnabled, ...button }) => (button.type === 'custom'
          ? { ...button, enabled: alwaysEnabled === true }
          : button)),
        onAction: (api, { name }) => actions[name]?.({
          api, result, shown, run,
        }),
        // Closing cancels the request, so the model stops too.
        onClose: () => {
          controller?.abort();
          cancelAnimationFrame(frame);
        },
      });

      run();
    };

    // ---- Check reply ------------------------------------------------------

    /** Checks the whole reply and offers a suggested version to replace it. */
    const checkReply = () => {
      const draft = editor.getContent({ format: 'text' }).trim();
      if (!draft) {
        editor.notificationManager.open({ text: 'Write a reply to check first.', type: 'warning', timeout: 3000 });
        return;
      }

      openCheckDialog({
        title: 'Check reply',
        loadingText: 'Checking your reply…',
        // HTML, so the suggested version keeps paragraphs and emphasis.
        request: (signal, onPartial) => requestCheck({ draft, include: ['revised_version'], textFormat: 'html' }, signal, onPartial),
        render: (result, done) => scoresHtml(result.principles)
          + textSection('Suggested version', result.revised_version, sanitise, done),
        buttons: [
          { type: 'cancel', text: 'Close' },
          {
            type: 'custom', name: 'again', text: 'Check again', alwaysEnabled: true,
          },
          {
            type: 'custom', name: 'accept', text: 'Use suggested version', primary: true,
          },
        ],
        actions: {
          again: ({ run }) => run(),
          accept: ({ api, result }) => {
            editor.undoManager.transact(() => editor.setContent(sanitise(result.revised_version ?? '')));
            api.close();
            editor.focus();
          },
        },
      });
    };

    // ---- Tone selection ---------------------------------------------------

    const hasSelection = () => !editor.selection.isCollapsed()
      && editor.selection.getContent({ format: 'text' }).trim() !== '';

    /**
     * Suggests a replacement for the highlighted passage, with the whole reply
     * and the thread as context. The selection's range is saved up front
     * because the dialog takes focus, and restored on Accept.
     */
    const toneSelection = () => {
      if (!hasSelection()) return;

      const selection = editor.selection.getContent({ format: 'text' }).trim();
      const range = editor.selection.getRng().cloneRange();
      const draft = editor.getContent({ format: 'text' });
      // A selection across paragraphs is replaced with paragraphs; one within
      // a paragraph is replaced inline.
      const spansBlocks = /<(p|li|h[1-6]|div|ul|ol|blockquote)\b/i.test(editor.selection.getContent());
      const previousSuggestions = [];

      openCheckDialog({
        title: 'Tone selection',
        loadingText: 'Finding a better-toned version…',
        // Plain text, so it can be inserted inline.
        request: (signal, onPartial) => requestCheck({
          draft,
          selection,
          previousSuggestions: previousSuggestions.slice(-MAX_PREVIOUS_SUGGESTIONS),
          include: ['revised_version'],
          textFormat: 'text',
        }, signal, onPartial),
        render: (result, done) => [
          section('Selected', escapeHtml(selection), 'tonable-plain tonable-original'),
          textSection('Suggestion', result.revised_version, escapeHtml, done, 'tonable-plain'),
          '<div class="tonable-label">Scores for the selection</div>',
          scoresHtml(result.principles),
        ].join(''),
        buttons: [
          { type: 'cancel', text: 'Cancel' },
          {
            type: 'custom', name: 'another', text: 'Another suggestion', alwaysEnabled: true,
          },
          {
            type: 'custom', name: 'accept', text: 'Accept', primary: true,
          },
        ],
        actions: {
          // Counts whatever was on screen as rejected, even if it was still
          // being written, so the next suggestion is different from it.
          another: ({ shown, run }) => {
            if (shown?.revised_version) previousSuggestions.push(shown.revised_version);
            run();
          },
          accept: ({ api, result }) => {
            const suggestion = result.revised_version ?? '';
            api.close();
            editor.focus();
            editor.selection.setRng(range);
            editor.undoManager.transact(() => editor.selection.setContent(
              spansBlocks ? textToParagraphs(suggestion) : textToInline(suggestion),
            ));
          },
        },
      });
    };

    // ---- UI ---------------------------------------------------------------

    editor.ui.registry.addButton('tonablecheck', {
      text: 'Check reply',
      icon: 'spell-check',
      tooltip: 'Check the reply against the tone of voice',
      onAction: checkReply,
    });
    editor.ui.registry.addMenuItem('tonablecheck', {
      text: 'Check reply',
      icon: 'spell-check',
      onAction: checkReply,
    });

    editor.ui.registry.addButton('tonableselection', {
      text: 'Tone',
      icon: 'ai',
      tooltip: 'Suggest a better-toned version of the selection',
      onAction: toneSelection,
    });
    editor.ui.registry.addMenuItem('tonableselection', {
      text: 'Tone selection',
      icon: 'ai',
      onAction: toneSelection,
    });

    // The "Tone" button that appears next to selected text.
    editor.ui.registry.addContextToolbar('tonableselection', {
      predicate: hasSelection,
      items: 'tonableselection',
      position: 'selection',
      scope: 'editor',
    });

    // Right-click menu. Needs `contextmenu: 'tonable'` in the editor config.
    editor.ui.registry.addContextMenu('tonable', {
      update: () => (hasSelection() ? 'tonableselection tonablecheck' : 'tonablecheck'),
    });

    return {
      getMetadata: () => ({ name: 'Tonable tone checks', url: 'https://tonable.ai' }),
    };
  });
}
