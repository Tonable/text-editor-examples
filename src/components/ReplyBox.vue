<script setup>
// The reply box: a tab per editor. Only the open tab's editor exists; each
// tab keeps its own draft when you switch away and back.
import {
  onBeforeUnmount, onMounted, ref, shallowRef, watch,
} from 'vue';

import { EDITORS } from '@/editors/index.js';

const props = defineProps({
  // The draft each editor starts with (HTML)
  initialDraft: { type: String, default: '' },
  // () => [{ from, content, sentAt }]: the thread, as context for the checks
  getMessages: { type: Function, required: true },
  // () => { key: value | { value, description, usage } }: facts about the
  // conversation for the model, e.g. names and the booking reference
  getContextMetadata: { type: Function, default: () => undefined },
  // Stream check results, or wait for the complete result
  stream: { type: Boolean, default: true },
});

const emit = defineEmits(['send']);

const activeId = ref(EDITORS[0].id);
const host = ref(null);
const editor = shallowRef(null);
const loading = ref(false);
const error = ref('');

// Each tab's draft, saved when you leave it.
const drafts = new Map();

let mountCount = 0;

const unmount = async () => {
  const current = editor.value;
  editor.value = null;
  if (!current) return;
  drafts.set(activeId.value, await current.getHtml());
  current.destroy();
};

const mount = async (id, html) => {
  mountCount += 1;
  const thisMount = mountCount;

  loading.value = true;
  error.value = '';
  host.value.replaceChildren();

  try {
    const { default: mountEditor } = await EDITORS.find((e) => e.id === id).load();
    if (thisMount !== mountCount) return;

    const element = document.createElement('div');
    host.value.append(element);
    const instance = await mountEditor(element, {
      html,
      getMessages: () => props.getMessages(),
      getContextMetadata: () => props.getContextMetadata(),
      stream: props.stream,
    });

    // The tab was switched while this editor was loading.
    if (thisMount !== mountCount) {
      instance.destroy();
      return;
    }
    editor.value = instance;
  } catch (e) {
    console.error(e);
    error.value = `Could not load the editor: ${e.message}`;
  } finally {
    if (thisMount === mountCount) loading.value = false;
  }
};

const selectTab = async (id) => {
  if (id === activeId.value) return;
  await unmount();
  activeId.value = id;
  await mount(id, drafts.get(id) ?? props.initialDraft);
};

const send = async () => {
  const html = await editor.value?.getHtml();
  if (!html?.replace(/<[^>]*>|&nbsp;/g, '').trim()) return;
  emit('send', html);

  // Start again with an empty editor.
  editor.value.destroy();
  editor.value = null;
  await mount(activeId.value, '');
};

watch(() => props.stream, (stream) => editor.value?.setStream(stream));

onMounted(() => mount(activeId.value, props.initialDraft));
onBeforeUnmount(() => editor.value?.destroy());
</script>

<template>
  <div class="reply-box">
    <div
      class="tabs"
      role="tablist"
      aria-label="Editor"
    >
      <button
        v-for="{ id, name } in EDITORS"
        :key="id"
        type="button"
        role="tab"
        :aria-selected="id === activeId"
        :class="{ active: id === activeId }"
        @click="selectTab(id)"
      >
        {{ name }}
      </button>
    </div>

    <div
      class="editor"
      role="tabpanel"
    >
      <p
        v-if="loading"
        class="status"
      >
        Loading editor…
      </p>
      <p
        v-if="error"
        class="status error"
      >
        {{ error }}
      </p>
      <div ref="host" />
    </div>

    <div class="actions">
      <span class="hint">Highlight text to tone part of the reply, or use <strong>Check reply</strong> for the whole thing.</span>
      <button
        type="button"
        class="send"
        :disabled="!editor"
        @click="send"
      >
        Send
      </button>
    </div>
  </div>
</template>

<style scoped>
.reply-box {
  padding: 12px 24px 24px;
  border-top: 1px solid #e1e5e9;
  background: #fff;
}

.tabs {
  display: flex;
  flex-wrap: wrap;
  gap: 4px;
  margin-bottom: 12px;
  border-bottom: 1px solid #e1e5e9;
}

.tabs button {
  padding: 8px 14px;
  border: 0;
  border-bottom: 2px solid transparent;
  margin-bottom: -1px;
  background: none;
  color: #5f6b77;
  font: inherit;
  font-size: 14px;
  cursor: pointer;
}

.tabs button:hover {
  color: #1d2329;
}

.tabs button.active {
  border-bottom-color: #1f5fd6;
  color: #1f5fd6;
  font-weight: 600;
}

.editor {
  min-height: 300px;
}

.status {
  margin: 0;
  padding: 12px 0;
  color: #5f6b77;
}

.status.error {
  color: #b52b27;
}

.actions {
  display: flex;
  align-items: center;
  justify-content: space-between;
  gap: 16px;
  margin-top: 12px;
}

.hint {
  font-size: 13px;
  color: #5f6b77;
}

.send {
  padding: 8px 22px;
  border: 0;
  border-radius: 6px;
  background: #1f5fd6;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

.send:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
