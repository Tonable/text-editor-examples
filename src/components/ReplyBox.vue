<script setup>
import { watch } from 'vue';
import Editor from '@tinymce/tinymce-vue';
import '@/tinymce';

const props = defineProps({
  // () => [{ from, content, sentAt }]: the thread as context for the checks
  getMessages: { type: Function, required: true },
  // Stream check results into the dialogs, or wait for the complete result
  stream: { type: Boolean, default: true },
});

const emit = defineEmits(['send']);

const content = defineModel({ type: String, default: '' });

// The TinyMCE editor instance, captured in `setup` below.
let editor = null;

const init = {
  height: 300,
  menubar: false,
  statusbar: false,
  promotion: false,
  plugins: 'lists link tonable',
  toolbar: 'undo redo | bold italic | bullist numlist | link | tonablecheck',
  contextmenu: 'tonable',
  content_style: 'body { font-family: system-ui, sans-serif; font-size: 15px; line-height: 1.45; }',

  // Tonable plugin
  tonable_api_url: '/api/tonable',
  tonable_get_messages: () => props.getMessages(),
  tonable_stream: props.stream,

  setup: (instance) => {
    editor = instance;
  },
};

// The plugin reads tonable_stream on every check, so toggling applies to the
// next check without re-creating the editor.
watch(() => props.stream, (stream) => editor?.options.set('tonable_stream', stream));
</script>

<template>
  <div class="reply-box">
    <Editor
      v-model="content"
      license-key="gpl"
      :init="init"
    />
    <div class="actions">
      <span class="hint">Highlight text to tone part of the reply, or use <strong>Check reply</strong> for the whole thing.</span>
      <button
        type="button"
        :disabled="!content.trim()"
        @click="emit('send')"
      >
        Send
      </button>
    </div>
  </div>
</template>

<style scoped>
.reply-box {
  padding: 16px 24px 24px;
  border-top: 1px solid #e1e5e9;
  background: #fff;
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

button {
  padding: 8px 22px;
  border: 0;
  border-radius: 6px;
  background: #1f5fd6;
  color: #fff;
  font: inherit;
  font-weight: 600;
  cursor: pointer;
}

button:disabled {
  opacity: 0.5;
  cursor: default;
}
</style>
