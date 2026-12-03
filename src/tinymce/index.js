// Self-hosted TinyMCE (GPL, `license_key: 'gpl'`), bundled by Vite rather than
// loaded from Tiny Cloud. Importing it sets window.tinymce, which the Vue
// wrapper picks up instead of fetching a script.
import tinymce from 'tinymce';

import 'tinymce/models/dom';
import 'tinymce/themes/silver';
import 'tinymce/icons/default';

import 'tinymce/skins/ui/oxide/skin.js';
import 'tinymce/skins/ui/oxide/content.js';
import 'tinymce/skins/content/default/content.js';

import 'tinymce/plugins/lists';
import 'tinymce/plugins/link';

import registerTonablePlugin from './tonablePlugin.js';

registerTonablePlugin(tinymce);

export default tinymce;
