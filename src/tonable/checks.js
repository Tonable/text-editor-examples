/**
 * Running a check (editor-agnostic)
 * =================================
 *
 * The two checks every editor offers, independent of how the editor shows
 * them. Each editor plugin supplies:
 *   - a container to show the result in (its own dialog, tooltip, popover…)
 *     via `onRender(html)`, and
 *   - its accept button's enabled state, via `onReady(ready)`.
 *
 * and gets back a handle to accept, retry or cancel:
 *
 *   const check = startReplyCheck({
 *     client, draft,
 *     onRender: (html) => { panel.innerHTML = html; },
 *     onReady: (ready) => { acceptButton.disabled = !ready; },
 *   });
 *
 *   check.result      the complete result, or null until it's complete
 *   check.run()       check again (cancels any check in progress)
 *   check.cancel()    cancel, e.g. when the dialog closes; stops the model too
 *
 * startSelectionCheck also has check.another(): count the suggestion on
 * screen as rejected, and ask for a different one.
 *
 * `onReady(false)` is called while a check is running, so a half-written
 * suggestion can't be accepted; `onReady(true)` once it's complete.
 */

import {
  errorHtml, loadingHtml, replyResultHtml, selectionResultHtml,
} from './render.js';

/**
 * Runs a request, rendering partial and complete results as they arrive.
 * Renders are batched to one per animation frame, so a fast stream doesn't
 * rebuild the panel more often than the screen can show it.
 */
const createCheck = ({
  request, render, loadingText, onRender, onReady = () => {},
}) => {
  let controller = null;
  let frame = 0;

  const check = {
    /** The complete result, or null while running or after an error. */
    result: null,
    /** Whatever is on screen: the complete result, or a partial one. */
    shown: null,

    run() {
      controller?.abort();
      controller = new AbortController();
      const { signal } = controller;

      const show = (html) => {
        cancelAnimationFrame(frame);
        frame = requestAnimationFrame(() => {
          if (!signal.aborted) onRender(html);
        });
      };

      check.result = null;
      check.shown = null;
      onReady(false);
      show(loadingHtml(loadingText));

      request(signal, (partial) => {
        if (signal.aborted) return;
        check.shown = partial;
        show(render(partial, false));
      })
        .then((complete) => {
          if (signal.aborted) return;
          check.result = complete;
          check.shown = complete;
          show(render(complete, true));
          onReady(true);
        })
        .catch((error) => {
          if (signal.aborted) return;
          show(errorHtml(error));
        });
    },

    cancel() {
      controller?.abort();
      cancelAnimationFrame(frame);
    },
  };

  check.run();
  return check;
};

/**
 * Checks the whole reply. `check.result.revised_version` is the suggested
 * version as HTML: insert it with sanitise() from render.js.
 *
 * @param {object} args
 * @param {ReturnType<import('./client.js').createTonableClient>} args.client
 * @param {string} args.draft  The whole reply, as plain text.
 * @param {(html: string) => void} args.onRender
 * @param {(ready: boolean) => void} [args.onReady]
 */
export const startReplyCheck = ({
  client, draft, onRender, onReady,
}) => createCheck({
  loadingText: 'Checking your reply…',
  request: (signal, onPartial) => client.checkReply({ draft, signal, onPartial }),
  render: replyResultHtml,
  onRender,
  onReady,
});

/**
 * Checks a selected passage. `check.result.revised_version` is the
 * replacement as plain text: insert it with textToInline() or
 * textToParagraphs() from render.js, or as a text node.
 *
 * @param {object} args
 * @param {ReturnType<import('./client.js').createTonableClient>} args.client
 * @param {string} args.draft  The whole reply, as plain text (context).
 * @param {string} args.selection  The selected passage, as plain text.
 * @param {(html: string) => void} args.onRender
 * @param {(ready: boolean) => void} [args.onReady]
 */
export const startSelectionCheck = ({
  client, draft, selection, onRender, onReady,
}) => {
  const previousSuggestions = [];

  const check = createCheck({
    loadingText: 'Finding a better-toned version…',
    request: (signal, onPartial) => client.checkSelection({
      draft, selection, previousSuggestions, signal, onPartial,
    }),
    render: (result, done) => selectionResultHtml(selection, result, done),
    onRender,
    onReady,
  });

  /**
   * Asks for a different suggestion. Whatever was on screen counts as
   * rejected, even if it was still being written.
   */
  check.another = () => {
    if (check.shown?.revised_version) previousSuggestions.push(check.shown.revised_version);
    check.run();
  };

  return check;
};
