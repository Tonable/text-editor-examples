// The editors in the example, each loaded only when its tab is opened.
//
// Each editor folder has:
//   - its Tonable plugin, written with that editor's own extension API: the
//     part to copy into your own app, and
//   - mount.js: example glue that creates the editor with the plugin, so the
//     app can treat every editor the same way.

/**
 * Creates an editor with the Tonable plugin inside `element`.
 * @callback MountEditor
 * @param {HTMLElement} element
 * @param {object} options
 * @param {string} options.html  Initial content.
 * @param {() => import('../tonable/client.js').ThreadMessage[]} options.getMessages
 * @param {() => import('../tonable/client.js').ContextMetadata} options.getContextMetadata
 * @param {boolean} options.stream  Initial "stream results" setting.
 * @returns {Promise<{
 *   getHtml: () => Promise<string>,
 *   setStream: (stream: boolean) => void,
 *   destroy: () => void,
 * }>}
 */

export const EDITORS = [
  { id: 'tinymce', name: 'TinyMCE', load: () => import('./tinymce/mount.js') },
  { id: 'ckeditor', name: 'CKEditor 5', load: () => import('./ckeditor/mount.js') },
  { id: 'quill', name: 'Quill', load: () => import('./quill/mount.js') },
  { id: 'prosemirror', name: 'ProseMirror', load: () => import('./prosemirror/mount.js') },
  { id: 'editorjs', name: 'Editor.js', load: () => import('./editorjs/mount.js') },
  { id: 'jodit', name: 'Jodit', load: () => import('./jodit/mount.js') },
];
