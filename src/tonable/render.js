/**
 * Showing and inserting check results (editor-agnostic)
 * =====================================================
 *
 * HTML for the result panels every editor shows (scores, the suggestion), and
 * helpers to turn a suggestion into safe HTML for insertion. The panels are
 * styled by tonable.css.
 *
 * Security
 * --------
 * Suggestions are model output and may echo text from the customer's
 * messages, so they're untrusted. Every function here escapes plain text or
 * sanitises HTML (to a few formatting tags, no attributes) before returning
 * it. Insert suggestions into an editor only through sanitise(),
 * textToParagraphs() or textToInline(), or as a text node.
 */

import DOMPurify from 'dompurify';

/** Escapes text for safe use inside HTML. */
export const escapeHtml = (text) => text.replace(/[&<>"']/g, (char) => ({
  '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;',
}[char]));

/** Reduces untrusted HTML from the model to simple formatting, with no attributes. */
export const sanitise = (html) => DOMPurify.sanitize(html, {
  ALLOWED_TAGS: ['p', 'br', 'strong', 'b', 'em', 'i', 'u', 'ul', 'ol', 'li'],
  ALLOWED_ATTR: [],
});

/** Plain text to paragraphs: blank lines separate paragraphs, single newlines become <br>. */
export const textToParagraphs = (text) => text.trim().split(/\n{2,}/)
  .map((paragraph) => `<p>${escapeHtml(paragraph).replace(/\n/g, '<br>')}</p>`)
  .join('');

/** Plain text for insertion inside an existing paragraph. */
export const textToInline = (text) => escapeHtml(text.trim()).replace(/\n+/g, '<br>');

// ---------------------------------------------------------------------------
// Result panels
// ---------------------------------------------------------------------------

const scoreClass = (score) => {
  if (score <= 2) return 'tonable-low';
  if (score <= 3) return 'tonable-mid';
  return 'tonable-high';
};

/**
 * A bar per principle. While streaming, a principle can arrive before its
 * score: it's shown with an empty bar and a dash.
 * @param {import('./client.js').CheckResult['principles']} [principles]
 */
const scoresHtml = (principles = []) => `<div class="tonable-scores">${principles
  .filter((principle) => typeof principle?.name === 'string')
  .map(({ name, score }) => {
    const scored = typeof score === 'number';
    const clamped = scored ? Math.max(0, Math.min(5, score)) : 0;
    return `<span>${escapeHtml(name)}</span>`
      + `<span class="tonable-bar"><span class="${scoreClass(clamped)}" style="width:${clamped * 20}%"></span></span>`
      + `<strong>${scored ? `${clamped}/5` : '–'}</strong>`;
  }).join('')}</div>`;

/** A labelled box. `html` must already be safe. */
const section = (label, html, className = '') => `<div class="tonable-label">${label}</div><div class="tonable-text ${className}">${html}</div>`;

/**
 * A labelled box for a text field that may still be arriving: a placeholder
 * until it starts, then the text with a blinking cursor until it's complete.
 */
const textSection = (label, value, toSafeHtml, done, className = '') => {
  if (!value) return section(label, `<span class="tonable-pending">${done ? '(none)' : 'Writing…'}</span>`, className);
  return section(label, toSafeHtml(value), `${className}${done ? '' : ' tonable-streaming'}`);
};

const panel = (html) => `<div class="tonable-result" aria-live="polite">${html}</div>`;

/** "Checking…" placeholder. */
export const loadingHtml = (message) => panel(`<p class="tonable-pending">${escapeHtml(message)}</p>`);

/** An error message. */
export const errorHtml = (error) => panel(`<p class="tonable-error">${escapeHtml(error.message || 'Something went wrong')}</p>`);

/**
 * The whole-reply result: scores, then the suggested version (HTML).
 * @param {import('./client.js').CheckResult} result  Possibly partial.
 * @param {boolean} done  Whether the result is complete.
 */
export const replyResultHtml = (result, done) => panel(scoresHtml(result.principles)
  + textSection('Suggested version', result.revised_version, sanitise, done));

/**
 * The selection result: the selected text, the suggestion (plain text), then
 * the scores for the selection.
 * @param {string} selection
 * @param {import('./client.js').CheckResult} result  Possibly partial.
 * @param {boolean} done
 */
export const selectionResultHtml = (selection, result, done) => panel([
  section('Selected', escapeHtml(selection), 'tonable-plain tonable-original'),
  textSection('Suggestion', result.revised_version, escapeHtml, done, 'tonable-plain'),
  '<div class="tonable-label">Scores for the selection</div>',
  scoresHtml(result.principles),
].join(''));
