// Example app glue: creates a TinyMCE editor with the Tonable plugin. The
// part to copy into your own app is the tinymce.init() config below; see
// tonablePlugin.js for the plugin itself.

import tinymce from './setup.js';
import '../../tonable/tonable.css';

/** @type {import('../index.js').MountEditor} */
export default async function mount(element, {
  html, getMessages, getContextMetadata, stream,
}) {
  const textarea = document.createElement('textarea');
  textarea.value = html;
  element.append(textarea);

  const [editor] = await tinymce.init({
    target: textarea,
    license_key: 'gpl',
    height: 300,
    menubar: false,
    statusbar: false,
    promotion: false,
    plugins: 'lists link tonable',
    toolbar: 'undo redo | bold italic | bullist numlist | link | tonablecheck',
    contextmenu: 'tonable',
    content_style: 'body { font-family: system-ui, sans-serif; font-size: 15px; line-height: 1.45; }',

    // Tonable plugin options
    tonable_api_url: '/api/tonable',
    tonable_get_messages: getMessages,
    tonable_get_context_metadata: getContextMetadata,
    tonable_stream: stream,
  });

  return {
    getHtml: async () => editor.getContent(),
    // The plugin reads tonable_stream on every check.
    setStream: (value) => editor.options.set('tonable_stream', value),
    destroy: () => editor.remove(),
  };
}
