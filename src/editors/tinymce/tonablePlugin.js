/**
 * Tonable tone checks for TinyMCE
 * ===============================
 *
 * A TinyMCE plugin that checks an agent's reply against the brand's tone of
 * voice, in the context of the conversation it belongs to. It uses TinyMCE's
 * own UI throughout: toolbar button, context toolbar, context menu, dialogs
 * and notifications.
 *
 * Features
 * --------
 * Check reply
 *   Scores the whole reply (one score out of 5 per tone principle) and offers
 *   a suggested version. "Use suggested version" replaces the reply in one
 *   undoable step.
 *
 * Tone selection
 *   Like a spell checker. Highlight part of the reply and a "Tone" button
 *   appears next to it (also on the right-click menu). It suggests a
 *   replacement for just that passage, which can be accepted or swapped for
 *   another suggestion.
 *
 * Setup
 * -----
 *   import tinymce from 'tinymce';
 *   import registerTonablePlugin from './tonablePlugin.js';
 *   import '../../tonable/tonable.css';
 *
 *   registerTonablePlugin(tinymce);   // once, before tinymce.init
 *
 *   tinymce.init({
 *     plugins: 'tonable',
 *     toolbar: 'tonablecheck',          // the "Check reply" button
 *     contextmenu: 'tonable',           // right-click menu (optional)
 *     tonable_api_url: '/api/tonable',
 *     tonable_get_messages: () => thread.map(toTonableMessage),
 *     tonable_get_context_metadata: () => ({ bookingRef: ticket.bookingRef }),
 *     tonable_stream: true,
 *   });
 *
 * Options
 * -------
 *   tonable_api_url       string, default '/api/tonable'
 *                         Base URL of your server-side proxy to the Tonable API.
 *
 *   tonable_get_messages  () => ThreadMessage[], default () => []
 *                         The conversation so far, oldest first. Called on every
 *                         check, so it can return live data.
 *
 *   tonable_get_context_metadata
 *                         () => ContextMetadata, default () => undefined
 *                         Facts about the conversation for the model to use,
 *                         such as the booking reference and the customer's and
 *                         agent's names. See client.js.
 *
 *   tonable_stream        boolean, default true
 *                         Stream results into the dialog as they're written, or
 *                         wait for the complete result. Read on every check, so
 *                         it can be changed with editor.options.set().
 *
 * UI registered
 * -------------
 *   Buttons / menu items  `tonablecheck` ("Check reply"),
 *                         `tonableselection` ("Tone" / "Tone selection")
 *   Context toolbar       `tonableselection`, shown while text is selected
 *   Context menu          `tonable`, enable with `contextmenu: 'tonable'`
 *
 * TinyMCE specifics
 * -----------------
 *   - Plain text for the API: editor.getContent({ format: 'text' }) and
 *     editor.selection.getContent({ format: 'text' }).
 *   - The selection is saved as a DOM Range (getRng().cloneRange()) before
 *     the dialog opens, because the dialog takes focus. It's restored with
 *     setRng() on Accept.
 *   - Changes are wrapped in editor.undoManager.transact(), so each accept is
 *     one undo step.
 *   - Dialogs render in the host page, not the editor iframe, so the result
 *     panel styles (tonable.css) are loaded by the host page.
 *
 * The API calls, streaming and result panels are shared with the other
 * editors: see src/tonable/.
 */

import { createTonableClient } from '../../tonable/client.js';
import { startReplyCheck, startSelectionCheck } from '../../tonable/checks.js';
import {
  loadingHtml, sanitise, textToInline, textToParagraphs,
} from '../../tonable/render.js';

/**
 * Registers the `tonable` plugin with TinyMCE. Call once, before tinymce.init.
 * @param {import('tinymce').TinyMCE} tinymce
 */
