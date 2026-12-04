// Example app glue: creates a Quill editor with the Tonable module. The part
// to copy into your own app is the Quill config below; see TonableModule.js
// for the module itself.

import Quill from 'quill';
import 'quill/dist/quill.snow.css';

import TonableModule from './TonableModule.js';
import '../../tonable/tonable.css';
import './tonable-quill.css';

Quill.register('modules/tonable', TonableModule);

/** @type {import('../index.js').MountEditor} */
export default async function mount(element, {
  html, getMessages, getContextMetadata, stream,
}) {
  let streaming = stream;

  const container = document.createElement('div');
  container.style.height = '260px';
  container.style.fontSize = '15px';
  element.append(container);

  const quill = new Quill(container, {
    theme: 'snow',
    modules: {
      toolbar: {
        container: [['bold', 'italic'], [{ list: 'bullet' }, { list: 'ordered' }], ['link'], ['tonable-check']],
        handlers: { 'tonable-check': TonableModule.toolbarHandler },
      },

      // Tonable module options
      tonable: {
        apiUrl: '/api/tonable',
        getMessages,
        getContextMetadata,
        // A function, so the switch in the header applies to the next check.
        stream: () => streaming,
      },
    },
  });

  // Load the draft, then clear history so it isn't an undo step. (Not
  // SILENT: that would skip the text-change event the module listens for.)
  quill.setContents(quill.clipboard.convert({ html }), Quill.sources.API);
  quill.history.clear();

  return {
    getHtml: async () => quill.getSemanticHTML(),
    setStream: (value) => {
      streaming = value;
    },
    destroy: () => {
      quill.getModule('tonable').check?.cancel();
      element.replaceChildren();
    },
  };
}
