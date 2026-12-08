import * as Sentry from '@sentry/nextjs';

/**
 * Alerts for the order/payment flow — things the owner must know about right away.
 * Goes to Sentry (if SENTRY_DSN is set) and to Telegram (if TELEGRAM_BOT_TOKEN + TELEGRAM_CHAT_ID are set).
 * Telegram is independent of Gmail, so it still works when email sending is what broke.
 * Never throws: an alert must not break checkout.
 */

function escapeTg(value) {
  return String(value ?? '').replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
}

function parseIds(value) {
  return String(value || '')
    .split(/[\s,;]+/)
    .map((v) => v.trim())
    .filter(Boolean);
}

/**
 * Recipients:
 *  - TELEGRAM_CHAT_ID         — comma-separated; get EVERYTHING (orders + error alerts)
 *  - TELEGRAM_ORDERS_CHAT_ID  — comma-separated; get only new-order messages
 * @param {'all'|'orders'} kind
 */
function recipients(kind) {
  const ids = parseIds(process.env.TELEGRAM_CHAT_ID);
  if (kind === 'orders') ids.push(...parseIds(process.env.TELEGRAM_ORDERS_CHAT_ID));
  return [...new Set(ids)];
}

async function sendToChat(token, chatId, text) {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 5000);
  try {
    const res = await fetch(`https://api.telegram.org/bot${token}/sendMessage`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ chat_id: chatId, text, parse_mode: 'HTML', disable_web_page_preview: true }),
      signal: controller.signal
    });
    if (!res.ok) {
      console.error('orderAlerts: Telegram responded', chatId, res.status, await res.text().catch(() => ''));
      return false;
    }
    return true;
  } catch (err) {
    console.error('orderAlerts: Telegram send failed', chatId, err?.message);
    return false;
  } finally {
    clearTimeout(timer);
  }
}

export async function sendTelegram(text, kind = 'all') {
  const token = process.env.TELEGRAM_BOT_TOKEN;
  const ids = recipients(kind);
  if (!token || ids.length === 0) return false;
  const results = await Promise.all(ids.map((id) => sendToChat(token, id, text)));
  return results.some(Boolean);
}

/**
 * @param {string} title   short human text, e.g. "Order email failed"
 * @param {object} details small flat object (order_id, reason, …) — no card data
 * @param {Error}  [error]
 */
export async function alertOrderProblem(title, details = {}, error) {
  const safeDetails = { ...details };
  if (error) safeDetails.error = error?.message || String(error);

  console.error(`[ORDER ALERT] ${title}`, safeDetails);

  try {
    Sentry.withScope((scope) => {
      scope.setLevel('error');
      scope.setTag('area', 'checkout');
      if (details.order_id) scope.setTag('order_id', String(details.order_id));
      scope.setContext('order', safeDetails);
      if (error instanceof Error) {
        scope.setExtra('alert_title', title);
        Sentry.captureException(error);
      } else {
        Sentry.captureMessage(`[checkout] ${title}`);
      }
    });
    await Sentry.flush(2000);
  } catch (sentryErr) {
    console.error('orderAlerts: Sentry failed', sentryErr?.message);
  }

  const site = process.env.SITE_DOMAIN || '';
  const lines = Object.entries(safeDetails)
    .filter(([, v]) => v !== undefined && v !== null && v !== '')
    .map(([k, v]) => `<b>${escapeTg(k)}</b>: ${escapeTg(typeof v === 'object' ? JSON.stringify(v) : v).slice(0, 600)}`);
  await sendTelegram(`🚨 <b>Daisy: ${escapeTg(title)}</b>\n${lines.join('\n')}\n${escapeTg(site)}`);
}

/**
 * "New order" message to Telegram (no Sentry). Never throws.
 * @param {object} order   { formData, cartItems, totalPrice } — same shape as checkout orderData
 * @param {object} meta    { paid: boolean, order_id?, amount?, emailSent?: boolean }
 */
export async function notifyNewOrder(order = {}, meta = {}) {
  try {
    const { formData = {}, cartItems = [], totalPrice } = order || {};
    const f = formData || {};
    const items = (Array.isArray(cartItems) ? cartItems : []).map((it, i) => {
      const qty = Number(it.quantity) > 1 ? ` × ${it.quantity}` : '';
      const size = it.size ? `, розмір ${escapeTg(it.size)}` : '';
      const price = it.price != null ? ` — ${escapeTg(it.price)} грн` : '';
      return `${i + 1}. ${escapeTg(it.title || '')} (код ${escapeTg(it.code || it.sku || '')}${size})${qty}${price}`;
    });

    const head = meta.paid
      ? `💳 <b>Нове замовлення — ОПЛАЧЕНО</b>${meta.order_id ? ` #${escapeTg(meta.order_id)}` : ''}`
      : '🛍 <b>Нове замовлення — оплата при отриманні</b>';
    const total = meta.paid && meta.amount ? meta.amount : totalPrice;

    const lines = [
      head,
      '',
      `👤 ${escapeTg([f.firstName, f.lastName].filter(Boolean).join(' '))}`,
      f.phone ? `📞 ${escapeTg(f.phone)}` : null,
      f.email ? `✉️ ${escapeTg(f.email)}` : null,
      f.contact ? `💬 Зв'язок: ${escapeTg(f.contact)}` : null,
      `🚚 ${escapeTg(f.cityName || '—')}, ${escapeTg(f.department || '—')}`,
      f.comments ? `📝 ${escapeTg(f.comments)}` : null,
      f.isGift
        ? `🎁 Подарунок для: ${escapeTg([f.giftFirstName, f.giftLastName].filter(Boolean).join(' '))}${f.giftPhone ? `, ${escapeTg(f.giftPhone)}` : ''}`
        : null,
      '',
      ...items,
      '',
      `💰 <b>Сума: ${escapeTg(total ?? '—')} грн</b>`,
      meta.emailSent === false ? '⚠️ Лист клієнту НЕ надіслано (див. окреме повідомлення про помилку)' : null
    ].filter((l) => l !== null);

    // Telegram limit is 4096 chars
    let text = lines.join('\n');
    if (text.length > 4000) text = `${text.slice(0, 3990)}…`;
    await sendTelegram(text, 'orders');
  } catch (err) {
    console.error('orderAlerts: notifyNewOrder failed', err?.message);
  }
}