export default function registerTonablePlugin(tinymce) {
  tinymce.PluginManager.add('tonable', (editor) => {
    editor.options.register('tonable_api_url', { processor: 'string', default: '/api/tonable' });
    editor.options.register('tonable_get_messages', { processor: 'function', default: () => [] });
    editor.options.register('tonable_get_context_metadata', { processor: 'function', default: () => undefined });
    editor.options.register('tonable_stream', { processor: 'boolean', default: true });

    // The messages and stream options are read on every check, so they can
    // change at runtime.
    const client = createTonableClient({
      apiUrl: editor.options.get('tonable_api_url'),
      getMessages: () => editor.options.get('tonable_get_messages')(),
      getContextMetadata: () => editor.options.get('tonable_get_context_metadata')(),
      stream: () => editor.options.get('tonable_stream'),
    });

    let dialogCount = 0;

    /**
     * Opens a TinyMCE dialog whose body is filled by a check.
     *
     * @param {object} config
     * @param {string} config.title
     * @param {object[]} config.buttons  TinyMCE footer buttons. Custom buttons
     *   named in `waitForResult` stay disabled until the result is complete.
     * @param {string[]} config.waitForResult
     * @param {(handlers: { onRender: Function, onReady: Function }) => object} config.start
     *   Starts the check (startReplyCheck / startSelectionCheck) with the
     *   dialog's render and ready handlers, and returns it.
     * @param {Record<string, (check: object, api: object) => void>} config.actions
     *   Custom button handlers, by button name.
     */
    const openCheckDialog = ({
      title, buttons, waitForResult, start, actions,
    }) => {
      dialogCount += 1;
      const panelId = `tonable-dialog-${dialogCount}`;
      let check = null;

      const dialog = editor.windowManager.open({
        title,
        size: 'medium',
        body: {
          type: 'panel',
          items: [{ type: 'htmlpanel', html: `<div id="${panelId}">${loadingHtml('Checking…')}</div>` }],
        },
        buttons,
        onAction: (api, { name }) => actions[name]?.(check, api),
        // Closing cancels the request, so the model stops too.
        onClose: () => check?.cancel(),
      });

      // Updated in place: re-rendering the dialog on every streamed piece
      // would rebuild it, causing flicker and lost focus.
      check = start({
        onRender: (html) => {
          const panel = document.getElementById(panelId);
          if (panel) panel.innerHTML = html;
        },
        onReady: (ready) => waitForResult.forEach((name) => dialog.setEnabled(name, ready)),
      });
    };

    // ---- Check reply ------------------------------------------------------

    const checkReply = () => {
      const draft = editor.getContent({ format: 'text' }).trim();
      if (!draft) {
        editor.notificationManager.open({ text: 'Write a reply to check first.', type: 'warning', timeout: 3000 });
        return;
      }

      openCheckDialog({
        title: 'Check reply',
        buttons: [
          { type: 'cancel', text: 'Close' },
          { type: 'custom', name: 'again', text: 'Check again' },
          {
            type: 'custom', name: 'accept', text: 'Use suggested version', primary: true, enabled: false,
          },
        ],
        waitForResult: ['accept'],
        start: (handlers) => startReplyCheck({ client, draft, ...handlers }),
        actions: {
          again: (check) => check.run(),
          accept: (check, api) => {
            editor.undoManager.transact(() => editor.setContent(sanitise(check.result.revised_version ?? '')));
            api.close();
            editor.focus();
          },
        },
      });
    };

    // ---- Tone selection ---------------------------------------------------

    const hasSelection = () => !editor.selection.isCollapsed()
      && editor.selection.getContent({ format: 'text' }).trim() !== '';

    const toneSelection = () => {
      if (!hasSelection()) return;

      const selection = editor.selection.getContent({ format: 'text' }).trim();
      // Saved now, because the dialog takes focus; restored on Accept.
      const range = editor.selection.getRng().cloneRange();
      const draft = editor.getContent({ format: 'text' });
      // A selection across paragraphs is replaced with paragraphs; one within
      // a paragraph is replaced inline.
      const spansBlocks = /<(p|li|h[1-6]|div|ul|ol|blockquote)\b/i.test(editor.selection.getContent());

      openCheckDialog({
        title: 'Tone selection',
        buttons: [
          { type: 'cancel', text: 'Cancel' },
          { type: 'custom', name: 'another', text: 'Another suggestion' },
          {
            type: 'custom', name: 'accept', text: 'Accept', primary: true, enabled: false,
          },
        ],
        waitForResult: ['accept'],
        start: (handlers) => startSelectionCheck({
          client, draft, selection, ...handlers,
        }),
        actions: {
          another: (check) => check.another(),
          accept: (check, api) => {
            const suggestion = check.result.revised_version ?? '';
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
