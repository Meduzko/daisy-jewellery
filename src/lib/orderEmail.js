import nodemailer from 'nodemailer';
import { applyProductDiscount } from '../helpers/productPricing';

const SHOP_INBOX = 'daisyjewellery.info@gmail.com';

let transporter;
function getTransporter() {
  if (!transporter) {
    transporter = nodemailer.createTransport({
      host: 'smtp.gmail.com',
      secure: true,
      port: 465,
      auth: {
        user: process.env.GMAIL_USER,
        pass: process.env.GMAIL_PASSWORD
      }
    });
  }
  return transporter;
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
 * Throws on invalid input or SMTP failure so callers can log the real reason.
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
  if (!process.env.GMAIL_USER || !process.env.GMAIL_PASSWORD) {
    throw new Error('GMAIL_USER / GMAIL_PASSWORD are not set');
  }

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

  const th = 'border-bottom: 1px solid #ddd; padding: 8px; text-align: left; background-color: #0000001a;';
  const mailOptions = {
    from: process.env.GMAIL_USER,
    to: String(email).trim(),
    cc: SHOP_INBOX,
    subject: mailTitle,
    html: `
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
    `
  };

  const result = await getTransporter().sendMail(mailOptions);
  if (!result?.accepted?.length) {
    throw new Error(`SMTP did not accept the message: ${result?.response || 'no response'}`);
  }
  return result;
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
  return getTransporter().sendMail({
    from: process.env.GMAIL_USER,
    to: SHOP_INBOX,
    subject: `⚠️ Оплата #${liqpay?.order_id} отримана, але дані замовлення не знайдено — лист клієнту НЕ надіслано`,
    html: `<p>LiqPay підтвердив оплату, але кошик і контакти клієнта не знайдено (Redis / pending order). Зв'яжіться з клієнтом вручну.</p><ul>${rows}</ul>`
  });
}
