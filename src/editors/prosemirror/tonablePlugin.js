/**
 * Tonable tone checks for ProseMirror
 * ===================================
 *
 * A ProseMirror plugin that checks an agent's reply against the brand's tone
 * of voice, in the context of the conversation it belongs to. ProseMirror has
 * no built-in UI, so it follows ProseMirror's own patterns: a plugin view
 * renders a tooltip next to the selection (as in the ProseMirror "tooltip"
 * example), and a prosemirror-menu MenuItem adds "Check reply" to the menu
 * bar.
 *
 * The same approach works for editors built on ProseMirror, such as Tiptap
 * (wrap the plugin in an Extension's addProseMirrorPlugins()).
 *
 * Features
 * --------
 * Check reply (checkReplyMenuItem, or call checkReply(view) from your UI)
 *   Scores the whole reply and offers a suggested version. "Use suggested
 *   version" replaces the reply in one undoable step.
 *
 * Tone selection
 *   Like a spell checker. Highlight part of the reply and a "Tone" button
 *   appears under it. It suggests a replacement for just that passage, which
 *   can be accepted or swapped for another suggestion.
 *
 * Setup
 * -----
 *   import { tonablePlugin, checkReplyMenuItem } from './tonablePlugin.js';
 *   import '../../tonable/tonable.css';
 *   import './tonable-prosemirror.css';
 *
 *   const menu = buildMenuItems(schema).fullMenu;
 *   menu.push([checkReplyMenuItem()]);
 *
 *   EditorState.create({
 *     doc,
 *     plugins: [
 *       ...exampleSetup({ schema, menuContent: menu }),
 *       tonablePlugin({
 *         apiUrl: '/api/tonable',
 *         getMessages: () => thread.map(toTonableMessage),
 *         getContextMetadata: () => ({ bookingRef: ticket.bookingRef }),
 *         stream: true,                       // or () => boolean
 *       }),
 *     ],
 *   });
 *
 * The tooltip is positioned relative to the editor's parent element, which
 * must be positioned (e.g. `position: relative`).
 *
 * Options
 * -------
 *   apiUrl       string, default '/api/tonable': your server-side proxy
 *   getMessages  () => ThreadMessage[]: the conversation, oldest first.
 *                Called on every check.
 *   getContextMetadata
 *                () => ContextMetadata: facts about the conversation for the
 *                model, e.g. booking reference, customer and agent names.
 *                Called on every check. See client.js.
 *   stream       boolean or () => boolean, default true
 *
 * ProseMirror specifics
 * ---------------------
 *   - Plain text for the API: doc.textBetween(from, to, '\n\n', '\n'), with
 *     blank lines between blocks and newlines for hard breaks.
 *   - The selected range is kept in plugin state and mapped through every
 *     transaction (tr.mapping), so it still covers the right text if the
 *     reply is edited while the check runs.
 *   - Each accept is a single transaction, so a single undo step.
 *     tr.insertText(text, from, to) keeps the marks (bold, links…) at the
 *     start of the passage. The whole-reply suggestion is parsed into the
 *     schema with DOMParser, so it can only contain what the schema allows.
 *   - The tooltip cancels `mousedown`, so clicking it doesn't take focus
 *     (and the selection) away from the editor.
 *
 * The API calls, streaming and result panels are shared with the other
 * editors: see src/tonable/.
 */

import { DOMParser } from 'prosemirror-model';
import { Plugin, PluginKey } from 'prosemirror-state';
import { MenuItem } from 'prosemirror-menu';

import { createTonableClient } from '../../tonable/client.js';
import { startReplyCheck, startSelectionCheck } from '../../tonable/checks.js';
import { sanitise, textToParagraphs } from '../../tonable/render.js';

/** Plugin state: the range being checked, or null. */
const tonableKey = new PluginKey('tonable');

/** Plain text between two positions: blank lines between blocks. */
const textBetween = (doc, from, to) => doc.textBetween(from, to, '\n\n', '\n');

/** Parses safe HTML into a slice of the editor's schema. */
const parseHtml = (schema, html) => {
  const element = document.createElement('div');
  element.innerHTML = html;
  return DOMParser.fromSchema(schema).parseSlice(element);
};

/** The tooltip: one per editor, created by the plugin view. */
class TonableTooltip {
  constructor(view, client) {
    this.view = view;
    this.client = client;
    this.check = null;

    this.dom = document.createElement('div');
    this.dom.className = 'pm-tonable';
    this.dom.hidden = true;
    this.content = document.createElement('div');
    this.actions = document.createElement('div');
    this.actions.className = 'pm-tonable-actions';
    this.dom.append(this.content, this.actions);
    // Keep focus and the selection in the editor when buttons are clicked.
    this.dom.addEventListener('mousedown', (event) => event.preventDefault());
    view.dom.parentNode.append(this.dom);
  }

  /** Called by ProseMirror after every state change. */
  update(view) {
    if (this.check) return;
    const { from, to, empty } = view.state.selection;
    if (empty || !textBetween(view.state.doc, from, to).trim()) {
      this.hide();
      return;
    }
    this.open({
      at: to,
      buttons: [{ label: 'Tone', onClick: () => this.toneSelection() }],
    });
  }

  destroy() {
    this.check?.cancel();
    this.dom.remove();
  }

  hide() {
    this.dom.hidden = true;
  }

