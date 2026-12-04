// The tooltip TonableModule shows results in: Quill's own tooltip class
// (as used by its link editor), with a content area and a row of buttons.

import Quill from 'quill';

const Tooltip = Quill.import('ui/tooltip');

/** A Quill tooltip with a content area and a row of buttons. */
export default class TonableTooltip extends Tooltip {
  static TEMPLATE = '<div class="ql-tonable-content"></div><div class="ql-tonable-actions"></div>';

  constructor(quill) {
    super(quill, quill.options.bounds);
    this.root.classList.add('ql-tonable');
    this.content = this.root.querySelector('.ql-tonable-content');
    this.actions = this.root.querySelector('.ql-tonable-actions');
    // Keep focus and the selection in the editor when buttons are clicked.
    this.root.addEventListener('mousedown', (event) => event.preventDefault());
  }

  /**
   * Shows the tooltip under `bounds` (as from quill.getBounds) with buttons.
   * @param {object} config
   * @param {{ left: number, top: number, width: number, height: number, bottom: number }} config.bounds
   * @param {string} [config.html]  Content. Must already be safe.
   * @param {{ name: string, label: string, primary?: boolean, onClick: () => void }[]} config.buttons
   * @returns {Record<string, HTMLButtonElement>} The buttons, by name.
   */
  open({ bounds, html = '', buttons }) {
    this.content.innerHTML = html;
    this.content.hidden = !html;
    const elements = {};
    this.actions.replaceChildren(...buttons.map(({
      name, label, primary, onClick,
    }) => {
      const button = document.createElement('button');
      button.type = 'button';
      button.textContent = label;
      if (primary) button.classList.add('ql-tonable-primary');
      button.addEventListener('click', onClick);
      elements[name] = button;
      return button;
    }));
    this.show();
    this.position(bounds);
    this.bounds = bounds;
    return elements;
  }

  /** Replaces the content, keeping the tooltip under the same text. */
  setContent(html) {
    this.content.innerHTML = html;
    this.content.hidden = false;
    this.position(this.bounds);
  }
}
