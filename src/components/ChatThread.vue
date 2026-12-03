<script setup>
import { nextTick, ref, watch } from 'vue';

const props = defineProps({
  messages: { type: Array, required: true },
  customer: { type: Object, required: true },
  agent: { type: Object, required: true },
});

const list = ref(null);

const formatTime = (iso) => new Intl.DateTimeFormat('en-GB', {
  weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit',
}).format(new Date(iso));

// Keep the newest message in view.
watch(() => props.messages.length, async () => {
  await nextTick();
  list.value?.lastElementChild?.scrollIntoView({ behavior: 'smooth', block: 'end' });
});
</script>

<template>
  <ol
    ref="list"
    class="thread"
  >
    <li
      v-for="message in messages"
      :key="message.id"
      class="message"
      :class="message.author"
    >
      <div class="meta">
        <strong>{{ message.author === 'customer' ? customer.name : agent.name }}</strong>
        <span>{{ formatTime(message.sentAt) }}</span>
      </div>
      <!-- Static example content and the agent's own TinyMCE output -->
      <div
        class="bubble"
        v-html="message.html"
      />
    </li>
  </ol>
</template>

<style scoped>
.thread {
  list-style: none;
  margin: 0;
  padding: 24px;
  display: flex;
  flex-direction: column;
  gap: 18px;
}

.message {
  max-width: 70%;
}

.message.agent {
  align-self: flex-end;
}

.meta {
  display: flex;
  gap: 10px;
  font-size: 13px;
  color: #5f6b77;
  margin-bottom: 4px;
}

.message.agent .meta {
  justify-content: flex-end;
}

.bubble {
  padding: 12px 16px;
  border-radius: 14px;
  background: #fff;
  border: 1px solid #e1e5e9;
  line-height: 1.45;
}

.message.customer .bubble {
  border-bottom-left-radius: 4px;
}

.message.agent .bubble {
  background: #e8f0fe;
  border-color: #cddcfb;
  border-bottom-right-radius: 4px;
}

.bubble :deep(p) {
  margin: 0 0 8px;
}

.bubble :deep(p:last-child) {
  margin-bottom: 0;
}
</style>
