// Example app glue: creates a CKEditor 5 classic editor with the Tonable
// plugin. The part to copy into your own app is the ClassicEditor.create()
// config below; see TonablePlugin.js for the plugin itself.

import {
  BalloonToolbar, Bold, ClassicEditor, Essentials, Italic, Link, List, Paragraph,
} from 'ckeditor5';
import 'ckeditor5/ckeditor5.css';

import TonablePlugin from './TonablePlugin.js';
import '../../tonable/tonable.css';

/** @type {import('../index.js').MountEditor} */
export default async function mount(element, {
  html, getMessages, getContextMetadata, stream,
}) {
  let streaming = stream;

  const editor = await ClassicEditor.create(element, {
    // CKEditor 5 is GPL or commercially licensed: use your own key if you
    // have a commercial licence.
    licenseKey: 'GPL',
    plugins: [Essentials, Paragraph, Bold, Italic, List, Link, BalloonToolbar, TonablePlugin],
    toolbar: ['undo', 'redo', '|', 'bold', 'italic', '|', 'bulletedList', 'numberedList', '|', 'link', '|', 'tonableCheck'],
    // The "Tone" button that appears next to selected text.
    balloonToolbar: ['tonableSelection'],
    initialData: html,

    // Tonable plugin config
    tonable: {
      apiUrl: '/api/tonable',
      getMessages,
      getContextMetadata,
      // A function, so the switch in the header applies to the next check.
      stream: () => streaming,
    },
  });

  // The editor's height, to match the others.
  editor.editing.view.change((writer) => {
    writer.setStyle('min-height', '240px', editor.editing.view.document.getRoot());
  });

  return {
    getHtml: async () => editor.getData(),
    setStream: (value) => {
      streaming = value;
    },
    destroy: () => editor.destroy(),
  };
}
