// Sends one test email through Resend with the same env vars as src/lib/orderEmail.js.
// Usage: npm run email:test -- you@example.com   (defaults to the shop inbox)
const to = process.argv[2] || 'daisyjewellery.info@gmail.com';
const { RESEND_API_KEY, MAIL_FROM } = process.env;
if (!RESEND_API_KEY || !MAIL_FROM) {
  console.error('RESEND_API_KEY / MAIL_FROM are not set (.env.local)');
  process.exit(1);
}
const from = MAIL_FROM.includes('<') ? MAIL_FROM : `Daisy Jewellery <${MAIL_FROM}>`;
const res = await fetch('https://api.resend.com/emails', {
  method: 'POST',
  headers: { Authorization: `Bearer ${RESEND_API_KEY}`, 'Content-Type': 'application/json' },
  body: JSON.stringify({
    from,
    to: [to],
    subject: 'Daisy Jewellery — тестовий лист (Resend)',
    text: 'Якщо ви бачите цей лист, надсилання через Resend працює.',
    html: '<p>Якщо ви бачите цей лист, надсилання через <b>Resend</b> працює.</p>'
  })
});
const data = await res.json().catch(() => ({}));
if (!res.ok) {
  console.error(`Failed (${res.status}):`, data);
  process.exit(1);
}
console.log(`Sent to ${to} from ${from}, Resend id: ${data.id}`);
