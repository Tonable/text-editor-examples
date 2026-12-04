/**
 * Tonable tone checks for Jodit
 * =============================
 *
 * A Jodit 4 plugin that checks an agent's reply against the brand's tone of
 * voice, in the context of the conversation it belongs to. It uses Jodit's
 * own UI: toolbar controls, the inline popup shown on text selection, and
 * Jodit dialogs with Jodit buttons.
 *
 * Features
 * --------
 * Check reply ("tonableCheck" control)
 *   Scores the whole reply and offers a suggested version. "Use suggested
 *   version" replaces the reply.
 *
 * Tone selection ("tonableSelection" control, in the selection popup)
 *   Highlight part of the reply and a "Tone" button appears next to it. It
 *   suggests a replacement for just that passage, which can be accepted or
 *   swapped for another suggestion.
 *
 * Setup
 * -----
 *   import { Jodit } from 'jodit';
 *   import 'jodit/esm/plugins/select/select.js';  // needed by the selection popup
 *   import 'jodit/es2021/jodit.min.css';
 *   import registerTonablePlugin from './tonablePlugin.js';
 *   import '../../tonable/tonable.css';
 *
 *   registerTonablePlugin(Jodit);   // once, before Jodit.make
 *
 *   Jodit.make(element, {
 *     buttons: ['bold', 'italic', '|', 'tonableCheck'],
 *     // The "Tone" button on selected text
 *     toolbarInlineForSelection: true,
 *     // Jodit.atom replaces the default list instead of merging into it
 *     popup: { selection: Jodit.atom(['bold', 'italic', '|', 'tonableSelection']) },
 *     tonable: {
 *       apiUrl: '/api/tonable',
 *       getMessages: () => thread.map(toTonableMessage),
 *       getContextMetadata: () => ({ bookingRef: ticket.bookingRef }),
 *       stream: true,                       // or () => boolean
 *     },
 *   });
 *
 * Options (`tonable`)
 * -------------------
 *   apiUrl       string, default '/api/tonable': your server-side proxy
 *   getMessages  () => ThreadMessage[]: the conversation, oldest first.
 *                Called on every check.
 *   getContextMetadata
 *                () => ContextMetadata: facts about the conversation for the
 *                model, e.g. booking reference, customer and agent names.
 *                Called on every check. See client.js.
 *   stream       boolean or () => boolean, default true
 *
 * Jodit specifics
 * ---------------
 *   - Plain text for the API: the editable area's innerText, and the selected
 *     range's text.
 *   - The selection is saved as a cloned DOM Range (editor.s.range) before
 *     the dialog opens, and restored with editor.s.selectRange() on Accept.
 *   - Suggestions are inserted with editor.s.insertHTML() (selection) or by
 *     setting editor.value (whole reply), after sanitising or escaping. Jodit
 *     records both in its history, so Ctrl+Z undoes them.
 *   - Dialog buttons are Jodit UIButtons, so Accept is disabled with
 *     setState({ disabled }) until the result is complete.
 *
 * The API calls, streaming and result panels are shared with the other
 * editors: see src/tonable/.
 */

import { createTonableClient } from '../../tonable/client.js';
import { startReplyCheck, startSelectionCheck } from '../../tonable/checks.js';
import { sanitise, textToInline, textToParagraphs } from '../../tonable/render.js';

/**
 * Registers the `tonable` plugin and its toolbar controls with Jodit. Call
 * once, before Jodit.make.
 * @param {typeof import('jodit').Jodit} Jodit
 */
export default function registerTonablePlugin(Jodit) {
  const { Button, Plugin } = Jodit.modules;

  /** Each editor's plugin instance, so the controls can reach it. */
  const instances = new WeakMap();

  class TonablePlugin extends Plugin {
    afterInit(editor) {
      this.client = createTonableClient(editor.o.tonable ?? {});
      instances.set(editor, this);
    }

    beforeDestruct() {
      this.check?.cancel();
    }

    /**
     * Opens a Jodit dialog with a check's result panel.
     * @param {object} config
     * @param {string} config.title
     * @param {string} config.retryLabel
     * @param {(check: object) => void} config.retry
     * @param {string} config.acceptLabel
     * @param {(check: object) => void} config.accept
     * @param {(handlers: object) => object} config.start
     */
    openCheckDialog({
      title, retryLabel, retry, acceptLabel, accept, start,
    }) {
      const { jodit: editor } = this;
      const dialog = editor.dlg({ closeOnClickOverlay: true });
      const body = document.createElement('div');
      body.className = 'jodit-tonable-dialog';

      const closeButton = Button(editor, { text: 'Close' });
      const retryButton = Button(editor, { text: retryLabel });
      const acceptButton = Button(editor, { text: acceptLabel, variant: 'primary', disabled: true });

      closeButton.onAction(() => dialog.close());
      retryButton.onAction(() => retry(this.check));
      acceptButton.onAction(() => {
        const { check } = this;
        dialog.close();
        accept(check);
      });

      dialog.setHeader(title).setContent(body).setFooter([closeButton, retryButton, acceptButton]);
      // However the dialog closes, cancel the check (which stops the model).
      editor.e.on(dialog, 'afterClose', () => {
        this.check?.cancel();
        this.check = null;
      });
      dialog.open(true);

      this.check = start({
        onRender: (html) => {
          body.innerHTML = html;
        },
        onReady: (ready) => acceptButton.setState({ disabled: !ready }),
      });
    }

    checkReply() {
      const { jodit: editor } = this;
      const draft = editor.editor.innerText.trim();
      if (!draft) return;

      this.openCheckDialog({
        title: 'Check reply',
        retryLabel: 'Check again',
        retry: (check) => check.run(),
        acceptLabel: 'Use suggested version',
        accept: (check) => {
          editor.value = sanitise(check.result.revised_version ?? '');
          editor.focus();
        },
        start: (handlers) => startReplyCheck({ client: this.client, draft, ...handlers }),
      });
    }

    toneSelection() {
      const { jodit: editor } = this;
      if (editor.s.isCollapsed()) return;

      const selection = editor.s.range.toString().trim();
      if (!selection) return;
      // Saved now, because the dialog takes focus; restored on Accept.
      const range = editor.s.range.cloneRange();
      const draft = editor.editor.innerText;
      // A selection across paragraphs is replaced with paragraphs; one within
      // a paragraph is replaced inline.
      const spansBlocks = /<(p|li|h[1-6]|div|ul|ol|blockquote)\b/i.test(editor.s.html);

      this.openCheckDialog({
        title: 'Tone selection',
        retryLabel: 'Another suggestion',
        retry: (check) => check.another(),
        acceptLabel: 'Accept',
        accept: (check) => {
          const suggestion = check.result.revised_version ?? '';
          editor.s.selectRange(range);
          editor.s.insertHTML(spansBlocks ? textToParagraphs(suggestion) : textToInline(suggestion));
          editor.synchronizeValues();
        },
        start: (handlers) => startSelectionCheck({
          client: this.client, draft, selection, ...handlers,
        }),
      });
    }
  }

  Jodit.plugins.add('tonable', TonablePlugin);

  // Toolbar controls. Add them to `buttons` / `popup.selection` by name.
  Jodit.defaultOptions.controls.tonableCheck = {
    text: 'Check reply',
    tooltip: 'Check the reply against the tone of voice',
    exec: (editor) => instances.get(editor)?.checkReply(),
  };

  Jodit.defaultOptions.controls.tonableSelection = {
    text: 'Tone',
    tooltip: 'Suggest a better-toned version of the selection',
    exec: (editor) => instances.get(editor)?.toneSelection(),
  };
}
