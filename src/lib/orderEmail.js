import { applyProductDiscount } from '../helpers/productPricing';

const SHOP_INBOX = 'daisyjewellery.info@gmail.com';
const FROM_NAME = 'Daisy Jewellery';

const RESEND_ENDPOINT = 'https://api.resend.com/emails';

/** "Daisy Jewellery <orders@your-domain>"; MAIL_FROM must be on a domain verified in Resend. */
function fromAddress() {
  const from = String(process.env.MAIL_FROM || '').trim();
  return from.includes('<') ? from : `${FROM_NAME} <${from}>`;
}

function assertMailConfig() {
  if (!process.env.RESEND_API_KEY || !process.env.MAIL_FROM) {
    throw new Error('RESEND_API_KEY / MAIL_FROM are not set');
  }
}

/**
 * Sends one email through the Resend API. Throws on failure with `code` (Resend error name)
 * and `response` (Resend message) set, so callers can log/alert the real reason.
 * `idempotencyKey` makes retries (e.g. repeated LiqPay callbacks) send at most once within 24h.
 */
async function sendMail({ to, cc, replyTo, subject, text, html, idempotencyKey }) {
  assertMailConfig();
  const toList = (v) => (v == null ? undefined : Array.isArray(v) ? v : [v]);
  const headers = {
    Authorization: `Bearer ${process.env.RESEND_API_KEY}`,
    'Content-Type': 'application/json'
  };
  if (idempotencyKey) headers['Idempotency-Key'] = idempotencyKey;

  let res;
  try {
    res = await fetch(RESEND_ENDPOINT, {
      method: 'POST',
      headers,
      body: JSON.stringify({
        from: fromAddress(),
        to: toList(to),
        cc: toList(cc),
        reply_to: toList(replyTo),
        subject,
        text,
        html
      }),
      signal: AbortSignal.timeout(15000)
    });
  } catch (networkErr) {
    const err = new Error(`Resend request failed: ${networkErr?.message || networkErr}`);
    err.code = networkErr?.name || 'network_error';
    throw err;
  }

  const data = await res.json().catch(() => ({}));
  if (!res.ok || !data?.id) {
    const err = new Error(`Resend rejected the message (${res.status}): ${data?.message || 'no id returned'}`);
    err.code = data?.name || `http_${res.status}`;
    err.response = data?.message;
    throw err;
  }
  return data; // { id }
}

/** Plain-text version: HTML-only mail scores worse in spam filters. */
function plainText({ firstName, lastName, items, totalPrice, paidLine, formData }) {
  const f = formData || {};
  return [
    `Шановний(-а) ${firstName || ''} ${lastName || ''}`.trim(),
    '',
    'Дякуємо за ваше замовлення в інтернет-магазині Daisy Jewellery!',
    '',
    'Деталі замовлення:',
    ...items,
    '',
    `Загальна сума: ${totalPrice} грн`,
    paidLine,
    '',
    `Населений пункт: ${f.cityName || ''}`,
    `Відділення Нової Пошти: ${f.department || ''}`,
    `Телефон: ${f.phone || ''}`,
    '',
    'З найкращими побажаннями,',
    'Команда Daisy Jewellery',
    process.env.SITE_DOMAIN || 'https://daisy-jewellery.com.ua'
  ].join('\n');
}

function escapeHtml(value) {
  return String(value ?? '')
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');
}

