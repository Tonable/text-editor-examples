/**
 * Tonable tone checks for CKEditor 5
 * ==================================
 *
 * A CKEditor 5 plugin that checks an agent's reply against the brand's tone
 * of voice, in the context of the conversation it belongs to. It uses
 * CKEditor's own UI: toolbar buttons, the balloon toolbar and the Dialog
 * plugin.
 *
 * Features
 * --------
 * Check reply ("tonableCheck" toolbar button)
 *   Scores the whole reply and offers a suggested version. "Use suggested
 *   version" replaces the reply in one undoable step.
 *
 * Tone selection ("tonableSelection" button, in the balloon toolbar)
 *   Highlight part of the reply and a "Tone" button appears next to it. It
 *   suggests a replacement for just that passage, which can be accepted or
 *   swapped for another suggestion.
 *
 * Setup
 * -----
 *   import { ClassicEditor, BalloonToolbar, Essentials, Paragraph } from 'ckeditor5';
 *   import TonablePlugin from './TonablePlugin.js';
 *   import 'ckeditor5/ckeditor5.css';
 *   import '../../tonable/tonable.css';
 *
 *   ClassicEditor.create(element, {
 *     licenseKey: 'GPL',                      // or your commercial key
 *     plugins: [Essentials, Paragraph, BalloonToolbar, TonablePlugin],
 *     toolbar: ['undo', 'redo', '|', 'tonableCheck'],
 *     balloonToolbar: ['tonableSelection'],   // the "Tone" button on selections
 *     tonable: {
 *       apiUrl: '/api/tonable',
 *       getMessages: () => thread.map(toTonableMessage),
 *       getContextMetadata: () => ({ bookingRef: ticket.bookingRef }),
 *       stream: true,                         // or () => boolean
 *     },
 *   });
 *
 * Config (`tonable`)
 * ------------------
 *   apiUrl       string, default '/api/tonable': your server-side proxy
 *   getMessages  () => ThreadMessage[]: the conversation, oldest first.
 *                Called on every check.
 *   getContextMetadata
 *                () => ContextMetadata: facts about the conversation for the
 *                model, e.g. booking reference, customer and agent names.
 *                Called on every check. See client.js.
 *   stream       boolean or () => boolean, default true: stream results into
 *                the dialog, or wait for the complete result.
 *
 * CKEditor specifics
 * ------------------
 *   - Plain text for the API: the model is converted to a view with
 *     editor.data.toView(), then to text with viewToPlainText(), which is
 *     what CKEditor uses for plain-text copy.
 *   - The selection is saved as a ModelLiveRange before the dialog opens.
 *     A live range moves with any edits made while the check runs, so the
 *     suggestion still replaces the right text.
 *   - Changes go through editor.model.change() and model.insertContent(), so
 *     each accept is one undo step and respects the schema.
 *   - Dialog action buttons are created through `onCreate`, which gives the
 *     ButtonView, so Accept can be disabled until the result is complete.
 *
 * The API calls, streaming and result panels are shared with the other
 * editors: see src/tonable/.
 */

import {
  ButtonView, Dialog, ModelLiveRange, Plugin, View, viewToPlainText,
} from 'ckeditor5';

import { createTonableClient } from '../../tonable/client.js';
import { startReplyCheck, startSelectionCheck } from '../../tonable/checks.js';
import { sanitise, textToParagraphs } from '../../tonable/render.js';

export default class TonablePlugin extends Plugin {
  static get pluginName() {
    return 'Tonable';
  }

  static get requires() {
    return [Dialog];
  }

  init() {
    const { editor } = this;

    editor.config.define('tonable', {
      apiUrl: '/api/tonable', getMessages: () => [], getContextMetadata: () => undefined, stream: true,
    });
    this.client = createTonableClient(editor.config.get('tonable'));

    editor.ui.componentFactory.add('tonableCheck', (locale) => {
      const button = new ButtonView(locale);
      button.set({ label: 'Check reply', withText: true, tooltip: 'Check the reply against the tone of voice' });

      // Disabled while the reply is empty.
      const update = () => {
        button.isEnabled = !editor.isReadOnly && this.toPlainText(editor.model.document.getRoot()).trim() !== '';
      };
      this.listenTo(editor.model.document, 'change:data', update);
      update();

      button.on('execute', () => this.checkReply());
      return button;
    });

    editor.ui.componentFactory.add('tonableSelection', (locale) => {
      const button = new ButtonView(locale);
      button.set({ label: 'Tone', withText: true, tooltip: 'Suggest a better-toned version of the selection' });

      const update = () => {
        button.isEnabled = !editor.isReadOnly && !editor.model.document.selection.isCollapsed;
      };
      this.listenTo(editor.model.document.selection, 'change:range', update);
      update();

      button.on('execute', () => this.toneSelection());
      return button;
    });
  }