  /**
   * Shows the tooltip under document position `at` (or at the top), with
   * buttons.
   * @returns {HTMLButtonElement[]}
   */
  open({ at = null, html = '', buttons }) {
    this.content.innerHTML = html;
    this.content.hidden = !html;
    const elements = buttons.map(({ label, primary, onClick }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      if (primary) button.className = 'pm-tonable-primary';
      button.addEventListener('click', onClick);
      return button;
    });
    this.actions.replaceChildren(...elements);
    this.dom.hidden = false;

    // Position relative to the editor's (positioned) parent.
    const parentBox = this.dom.offsetParent.getBoundingClientRect();
    if (at === null) {
      // Top left of the editable area, below any menu bar.
      const editorBox = this.view.dom.getBoundingClientRect();
      this.dom.style.left = `${editorBox.left - parentBox.left + 8}px`;
      this.dom.style.top = `${editorBox.top - parentBox.top + 8}px`;
    } else {
      const coords = this.view.coordsAtPos(at);
      const left = Math.min(coords.left - parentBox.left, parentBox.width - this.dom.offsetWidth - 8);
      this.dom.style.left = `${Math.max(8, left)}px`;
      this.dom.style.top = `${coords.bottom - parentBox.top + 6}px`;
    }
    return elements;
  }

  close() {
    this.check?.cancel();
    this.check = null;
    this.view.dispatch(this.view.state.tr.setMeta(tonableKey, null));
    this.hide();
    this.view.focus();
  }

  /** Runs a check in the tooltip. */
  openCheck({
    at, start, retry, acceptLabel, accept,
  }) {
    this.check?.cancel();
    const [, , acceptButton] = this.open({
      at,
      buttons: [
        { label: 'Close', onClick: () => this.close() },
        { label: retry.label, onClick: () => retry.onClick(this.check) },
        {
          label: acceptLabel,
          primary: true,
          onClick: () => {
            const { check } = this;
            accept(check);
            this.close();
          },
        },
      ],
    });

    this.check = start({
      onRender: (html) => {
        this.content.innerHTML = html;
        this.content.hidden = false;
      },
      onReady: (ready) => {
        acceptButton.disabled = !ready;
      },
    });
  }

  checkReply() {
    const { view } = this;
    const draft = textBetween(view.state.doc, 0, view.state.doc.content.size).trim();
    if (!draft) return;

    this.openCheck({
      at: null,
      start: (handlers) => startReplyCheck({ client: this.client, draft, ...handlers }),
      retry: { label: 'Check again', onClick: (check) => check.run() },
      acceptLabel: 'Use suggested version',
      accept: (check) => {
        const { state } = view;
        const slice = parseHtml(state.schema, sanitise(check.result.revised_version ?? ''));
        view.dispatch(state.tr.replaceRange(0, state.doc.content.size, slice).scrollIntoView());
      },
    });
  }

  toneSelection() {
    const { view } = this;
    const { from, to } = view.state.selection;
    const selection = textBetween(view.state.doc, from, to).trim();
    const draft = textBetween(view.state.doc, 0, view.state.doc.content.size);
    // A selection across blocks is replaced with paragraphs; one within a
    // block is replaced inline.
    const spansBlocks = !view.state.selection.$from.sameParent(view.state.selection.$to);

    // Remember the range in plugin state, so it's mapped through any edits.
    view.dispatch(view.state.tr.setMeta(tonableKey, { from, to }));

    this.openCheck({
      at: to,
      start: (handlers) => startSelectionCheck({
        client: this.client, draft, selection, ...handlers,
      }),
      retry: { label: 'Another suggestion', onClick: (check) => check.another() },
      acceptLabel: 'Accept',
      accept: (check) => {
        const range = tonableKey.getState(view.state);
        if (!range || range.from >= range.to) return;
        const suggestion = (check.result.revised_version ?? '').trim();
        const { state } = view;
        const tr = spansBlocks
          ? state.tr.replaceRange(range.from, range.to, parseHtml(state.schema, textToParagraphs(suggestion)))
          : state.tr.insertText(suggestion.replace(/\s*\n+\s*/g, ' '), range.from, range.to);
        view.dispatch(tr.scrollIntoView());
      },
    });
  }
}

/** The tooltip of each editor view, so menu items and your UI can reach it. */
const tooltips = new WeakMap();

/**
 * Creates the plugin.
 * @param {import('../../tonable/client.js').TonableOptions} options
 */
export const tonablePlugin = (options) => {
  const client = createTonableClient(options);

  return new Plugin({
    key: tonableKey,
    state: {
      init: () => null,
      // Set with tr.setMeta(tonableKey, range | null); otherwise mapped
      // through each change, so it keeps covering the same text.
      apply: (tr, range) => {
        const meta = tr.getMeta(tonableKey);
        if (meta !== undefined) return meta;
        if (!range || !tr.docChanged) return range;
        return { from: tr.mapping.map(range.from, 1), to: tr.mapping.map(range.to, -1) };
      },
    },
    view: (view) => {
      const tooltip = new TonableTooltip(view, client);
      tooltips.set(view, tooltip);
      return tooltip;
    },
  });
};

/**
 * Checks the whole reply. Call from your own UI, or use checkReplyMenuItem.
 * @param {import('prosemirror-view').EditorView} view
 */
export const checkReply = (view) => tooltips.get(view)?.checkReply();

/** A prosemirror-menu item for the menu bar: "Check reply". */
export const checkReplyMenuItem = () => new MenuItem({
  label: 'Check reply',
  title: 'Check the reply against the tone of voice',
  class: 'pm-tonable-menu-item',
  enable: (state) => state.doc.textContent.trim() !== '',
  run: (state, dispatch, view) => checkReply(view),
});