/** Absolute image URL for the email (images are linked, not attached: a broken image must never block the email). */
function imageUrl(path) {
  if (!path) return '';
  if (/^https?:\/\//i.test(path)) return path;
  const base = process.env.SITE_DOMAIN || process.env.NEXT_PUBLIC_BASE_URL || '';
  return `${base}${path.startsWith('/') ? '' : '/'}${path}`;
}

function generateOrderNumber() {
  return Math.floor(100000 + Math.random() * 900000);
}

/**
 * Sends the order confirmation to the customer (cc the shop).
 * Throws on invalid input or Resend failure so callers can log the real reason.
 */
export async function sendOrderEmail({ formData = {}, cartItems, totalPrice, paidInfo } = {}) {
  const {
    firstName, lastName, email, phone, contact, comments, cityName, department,
    isGift, giftFirstName, giftLastName, giftEmail, giftPhone
  } = formData || {};

  const safeCart = Array.isArray(cartItems) ? cartItems : [];
  if (!email || !String(email).trim()) {
    const err = new Error('Missing email');
    err.statusCode = 400;
    throw err;
  }
  if (safeCart.length === 0) {
    const err = new Error('Missing cart items');
    err.statusCode = 400;
    throw err;
  }
  assertMailConfig();

  const itemsDetails = safeCart
    .map((item) => {
      const pricedItem = applyProductDiscount(item);
      const src = imageUrl(item.image_path);
      return `
        <tr style="border-bottom: 1px solid #ddd;">
          <td style="padding: 8px;">${src ? `<img src="${escapeHtml(src)}" alt="${escapeHtml(item.title)}" style="width: 50px; height: auto;" />` : ''}</td>
          <td style="padding: 8px;">${escapeHtml(item.code)}</td>
          <td style="padding: 8px;">${escapeHtml(item.sku)}</td>
          <td style="padding: 8px;">${escapeHtml(item.title)}</td>
          <td style="padding: 8px;">${escapeHtml(item.short_description)}</td>
          <td style="padding: 8px;">${escapeHtml(item.size || '')}</td>
          <td style="padding: 8px;">${escapeHtml(pricedItem.price)} грн</td>
        </tr>
      `;
    })
    .join('');

  const giftBlock = isGift
    ? `
      <h3 style="margin-bottom: 4px;">🎁 Замовлення в подарунок — дані одержувача</h3>
      <ul>
        <li>Ім'я: ${escapeHtml(giftFirstName)}</li>
        <li>Прізвище: ${escapeHtml(giftLastName)}</li>
        ${giftEmail ? `<li>Email: ${escapeHtml(giftEmail)}</li>` : ''}
        <li>Телефон: ${escapeHtml(giftPhone)}</li>
      </ul>
    `
    : '';

  const orderNumber = generateOrderNumber();
  const paidText = paidInfo?.order_id
    ? `<strong>Ми отримали оплату, очікуйте доставку, номер замовлення - ${escapeHtml(paidInfo.order_id)} </strong>`
    : `Наш менеджер зв'яжеться з вами найближчим часом, щоб підтвердити деталі замовлення`;
  const mailTitle = paidInfo?.order_id
    ? `Замовлення #${paidInfo.order_id} успішно оплачено`
    : `Замовлення #${orderNumber} прийнято`;

  const textItems = safeCart.map((item, i) => {
    const pricedItem = applyProductDiscount(item);
    return `${i + 1}. ${item.title || ''} (код ${item.code || ''}${item.size ? `, розмір ${item.size}` : ''}) — ${pricedItem.price} грн`;
  });
  const paidLine = paidInfo?.order_id
    ? `Ми отримали оплату, очікуйте доставку. Номер замовлення: ${paidInfo.order_id}`
    : "Наш менеджер зв'яжеться з вами найближчим часом, щоб підтвердити деталі замовлення.";

  const th = 'border-bottom: 1px solid #ddd; padding: 8px; text-align: left; background-color: #0000001a;';
  const mailOptions = {
    // Paid orders: LiqPay may call back more than once; the key stops a duplicate email.
    idempotencyKey: paidInfo?.order_id ? `order-email/${paidInfo.order_id}` : undefined,
    replyTo: SHOP_INBOX,
    to: String(email).trim(),
    cc: SHOP_INBOX,
    subject: mailTitle,
    text: plainText({ firstName, lastName, items: textItems, totalPrice, paidLine, formData }),
    html: `<!DOCTYPE html>
<html lang="uk"><head><meta charset="utf-8"><title>${escapeHtml(mailTitle)}</title></head>
<body style="font-family: Arial, sans-serif; color: #222;">
      <h2>Шановний(-а) ${escapeHtml(firstName)} ${escapeHtml(lastName)}</h2>
      <p>Дякуємо за ваше замовлення в інтернет-магазині Daisy Jewellery!</p>
      <p>Деталі вашого замовлення:</p>
      <table style="border-collapse: collapse; width: 100%;">
        <thead>
          <tr>
            <th style="${th}"></th>
            <th style="${th}">Код</th>
            <th style="${th}">Артикул</th>
            <th style="${th}">Назва</th>
            <th style="${th}">Опис</th>
            <th style="${th}">Розмір</th>
            <th style="${th}">Ціна</th>
          </tr>
        </thead>
        <tbody>
          ${itemsDetails}
        </tbody>
      </table>
      <p>Загальна сума: <strong>${escapeHtml(totalPrice)}</strong> грн</p>
      <p>${paidText}</p>
      <ul>
        <li>Населений пункт: ${escapeHtml(cityName)}</li>
        <li>Відділення Нової Пошти: ${escapeHtml(department)}</li>
        <li>Спосіб зв'язку: ${escapeHtml(contact)}</li>
        <li>Email: ${escapeHtml(email)}</li>
        <li>Телефон: ${escapeHtml(phone)}</li>
        ${comments ? `<li>Коментар: ${escapeHtml(comments)}</li>` : ''}
      </ul>
      ${giftBlock}
      <p>З найкращими побажаннями,</p>
      <p>Команда Daisy Jewellery</p>
</body></html>`
  };

  return sendMail(mailOptions);
}

/**
 * Paid order whose cart/form could not be loaded (pending-order store miss):
 * tell the shop so the order is not lost. Uses what LiqPay sends back.
 */
export async function sendShopPaymentAlert(liqpay) {
  const rows = ['order_id', 'status', 'amount', 'currency', 'description', 'sender_phone', 'sender_first_name', 'sender_last_name', 'payment_id']
    .filter((k) => liqpay?.[k] != null && liqpay[k] !== '')
    .map((k) => `<li><b>${k}</b>: ${escapeHtml(liqpay[k])}</li>`)
    .join('');
  return sendMail({
    idempotencyKey: liqpay?.order_id ? `shop-payment-alert/${liqpay.order_id}` : undefined,
    to: SHOP_INBOX,
    subject: `⚠️ Оплата #${liqpay?.order_id} отримана, але дані замовлення не знайдено — лист клієнту НЕ надіслано`,
    html: `<p>LiqPay підтвердив оплату, але кошик і контакти клієнта не знайдено (Redis / pending order). Зв'яжіться з клієнтом вручну.</p><ul>${rows}</ul>`
  });
}
