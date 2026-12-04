// Example app glue: creates a Jodit editor with the Tonable plugin. The part
// to copy into your own app is the Jodit.make() config below; see
// tonablePlugin.js for the plugin itself.

import { Jodit } from 'jodit';
// The ESM build leaves out the `select` plugin, which the selection popup
// (inline-popup) needs to work.
import 'jodit/esm/plugins/select/select.js';
import 'jodit/es2021/jodit.min.css';

import registerTonablePlugin from './tonablePlugin.js';
import '../../tonable/tonable.css';
import './tonable-jodit.css';

registerTonablePlugin(Jodit);

/** @type {import('../index.js').MountEditor} */
export default async function mount(element, {
  html, getMessages, getContextMetadata, stream,
}) {
  let streaming = stream;

  const textarea = document.createElement('textarea');
  element.append(textarea);

  const editor = Jodit.make(textarea, {
    height: 300,
    toolbarAdaptive: false,
    showCharsCounter: false,
    showWordsCounter: false,
    showXPathInStatusbar: false,
    buttons: ['undo', 'redo', '|', 'bold', 'italic', '|', 'ul', 'ol', '|', 'link', '|', 'tonableCheck'],
    // The "Tone" button that appears next to selected text.
    toolbarInlineForSelection: true,
    // Jodit.atom replaces Jodit's default list rather than merging into it.
    popup: { selection: Jodit.atom(['bold', 'italic', '|', 'tonableSelection']) },

    // Tonable plugin options
    tonable: {
      apiUrl: '/api/tonable',
      getMessages,
      getContextMetadata,
      // A function, so the switch in the header applies to the next check.
      stream: () => streaming,
    },
  });

  editor.value = html;
  editor.history.clear();

  return {
    getHtml: async () => editor.value,
    setStream: (value) => {
      streaming = value;
    },
    destroy: () => {
      editor.destruct();
      element.replaceChildren();
    },
  };
}
