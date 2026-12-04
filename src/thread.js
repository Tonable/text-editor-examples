// A static example thread, in this app's own shape. toTonableMessages() and
// toTonableContextMetadata() map it to the API's neutral shapes, so neither
// side needs to know the other's data model.

export const thread = {
  subject: 'Missed connection in Singapore',
  bookingRef: 'TF-482193',
  customer: { name: 'Helen Carter' },
  agent: { name: 'Sam Patel' },
  messages: [
    {
      id: 1,
      author: 'customer',
      sentAt: '2026-11-28T07:42:00Z',
      html: `<p>Hello,</p>
<p>Our flight from Singapore to Sydney was delayed by five hours, so we missed our connection
to Cairns and the transfer you booked for us. We rang the emergency number three times and nobody answered.</p>
<p>We ended up paying £340 for a hotel at the airport. We booked with you precisely so this sort of thing wouldn't happen, and I'm really disappointed.</p>
<p>Helen Carter</p>`,
    },
    {
      id: 2,
      author: 'agent',
      sentAt: '2026-11-28T09:15:00Z',
      html: `<p>Dear Mrs Carter,</p>
<p>Thank you for getting in touch, and I'm so sorry for the stress this has caused at the start of your holiday.</p>
<p>I have rebooked you on QF 942, departing Sydney at 09:40 tomorrow, and moved your transfer
in Cairns to meet it. Please keep the hotel receipt, and I will look into the emergency line with the relevant department.</p>
<p>Kind regards,<br>Sam Patel</p>`,
    },
    {
      id: 3,
      author: 'customer',
      sentAt: '2026-11-30T18:03:00Z',
      html: `<p>Thanks Sam.</p>
<p>We made it to Cairns in the end, but we lost a day and missed the reef trip, which was non-refundable. I've attached the hotel receipt.</p>
<p>What happens now about the hotel and the reef trip? And can someone explain why nobody answered the emergency line?</p>
<p>Helen</p>`,
    },
  ],
};

// A deliberately flat first draft, so the checks have something to improve.
export const initialDraft = `<p>Hi Helen,</p>
<p>We got your receipt. The hotel is the airline's responsibility not ours, so you need to claim it from them. The reef trip was non-refundable as per the terms.</p>
<p>The emergency line was very busy that night. Feel free to reach out if you have any more questions.</p>
<p>Thanks</p>`;

const htmlToText = (html) => {
  const doc = new DOMParser().parseFromString(html, 'text/html');
  doc.querySelectorAll('br').forEach((br) => br.replaceWith('\n'));
  doc.querySelectorAll('p, li, div, h1, h2, h3, h4, h5, h6').forEach((block) => block.append('\n\n'));
  return doc.body.textContent.replace(/\n{3,}/g, '\n\n').trim();
};

/**
 * Facts about the thread for the model, as the API's `contextMetadata`: plain
 * values where the key says it all, and an object with notes where the model
 * needs to know what a value is or how to use it.
 */
export const toTonableContextMetadata = ({ bookingRef, customer, agent }) => ({
  bookingRef,
  customerName: customer.name,
  agentName: {
    value: agent.name,
    description: 'The agent writing this reply',
    usage: "Sign off with the agent's first name",
  },
});

export const toTonableMessages = (messages) => messages.map(({ author, html, sentAt }) => ({
  from: author === 'customer' ? 'customer' : 'agent',
  content: htmlToText(html),
  sentAt,
}));
