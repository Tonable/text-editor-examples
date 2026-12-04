/**
 * Tonable tone checks for Quill
 * =============================
 *
 * A Quill 2 module that checks an agent's reply against the brand's tone of
 * voice, in the context of the conversation it belongs to. Quill has no
 * dialog API, so results are shown in a Quill tooltip: the same UI class
 * Quill's own link editor uses, positioned inside the editor.
 *
 * Features
 * --------
 * Check reply (a toolbar button)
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
 *   import Quill from 'quill';
 *   import TonableModule from './TonableModule.js';
 *   import 'quill/dist/quill.snow.css';
 *   import '../../tonable/tonable.css';
 *   import './tonable-quill.css';
 *
 *   Quill.register('modules/tonable', TonableModule);
 *
 *   new Quill(element, {
 *     theme: 'snow',
 *     modules: {
 *       toolbar: {
 *         container: [['bold', 'italic'], ['tonable-check']],
 *         // Toolbar buttons need their handler in the toolbar config, because
 *         // the toolbar is built before other modules.
 *         handlers: { 'tonable-check': TonableModule.toolbarHandler },
 *       },
 *       tonable: {
 *         apiUrl: '/api/tonable',
 *         getMessages: () => thread.map(toTonableMessage),
 *         getContextMetadata: () => ({ bookingRef: ticket.bookingRef }),
 *         stream: true,                       // or () => boolean
 *       },
 *     },
 *   });
 *
 * Options (`modules.tonable`)
 * ---------------------------
 *   apiUrl       string, default '/api/tonable': your server-side proxy
 *   getMessages  () => ThreadMessage[]: the conversation, oldest first.
 *                Called on every check.
 *   getContextMetadata
 *                () => ContextMetadata: facts about the conversation for the
 *                model, e.g. booking reference, customer and agent names.
 *                Called on every check. See client.js.
 *   stream       boolean or () => boolean, default true: stream results into
 *                the tooltip, or wait for the complete result.
 *
 * Quill specifics
 * ---------------
 *   - Plain text for the API: quill.getText() and quill.getText(index, length).
 *   - Quill positions are plain character offsets, so the selection is saved
 *     as { index, length }. Before replacing, the plugin checks the text
 *     there is still the selected text, in case the reply was edited while
 *     the check ran.
 *   - Changes are made with one Delta through updateContents()/setContents()
 *     with source 'user', between history.cutoff() calls, so each accept is
 *     exactly one undo step.
 *   - Buttons in the tooltip cancel `mousedown`, so clicking them doesn't
 *     take focus (and the selection) away from the editor.
 *
 * The API calls, streaming and result panels are shared with the other
 * editors: see src/tonable/.
 */

import Quill from 'quill';

import { createTonableClient } from '../../tonable/client.js';
import { startReplyCheck, startSelectionCheck } from '../../tonable/checks.js';
import { sanitise } from '../../tonable/render.js';
import TonableTooltip from './TonableTooltip.js';

const Delta = Quill.import('delta');
const { Scope } = Quill.import('parchment');

export default class TonableModule {
  /** Toolbar handler for the 'tonable-check' button; `this` is the toolbar. */
  static toolbarHandler() {
    this.quill.getModule('tonable').checkReply();
  }

  /**
   * @param {Quill} quill
   * @param {import('../../tonable/client.js').TonableOptions} options
   */
  constructor(quill, options) {
    this.quill = quill;
    this.client = createTonableClient(options);
    this.tooltip = new TonableTooltip(quill);
    this.check = null;

    this.labelToolbarButton();

    // Offer "Tone" under any non-empty selection, unless a check is open.
    quill.on(Quill.events.SELECTION_CHANGE, (range) => {
      if (this.check) return;
      if (range?.length && quill.getText(range.index, range.length).trim()) {
        this.offerTone(range);
      } else {
        this.tooltip.hide();
      }
    });
  }

