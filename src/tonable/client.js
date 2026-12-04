/**
 * Tonable API client (editor-agnostic)
 * ====================================
 *
 * Sends tone checks to your server-side proxy (server/tonableProxy.js), which
 * adds the brand and an access token and forwards them to the Tonable API's
 * POST /v1/check/reply. Used by every editor plugin in src/editors/.
 *
 * Usage
 * -----
 *   const client = createTonableClient({
 *     apiUrl: '/api/tonable',
 *     getMessages: () => thread.map(toTonableMessage),
 *     getContextMetadata: () => ({ customerName: thread.customer.name }),
 *     stream: true,
 *   });
 *
 *   const result = await client.checkReply({ draft, signal, onPartial });
 *   const result = await client.checkSelection({ draft, selection, previousSuggestions, signal, onPartial });
 *
 * What it sends
 * -------------
 *   draft                 the whole reply as plain text
 *   messages              getMessages(): the conversation, as context
 *   contextMetadata       getContextMetadata(): facts about the conversation
 *                         (names, references…), if any
 *   selection             (checkSelection) the highlighted passage, plain text
 *   previousSuggestions   (checkSelection) suggestions already rejected, so
 *                         the next one differs
 *   include               ['revised_version']: the scores plus a suggestion
 *   textFormat            'html' for the whole reply (so formatting survives),
 *                         'text' for a selection (inserted inline)
 *   stream                the `stream` option
 *
 * The brand and credentials are deliberately absent: the proxy adds them.
 *
 * Streaming
 * ---------
 * With stream: true, the API sends server-sent events whose `delta` events
 * carry the JSON result in pieces. onPartial is called after each piece with
 * everything parsed so far, so the UI can show scores and text as they
 * arrive. The returned promise resolves with the complete result either way.
 *
 * Aborting `signal` cancels the request through the proxy to the API, which
 * stops the model run.
 */

import { EventSourceParserStream } from 'eventsource-parser/stream';
import { Allow, parse as parsePartialJson } from 'partial-json';

/**
 * A message in the conversation, in the Tonable API's neutral shape.
 * @typedef {object} ThreadMessage
 * @property {'customer' | 'agent'} from
 * @property {string} content   Plain text.
 * @property {string} [sentAt]  ISO 8601 date-time.
 */

/**
 * Facts about the conversation for the model to use, keyed by names you
 * choose: a plain value, or an object with notes on what it is and how to
 * use it. See "Context metadata" in the Tonable API docs.
 * @typedef {Record<string, string | number | boolean | {
 *   value: string | number | boolean, description?: string, usage?: string,
 * }>} ContextMetadata
 */

/**
 * The check result, for the fields these plugins request. While streaming,
 * any part may be missing or incomplete.
 * @typedef {object} CheckResult
 * @property {{ name: string, score: number }[]} principles  Score out of 5 per principle.
 * @property {string} [revised_version]  The suggestion: the whole reply
 *   (HTML) or the selected passage (plain text).
 */

/**
 * Client options. Every editor plugin takes these, in its editor's own
 * config style.
 * @typedef {object} TonableOptions
 * @property {string} [apiUrl='/api/tonable']  Base URL of your proxy.
 * @property {() => ThreadMessage[]} [getMessages]  The conversation so far,
 *   oldest first. Called on every check, so it can return live data.
 * @property {() => ContextMetadata | undefined} [getContextMetadata]  Facts
 *   about the conversation, such as the booking reference and the customer's
 *   and agent's names. Called on every check.
 * @property {boolean | (() => boolean)} [stream=true]  Stream results as
 *   they're written, or wait for the complete result. Pass a function to
 *   change it at runtime.
 */

/** The API accepts at most this many previousSuggestions. */
export const MAX_PREVIOUS_SUGGESTIONS = 10;

/** Parses incomplete JSON, e.g. '{"principles":[{"name":"Emp' → { principles: [{ name: 'Emp' }] }. */
const parsePartial = (text) => {
  try {
    return parsePartialJson(text, Allow.ALL) ?? {};
  } catch {
    return {};
  }
};

/**
 * Reads a streamed check result.
 *
 * The API sends server-sent events:
 *   created, in_progress   the model has started (ignored here)
 *   delta                  { sequence, delta }: the next piece of the JSON result
 *   completed              the result is complete
 *   error                  the model failed
 *
 * @param {Response} response
 * @param {(partial: CheckResult) => void} onPartial
 * @returns {Promise<CheckResult>}
 */
const readEventStream = async (response, onPartial) => {
  const reader = response.body
    .pipeThrough(new TextDecoderStream())
    .pipeThrough(new EventSourceParserStream())
    .getReader();

  let json = '';

  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;

    const payload = value.data ? JSON.parse(value.data) : {};

    // `error` events, or a bare `{ error }` if the API fails mid-stream.
    if (value.event === 'error' || payload.error) {
      throw new Error('The tone check failed. Please try again.');
    }
    if (value.event === 'delta') {
      json += payload.delta;
      onPartial(parsePartial(json));
    }
    if (value.event === 'completed') {
      reader.cancel();
      break;
    }
  }

  // A stream that ends without `completed` (e.g. the connection dropped) is
  // a failure, even if some of the result arrived.
  if (!json) throw new Error('The tone check returned no result. Please try again.');
  return JSON.parse(json);
};

/**
 * @param {TonableOptions} [options]
 */
export const createTonableClient = ({
  apiUrl = '/api/tonable',
  getMessages = () => [],
  getContextMetadata = () => undefined,
  stream = true,
} = {}) => {
  /**
   * POSTs a check to the proxy.
   * @param {object} body  The check-specific fields.
   * @param {AbortSignal} [signal]
   * @param {(partial: CheckResult) => void} [onPartial]  Not called when
   *   streaming is off.
   * @returns {Promise<CheckResult>}
   */
  const request = async (body, signal, onPartial = () => {}) => {
    const response = await fetch(`${apiUrl}/check/reply`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        ...body,
        messages: getMessages(),
        contextMetadata: getContextMetadata() || undefined,
        stream: typeof stream === 'function' ? stream() : stream,
      }),
      signal,
    });

    // Errors come back as JSON ({ errors: [{ code, message }] }), even when
    // streaming was requested, because they happen before the stream starts.
    if (!response.ok) {
      const error = await response.json().catch(() => null);
      throw new Error(error?.errors?.[0]?.message ?? `Tone check failed (${response.status})`);
    }

    if (response.headers.get('content-type')?.includes('text/event-stream')) {
      return readEventStream(response, onPartial);
    }
    return response.json();
  };

  return {
    /**
     * Scores the whole reply and suggests a revised version, as HTML.
     * @param {{ draft: string, signal?: AbortSignal, onPartial?: Function }} args
     */
    checkReply: ({ draft, signal, onPartial }) => request({
      draft,
      include: ['revised_version'],
      textFormat: 'html',
    }, signal, onPartial),

    /**
     * Scores a passage of the reply and suggests a replacement, as plain text.
     * @param {{ draft: string, selection: string, previousSuggestions?: string[],
     *   signal?: AbortSignal, onPartial?: Function }} args
     */
    checkSelection: ({
      draft, selection, previousSuggestions = [], signal, onPartial,
    }) => request({
      draft,
      selection,
      previousSuggestions: previousSuggestions.slice(-MAX_PREVIOUS_SUGGESTIONS),
      include: ['revised_version'],
      textFormat: 'text',
    }, signal, onPartial),
  };
};
