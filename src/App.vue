<script setup>
import { reactive, ref } from 'vue';

import ChatThread from '@/components/ChatThread.vue';
import ReplyBox from '@/components/ReplyBox.vue';
import {
  initialDraft, thread as exampleThread, toTonableContextMetadata, toTonableMessages,
} from '@/thread.js';

const thread = reactive(structuredClone(exampleThread));
const stream = ref(true);

const getMessages = () => toTonableMessages(thread.messages);
const getContextMetadata = () => toTonableContextMetadata(thread);

const send = (html) => {
  thread.messages.push({
    id: thread.messages.length + 1,
    author: 'agent',
    sentAt: new Date().toISOString(),
    html,
  });
};
</script>

<template>
  <div class="app">
    <header>
      <div>
        <h1>{{ thread.subject }}</h1>
        <p>{{ thread.customer.name }} · Booking {{ thread.bookingRef }}</p>
      </div>
      <label
        class="toggle"
        title="Show results as the model writes them, or wait for the complete result"
      >
        <input
          v-model="stream"
          type="checkbox"
        >
        <span class="switch" />
        Stream results
      </label>
    </header>

    <main>
      <ChatThread
        :messages="thread.messages"
        :customer="thread.customer"
        :agent="thread.agent"
      />
    </main>

    <ReplyBox
      :initial-draft="initialDraft"
      :get-messages="getMessages"
      :get-context-metadata="getContextMetadata"
      :stream="stream"
      @send="send"
    />
  </div>
</template>

<style>
* {
  box-sizing: border-box;
}

html, body, #app {
  height: 100%;
  margin: 0;
}

body {
  font-family: system-ui, sans-serif;
  font-size: 15px;
  color: #1d2329;
  background: #f4f6f8;
}
</style>

<style scoped>
.app {
  display: flex;
  flex-direction: column;
  height: 100%;
  max-width: 960px;
  margin: 0 auto;
  background: #f4f6f8;
  border-inline: 1px solid #e1e5e9;
}

header {
  display: flex;
  align-items: center;
  justify-content: space-between;
  padding: 16px 24px;
  background: #fff;
  border-bottom: 1px solid #e1e5e9;
}

h1 {
  font-size: 18px;
  margin: 0 0 2px;
}

header p {
  margin: 0;
  color: #5f6b77;
  font-size: 13px;
}

.toggle {
  display: flex;
  align-items: center;
  gap: 8px;
  font-size: 13px;
  color: #3b4651;
  cursor: pointer;
  user-select: none;
}

.toggle input {
  position: absolute;
  opacity: 0;
  pointer-events: none;
}

.switch {
  position: relative;
  width: 34px;
  height: 20px;
  border-radius: 999px;
  background: #c5ccd3;
  transition: background 0.15s;
}

.switch::after {
  content: '';
  position: absolute;
  top: 2px;
  left: 2px;
  width: 16px;
  height: 16px;
  border-radius: 50%;
  background: #fff;
  transition: transform 0.15s;
}

.toggle input:checked + .switch {
  background: #1f5fd6;
}

.toggle input:checked + .switch::after {
  transform: translateX(14px);
}

.toggle input:focus-visible + .switch {
  outline: 2px solid #1f5fd6;
  outline-offset: 2px;
}

main {
  flex: 1;
  overflow-y: auto;
}
</style>
