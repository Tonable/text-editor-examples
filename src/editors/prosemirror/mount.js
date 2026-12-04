// Example app glue: creates a ProseMirror editor (basic schema with lists,
// and prosemirror-example-setup's menu bar, keymaps and history) with the
// Tonable plugin. The part to copy into your own app is the plugin and menu
// setup below; see tonablePlugin.js for the plugin itself.

import { DOMParser, DOMSerializer, Schema } from 'prosemirror-model';
import { schema as basicSchema } from 'prosemirror-schema-basic';
import { addListNodes } from 'prosemirror-schema-list';
import { EditorState } from 'prosemirror-state';
import { EditorView } from 'prosemirror-view';
import { buildMenuItems, exampleSetup } from 'prosemirror-example-setup';
import 'prosemirror-view/style/prosemirror.css';
import 'prosemirror-menu/style/menu.css';
import 'prosemirror-example-setup/style/style.css';

import { checkReplyMenuItem, tonablePlugin } from './tonablePlugin.js';
import '../../tonable/tonable.css';
import './tonable-prosemirror.css';

const schema = new Schema({
  nodes: addListNodes(basicSchema.spec.nodes, 'paragraph block*', 'block'),
  marks: basicSchema.spec.marks,
});

/** @type {import('../index.js').MountEditor} */
export default async function mount(element, {
  html, getMessages, getContextMetadata, stream,
}) {
  let streaming = stream;

  // The tooltip is positioned relative to this.
  const container = document.createElement('div');
  container.className = 'pm-example';
  container.style.position = 'relative';
  element.append(container);

  const source = document.createElement('div');
  source.innerHTML = html;

  // The example setup's menu, plus "Check reply" in its own group.
  const menu = buildMenuItems(schema).fullMenu;
  menu.push([checkReplyMenuItem()]);

  const view = new EditorView(container, {
    state: EditorState.create({
      doc: DOMParser.fromSchema(schema).parse(source),
      plugins: [
        ...exampleSetup({ schema, menuContent: menu }),
        tonablePlugin({
          apiUrl: '/api/tonable',
          getMessages,
          getContextMetadata,
          // A function, so the switch in the header applies to the next check.
          stream: () => streaming,
        }),
      ],
    }),
  });

  return {
    getHtml: async () => {
      const out = document.createElement('div');
      out.append(DOMSerializer.fromSchema(schema).serializeFragment(view.state.doc.content));
      return out.innerHTML;
    },
    setStream: (value) => {
      streaming = value;
    },
    destroy: () => {
      view.destroy();
      element.replaceChildren();
    },
  };
}
