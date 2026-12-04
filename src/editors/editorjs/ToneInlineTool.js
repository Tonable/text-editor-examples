/**
 * Tonable tone selection for Editor.js
 * ====================================
 *
 * An Editor.js inline tool. Highlight part of a block and a "Tone" button
 * appears in Editor.js's inline toolbar, next to bold, italic and link. It
 * suggests a better-toned replacement for the passage, shown in the tool's
 * actions area (the same place the link tool shows its URL input), which
 * can be accepted or swapped for another suggestion.
 *
 * For checking the whole reply, see checkReply.js: Editor.js has no
 * toolbar or dialog API for document-wide actions, so that runs from a
 * button in your own UI.
 *
 * Setup
 * -----
 *   import ToneInlineTool from './ToneInlineTool.js';
 *   import '../../tonable/tonable.css';
 *   import './tonable-editorjs.css';
 *
 *   new EditorJS({
 *     holder,
 *     tools: {
 *       tone: {
 *         class: ToneInlineTool,
 *         config: {
 *           apiUrl: '/api/tonable',
 *           getMessages: () => thread.map(toTonableMessage),
 *           getContextMetadata: () => ({ bookingRef: ticket.bookingRef }),
 *           stream: true,                     // or () => boolean
 *         },
 *       },
 *     },
 *     // Show it in the inline toolbar (with the others you want).
 *     inlineToolbar: ['bold', 'italic', 'link', 'tone'],
 *   });
 *
 * Config
 * ------
 *   apiUrl       string, default '/api/tonable': your server-side proxy
 *   getMessages  () => ThreadMessage[]: the conversation, oldest first.
 *                Called on every check.
 *   getContextMetadata
 *                () => ContextMetadata: facts about the conversation for the
 *                model, e.g. booking reference, customer and agent names.
 *                Called on every check. See client.js.
 *   stream       boolean or () => boolean, default true
 *
 * Editor.js specifics
 * -------------------
 *   - Editor.js keeps content as blocks, and inline selections never span
 *     blocks, so a suggestion always replaces text inside one block.
 *   - The draft sent as context is the text of every block, read through
 *     the Blocks API (api.blocks.getBlockByIndex(i).holder).
 *   - The selection is saved as a cloned DOM Range when "Tone" is clicked
 *     (surround() receives it), and the suggestion is inserted there as a
 *     text node, so it can't inject markup. Editor.js notices the change and
 *     updates the block.
 *   - Editor.js has no undo. Accepting can't be undone unless you add an
 *     undo plugin (e.g. editorjs-undo).
 *   - clear() is called when the inline toolbar closes, which cancels any
 *     check in progress.
 *
 * The API calls, streaming and result panels are shared with the other
 * editors: see src/tonable/.
 */

import { createTonableClient } from '../../tonable/client.js';
import { startSelectionCheck } from '../../tonable/checks.js';

/** A button for the actions area. */
const makeButton = (label, onClick, primary = false) => {
  const button = document.createElement('button');
  button.type = 'button';
  button.textContent = label;
  if (primary) button.className = 'ejs-tonable-primary';
  button.addEventListener('click', onClick);
  return button;
};

export default class ToneInlineTool {
  static isInline = true;

  static title = 'Tone';

  /**
   * @param {{ api: import('@editorjs/editorjs').API,
   *   config: import('../../tonable/client.js').TonableOptions }} args
   */
  constructor({ api, config }) {
    this.api = api;
    this.client = createTonableClient(config);
    this.check = null;
    this.range = null;

    // The actions area: result panel and buttons.
    this.actions = document.createElement('div');
    this.actions.className = 'ejs-tonable';
    this.content = document.createElement('div');
    this.buttons = document.createElement('div');
    this.buttons.className = 'ejs-tonable-buttons';
    this.actions.append(this.content, this.buttons);
    // Keep the selection in the block when buttons are clicked.
    this.actions.addEventListener('mousedown', (event) => event.preventDefault());

    this.anotherButton = makeButton('Another suggestion', () => this.check?.another());
    this.acceptButton = makeButton('Accept', () => this.accept(), true);
    this.buttons.append(this.anotherButton, this.acceptButton);
  }

  /** The button in the inline toolbar. */
  render() {
    this.button = document.createElement('button');
    this.button.type = 'button';
    this.button.className = 'ejs-tonable-tool';
    this.button.textContent = 'Tone';
    return this.button;
  }

  /** Shown under the toolbar when the tool is clicked. */
  renderActions() {
    return this.actions;
  }

  /** Called when "Tone" is clicked, with the selected range. */
  surround(range) {
    if (!range || range.collapsed) return;
    const selection = range.toString().trim();
    if (!selection) return;

    this.check?.cancel();
    this.range = range.cloneRange();

    this.check = startSelectionCheck({
      client: this.client,
      draft: this.draftText(),
      selection,
      onRender: (html) => {
        this.content.innerHTML = html;
      },
      onReady: (ready) => {
        this.acceptButton.disabled = !ready;
      },
    });
  }

  /** The whole reply as plain text: each block's text, separated by blank lines. */
  draftText() {
    const { blocks } = this.api;
    return Array.from({ length: blocks.getBlocksCount() }, (_, index) => blocks.getBlockByIndex(index))
      .map((block) => block?.holder.innerText.trim())
      .filter(Boolean)
      .join('\n\n');
  }

  accept() {
    const suggestion = (this.check?.result?.revised_version ?? '').trim().replace(/\s*\n+\s*/g, ' ');
    if (!suggestion || !this.range) return;

    // Text node, so model output can't inject markup.
    this.range.deleteContents();
    const text = document.createTextNode(suggestion);
    this.range.insertNode(text);

    // Select the new text, so it's clear what changed.
    const selected = document.createRange();
    selected.selectNodeContents(text);
    const windowSelection = window.getSelection();
    windowSelection.removeAllRanges();
    windowSelection.addRange(selected);

    this.api.inlineToolbar.close();
  }

  /** The tool isn't a format, so it's never "active". */
  // eslint-disable-next-line class-methods-use-this
  checkState() {
    return false;
  }

  /** Called when the inline toolbar closes: cancel any check. */
  clear() {
    this.check?.cancel();
    this.check = null;
    this.range = null;
    this.content.replaceChildren();
  }
}
