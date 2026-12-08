// Sends a test alert to Telegram so you can check TELEGRAM_BOT_TOKEN / TELEGRAM_CHAT_ID.
// Usage: npm run alert:test   (reads .env.local; on the server it reads .env.local / .env there)
const token = process.env.TELEGRAM_BOT_TOKEN;
const chatId = process.env.TELEGRAM_CHAT_ID;
if (!token || !chatId) {
  console.error('Set TELEGRAM_BOT_TOKEN and TELEGRAM_CHAT_ID first.');
  if (token) {
    const me = await fetch(`https://api.telegram.org/bot${token}/getMe`).then((x) => x.json());
    if (!me.ok) {
      console.error('Telegram rejected the token:', me.description, '— copy it again from @BotFather (no spaces/quotes).');
      process.exit(1);
    }
    console.log(`Token OK, bot is @${me.result.username}.`);
    const r = await fetch(`https://api.telegram.org/bot${token}/getUpdates`).then((x) => x.json());
    if (!r.ok) {
      console.error('getUpdates failed:', r.description);
      process.exit(1);
    }
    if (!r.result.length) console.log(`No messages yet: open t.me/${me.result.username}, press Start / send "hi", then run this again.`);
    const chats = (r.result || []).map((u) => (u.message || u.my_chat_member || u.channel_post)?.chat).filter(Boolean);
    console.log('Chats that wrote to the bot (use the id as TELEGRAM_CHAT_ID):', chats.map((c) => ({ id: c.id, name: c.title || c.first_name })));
  }
  process.exit(1);
}
const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
  method: 'POST',
  headers: { 'Content-Type': 'application/json' },
  body: JSON.stringify({
    chat_id: chatId,
    parse_mode: 'HTML',
    text: '✅ Daisy: тест сповіщень.\n\nВи отримуватимете:\n💳 / 🛍 — кожне нове замовлення\n🚨 — помилки (лист не надіслано, збій оплати тощо)'
  })
});
console.log(res.ok ? 'Sent. Check Telegram.' : `Failed: ${res.status} ${await res.text()}`);
process.exit(res.ok ? 0 : 1);