  /** The toolbar renders custom buttons empty: give it a label, and disable it while the reply is empty. */
  labelToolbarButton() {
    const button = this.quill.getModule('toolbar')?.container.querySelector('.ql-tonable-check');
    if (!button) return;
    button.textContent = 'Check reply';
    button.title = 'Check the reply against the tone of voice';
    const update = () => {
      button.disabled = !this.quill.getText().trim();
    };
    this.quill.on(Quill.events.TEXT_CHANGE, update);
    update();
  }

  close() {
    this.check?.cancel();
    this.check = null;
    this.tooltip.hide();
    this.quill.focus();
  }

  /**
   * Runs a check in the tooltip.
   * @param {object} config
   * @param {object} config.bounds  Where to show the tooltip.
   * @param {(handlers: object) => object} config.start  startReplyCheck / startSelectionCheck.
   * @param {{ label: string, onClick: (check: object) => void }} config.retry
   * @param {string} config.acceptLabel
   * @param {(check: object) => void} config.accept
   */
  openCheck({
    bounds, start, retry, acceptLabel, accept,
  }) {
    this.check?.cancel();

    const buttons = this.tooltip.open({
      bounds,
      buttons: [
        { name: 'close', label: 'Close', onClick: () => this.close() },
        { name: 'retry', label: retry.label, onClick: () => retry.onClick(this.check) },
        {
          name: 'accept',
          label: acceptLabel,
          primary: true,
          onClick: () => {
            const { check } = this;
            this.close();
            accept(check);
          },
        },
      ],
    });

    this.check = start({
      onRender: (html) => this.tooltip.setContent(html),
      onReady: (ready) => {
        buttons.accept.disabled = !ready;
      },
    });
  }

  /** Shows the small "Tone" button under a selection. */
  offerTone(range) {
    this.tooltip.open({
      bounds: this.quill.getBounds(range.index, range.length),
      buttons: [{ name: 'tone', label: 'Tone', onClick: () => this.toneSelection(range) }],
    });
  }

  checkReply() {
    const { quill } = this;
    const draft = quill.getText().trim();
    if (!draft) return;

    this.openCheck({
      // Top of the editor, full width.
      bounds: {
        left: 0, width: quill.root.clientWidth, top: 0, bottom: 0, height: 0,
      },
      start: (handlers) => startReplyCheck({ client: this.client, draft, ...handlers }),
      retry: { label: 'Check again', onClick: (check) => check.run() },
      acceptLabel: 'Use suggested version',
      accept: (check) => {
        const html = sanitise(check.result.revised_version ?? '');
        quill.history.cutoff();
        quill.setContents(quill.clipboard.convert({ html }), Quill.sources.USER);
        quill.history.cutoff();
      },
    });
  }

  /** @param {{ index: number, length: number }} range */
  toneSelection({ index, length }) {
    const { quill } = this;
    const selection = quill.getText(index, length);
    const draft = quill.getText();
    // A selection across lines is replaced with lines; one within a line is
    // replaced inline.
    const spansLines = selection.trimEnd().includes('\n');

    this.openCheck({
      bounds: quill.getBounds(index, length),
      start: (handlers) => startSelectionCheck({
        client: this.client, draft, selection: selection.trim(), ...handlers,
      }),
      retry: { label: 'Another suggestion', onClick: (check) => check.another() },
      acceptLabel: 'Accept',
      accept: (check) => {
        // The reply may have been edited while the check ran.
        if (quill.getText(index, length) !== selection) {
          quill.setSelection(index, 0, Quill.sources.SILENT);
          return;
        }
        let suggestion = (check.result.revised_version ?? '').trim();
        if (!spansLines) suggestion = suggestion.replace(/\s*\n+\s*/g, ' ');

        // Keep the passage's inline formatting (bold, links…), not its line
        // formatting (lists, headings), which belongs to the line.
        const formats = Object.fromEntries(Object.entries(quill.getFormat(index, length))
          .filter(([name]) => quill.scroll.query(name, Scope.INLINE)));

        quill.history.cutoff();
        quill.updateContents(
          new Delta().retain(index).delete(length).insert(suggestion, formats),
          Quill.sources.USER,
        );
        quill.history.cutoff();
        quill.setSelection(index, suggestion.length, Quill.sources.SILENT);
      },
    });
  }
}
