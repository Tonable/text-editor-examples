/**
 * Tonable "Check reply" for Editor.js
 * ===================================
 *
 * Checks the whole reply and offers a suggested version. Editor.js has no
 * toolbar or dialog API for document-wide actions, so call this from a
 * button in your own UI. It shows the result in a native <dialog>.
 *
 *   import { checkReply } from './checkReply.js';
 *
 *   checkButton.addEventListener('click', () => checkReply({
 *     editor,                                  // your EditorJS instance
 *     apiUrl: '/api/tonable',
 *     getMessages: () => thread.map(toTonableMessage),
 *     getContextMetadata: () => ({ bookingRef: ticket.bookingRef }),
 *     stream: true,
 *   }));
 *
 * Editor.js specifics
 * -------------------
 *   - The draft is built from editor.save(): the text of each paragraph and
 *     list item, with blank lines between blocks.
 *   - The suggestion comes back as HTML. On accept it's sanitised and turned
 *     into paragraph and list blocks (htmlToBlocks), then loaded with
 *     editor.render(). Editor.js has no undo, so this can't be undone unless
 *     you add an undo plugin.
 *
 * Uses the shared API client and result panel in src/tonable/.
 */

import { createTonableClient } from '../../tonable/client.js';
import { startReplyCheck } from '../../tonable/checks.js';
import { sanitise } from '../../tonable/render.js';

/** Text content of Editor.js inline HTML (paragraph text, list items). */
const inlineText = (html) => {
  const element = document.createElement('div');
  element.innerHTML = html.replace(/<br\s*\/?>/gi, '\n');
  return element.textContent;
};

/** List block items (List 2.x nested format) as lines of text. */
const listLines = (items = []) => items.flatMap((item) => [
  inlineText(item.content ?? item),
  ...listLines(item.items),
]);

/**
 * The reply as plain text, from Editor.js saved data.
 * @param {{ blocks: { type: string, data: object }[] }} data
 */
export const blocksToText = ({ blocks }) => blocks.map(({ type, data }) => {
  if (type === 'list') return listLines(data.items).join('\n');
  return inlineText(data.text ?? '');
}).filter((text) => text.trim()).join('\n\n');

/**
 * Sanitised HTML to paragraph and list blocks.
 * @param {string} html  Must already be sanitised.
 */
export const htmlToBlocks = (html) => {
  const element = document.createElement('div');
  element.innerHTML = html;
  return [...element.children].flatMap((child) => {
    if (child.tagName === 'UL' || child.tagName === 'OL') {
      return [{
        type: 'list',
        data: {
          style: child.tagName === 'OL' ? 'ordered' : 'unordered',
          meta: {},
          items: [...child.children].map((li) => ({ content: li.innerHTML, meta: {}, items: [] })),
        },
      }];
    }
    return [{ type: 'paragraph', data: { text: child.innerHTML } }];
  });
};

/**
 * Opens the "Check reply" dialog.
 * @param {object} options
 * @param {import('@editorjs/editorjs').default} options.editor
 * @param {string} [options.apiUrl]
 * @param {() => object[]} [options.getMessages]
 * @param {() => object} [options.getContextMetadata]
 * @param {boolean | (() => boolean)} [options.stream]
 */
export const checkReply = async ({ editor, ...clientOptions }) => {
  const draft = blocksToText(await editor.save()).trim();
  if (!draft) return;

  const client = createTonableClient(clientOptions);

  const dialog = document.createElement('dialog');
  dialog.className = 'ejs-tonable-dialog';
  dialog.innerHTML = `
    <h2>Check reply</h2>
    <div class="ejs-tonable-dialog-body"></div>
    <div class="ejs-tonable-buttons">
      <button type="button" data-action="close">Close</button>
      <button type="button" data-action="again">Check again</button>
      <button type="button" data-action="accept" class="ejs-tonable-primary" disabled>Use suggested version</button>
    </div>`;
  document.body.append(dialog);

  const body = dialog.querySelector('.ejs-tonable-dialog-body');
  const acceptButton = dialog.querySelector('[data-action="accept"]');

  const check = startReplyCheck({
    client,
    draft,
    onRender: (html) => {
      body.innerHTML = html;
    },
    onReady: (ready) => {
      acceptButton.disabled = !ready;
    },
  });

  // However the dialog closes (button or Escape), cancel and clean up.
  dialog.addEventListener('close', () => {
    check.cancel();
    dialog.remove();
  });

  dialog.addEventListener('click', async (event) => {
    const { action } = event.target.dataset ?? {};
    if (action === 'close') dialog.close();
    if (action === 'again') check.run();
    if (action === 'accept') {
      const blocks = htmlToBlocks(sanitise(check.result.revised_version ?? ''));
      dialog.close();
      await editor.render({ blocks });
    }
  });

  dialog.showModal();
};