  /**
   * Plain text of a model element or document fragment.
   * @param {import('ckeditor5').ModelElement | import('ckeditor5').ModelDocumentFragment} modelItem
   */
  toPlainText(modelItem) {
    const { editor } = this;
    return viewToPlainText(editor.data.htmlProcessor.domConverter, editor.data.toView(modelItem));
  }

  /**
   * Opens CKEditor's dialog with a check's result panel as its content.
   *
   * @param {object} config
   * @param {string} config.title
   * @param {string} config.acceptLabel
   * @param {{ label: string, onExecute: (check: object) => void }} config.retry
   * @param {(handlers: { onRender: Function, onReady: Function }) => object} config.start
   * @param {(check: object) => void} config.accept
   * @param {() => void} [config.onClose]  Called however the dialog closes.
   */
  openCheckDialog({
    title, acceptLabel, retry, start, accept, onClose = () => {},
  }) {
    const { editor } = this;
    const dialog = editor.plugins.get('Dialog');

    const content = new View(editor.locale);
    content.setTemplate({
      tag: 'div',
      attributes: { class: 'tonable-ck-dialog', style: 'padding: 16px 20px; width: min(560px, 80vw); max-height: 60vh; overflow-y: auto;' },
    });

    let acceptButton = null;
    let check = null;

    dialog.show({
      id: 'tonable',
      title,
      content,
      isModal: true,
      actionButtons: [
        { label: 'Close', withText: true, onExecute: () => dialog.hide() },
        { label: retry.label, withText: true, onExecute: () => retry.onExecute(check) },
        {
          label: acceptLabel,
          withText: true,
          class: 'ck-button-action',
          onCreate: (button) => {
            acceptButton = button;
            button.isEnabled = false;
          },
          onExecute: () => {
            accept(check);
            dialog.hide();
            editor.editing.view.focus();
          },
        },
      ],
      // Closing cancels the request, so the model stops too.
      onHide: () => {
        check?.cancel();
        onClose();
      },
    });

    check = start({
      onRender: (html) => {
        if (content.element) content.element.innerHTML = html;
      },
      onReady: (ready) => {
        if (acceptButton) acceptButton.isEnabled = ready;
      },
    });
  }

  checkReply() {
    const { editor } = this;
    const draft = this.toPlainText(editor.model.document.getRoot()).trim();
    if (!draft) return;

    this.openCheckDialog({
      title: 'Check reply',
      acceptLabel: 'Use suggested version',
      retry: { label: 'Check again', onExecute: (check) => check.run() },
      start: (handlers) => startReplyCheck({ client: this.client, draft, ...handlers }),
      accept: (check) => {
        // Replaces everything in one undo step.
        editor.model.change((writer) => {
          const root = editor.model.document.getRoot();
          const content = editor.data.parse(sanitise(check.result.revised_version ?? ''));
          editor.model.insertContent(content, writer.createRangeIn(root));
        });
      },
    });
  }

  toneSelection() {
    const { editor } = this;
    const { model } = editor;
    const modelSelection = model.document.selection;
    if (modelSelection.isCollapsed) return;

    const selection = this.toPlainText(model.getSelectedContent(modelSelection)).trim();
    if (!selection) return;

    const draft = this.toPlainText(model.document.getRoot());
    const range = modelSelection.getFirstRange();
    // Moves with any edits made while the dialog is open.
    const savedRange = ModelLiveRange.fromRange(range);
    // A selection across paragraphs is replaced with paragraphs; one within
    // a paragraph is replaced with text that keeps the passage's formatting.
    const spansBlocks = range.start.parent !== range.end.parent;
    const firstText = [...range.getItems()].find((item) => item.is('$textProxy'));
    const attributes = firstText ? Object.fromEntries(firstText.getAttributes()) : {};

    this.openCheckDialog({
      title: 'Tone selection',
      acceptLabel: 'Accept',
      retry: { label: 'Another suggestion', onExecute: (check) => check.another() },
      start: (handlers) => startSelectionCheck({
        client: this.client, draft, selection, ...handlers,
      }),
      accept: (check) => {
        const suggestion = (check.result.revised_version ?? '').trim();
        model.change((writer) => {
          const content = spansBlocks
            ? editor.data.parse(textToParagraphs(suggestion))
            : writer.createText(suggestion.replace(/\s*\n+\s*/g, ' '), attributes);
          model.insertContent(content, savedRange.toRange());
        });
      },
      onClose: () => savedRange.detach(),
    });
  }
}
