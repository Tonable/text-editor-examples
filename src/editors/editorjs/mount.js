// Example app glue: creates an Editor.js editor (paragraphs and lists) with
// the Tonable inline tool, and a "Check reply" button above it. The parts to
// copy into your own app are the `tools` config and the checkReply() call;
// see ToneInlineTool.js and checkReply.js.

import EditorJS from '@editorjs/editorjs';
import List from '@editorjs/list';

import ToneInlineTool from './ToneInlineTool.js';
import { checkReply, htmlToBlocks } from './checkReply.js';
import '../../tonable/tonable.css';
import './tonable-editorjs.css';

/** Editor.js blocks to HTML, for sending the reply. */
const listHtml = (style, items = []) => {
  const tag = style === 'ordered' ? 'ol' : 'ul';
  return `<${tag}>${items.map((item) => `<li>${item.content}${item.items?.length ? listHtml(style, item.items) : ''}</li>`).join('')}</${tag}>`;
};
const blocksToHtml = ({ blocks }) => blocks.map(({ type, data }) => (type === 'list'
  ? listHtml(data.style, data.items)
  : `<p>${data.text}</p>`)).join('');

/** @type {import('../index.js').MountEditor} */
export default async function mount(element, {
  html, getMessages, getContextMetadata, stream,
}) {
  let streaming = stream;
  const tonable = {
    apiUrl: '/api/tonable',
    getMessages,
    getContextMetadata,
    // A function, so the switch in the header applies to the next check.
    stream: () => streaming,
  };

  // Editor.js has no toolbar for document-wide actions, so "Check reply" is
  // a button in the app's own UI.
  const bar = document.createElement('div');
  bar.className = 'ejs-example-bar';
  const checkButton = document.createElement('button');
  checkButton.type = 'button';
  checkButton.textContent = 'Check reply';
  bar.append(checkButton);

  const holder = document.createElement('div');
  holder.className = 'ejs-example';
  element.append(bar, holder);

  const editor = new EditorJS({
    holder,
    minHeight: 120,
    data: { blocks: htmlToBlocks(html) },
    tools: {
      list: { class: List, inlineToolbar: true },
      tone: { class: ToneInlineTool, config: tonable },
    },
    inlineToolbar: ['bold', 'italic', 'link', 'tone'],
  });
  await editor.isReady;

  checkButton.addEventListener('click', () => checkReply({ editor, ...tonable }));

  return {
    getHtml: async () => blocksToHtml(await editor.save()),
    setStream: (value) => {
      streaming = value;
    },
    destroy: () => {
      editor.destroy();
      element.replaceChildren();
    },
  };
}
