import crypto from 'crypto';
import { sendFacebookEvent } from '../../lib/facebookCapi';
import { getPendingOrder, claimOnce } from '../../lib/pendingOrderStore';
import { applyProductDiscount } from '../../helpers/productPricing';
import { sendOrderEmail, sendShopPaymentAlert } from '../../lib/orderEmail';
import { alertOrderProblem, notifyNewOrder } from '../../lib/orderAlerts';

/** LiqPay statuses meaning the customer's money was taken. `wait_accept` = paid, shop account still under LiqPay review. */
const PAID_STATUSES = new Set(['success', 'wait_accept']);

/** LiqPay posts x-www-form-urlencoded. Using querystring/URLSearchParams turns '+' into spaces and breaks base64 in `data`. */
function parseFormUrlEncoded(raw) {
  const out = {};
  if (!raw) return out;
  for (const part of raw.split('&')) {
    const i = part.indexOf('=');
    if (i === -1) continue;
    const key = decodeURIComponent(part.slice(0, i));
    const value = decodeURIComponent(part.slice(i + 1));
    out[key] = value;
  }
  return out;
}

function readRequestBody(req) {
  return new Promise((resolve, reject) => {
    const chunks = [];
    req.on('data', (c) => chunks.push(c));
    req.on('end', () => resolve(Buffer.concat(chunks).toString('utf8')));
    req.on('error', reject);
  });
}

function parseLiqPayInfo(info) {
  if (info == null || info === '') return null;
  if (typeof info === 'object') return info;
  try {
    return JSON.parse(info);
  } catch (e) {
    console.error('payment-callback: invalid LiqPay info JSON', {
      message: e.message,
      length: typeof info === 'string' ? info.length : 0,
      sampleEnd: typeof info === 'string' ? info.slice(-120) : ''
    });
    return null;
  }
}

/** True if LiqPay `info` still carries cart/form (legacy); correlator-only `{ o }` is not enough for email. */
function canFulfillFromLiqPayInfo(info) {
  if (!info || typeof info !== 'object') return false;
  if (Array.isArray(info.cartItems) && info.cartItems.length > 0) return true;
  const fd = info.formData;
  if (fd && typeof fd === 'object' && (fd.email || fd.phone)) return true;
  return false;
}

export const config = {
  api: {
    bodyParser: false
  }
};

export default async function handler(req, res) {
  try {
    const raw = await readRequestBody(req);
    const form = parseFormUrlEncoded(raw);
    let data = form.data;
    let signature = form.signature;
    if (data == null && raw.trim().startsWith('{')) {
      try {
        const j = JSON.parse(raw);
        data = j.data;
        signature = j.signature;
      } catch (_) {
        /* not JSON */
      }
    }

    if (!data || !signature) {
      console.error('payment-callback: missing data or signature');
      await alertOrderProblem('LiqPay callback without data/signature', { body_length: raw.length });
      return res.status(400).json({ message: 'Missing data or signature' });
    }

    const privateKey = process.env.LIQPAY_PRIVATE_KEY;

    // Generate signature
    const hash = crypto.createHash('sha1');
    hash.update(privateKey + data + privateKey);
    const generatedSignature = hash.digest('base64');

    // Compare signatures
    if (generatedSignature === signature) {
      let decodedData;
      try {
        decodedData = JSON.parse(Buffer.from(data, 'base64').toString('utf-8'));
      } catch (e) {
        console.error('payment-callback: invalid base64/data JSON from LiqPay', e.message);
        await alertOrderProblem('LiqPay callback data could not be decoded', {}, e);
        return res.status(400).json({ message: 'Invalid payment data' });
      }
      // Process payment
      console.log('decodedData', decodedData);

      let firstCallback = true;
      if (PAID_STATUSES.has(decodedData?.status)) {
        try {
          firstCallback = await claimOnce(`paid:${decodedData.order_id}`);
        } catch (e) {
          console.error('payment-callback: claimOnce failed, continuing', e?.message);
        }
        if (!firstCallback) console.warn('payment-callback: repeated callback, skipping', { order_id: decodedData.order_id });
      }
      if (PAID_STATUSES.has(decodedData?.status) && firstCallback) {
        const decodedDataInfo = parseLiqPayInfo(decodedData.info);
        const storedOrder = await getPendingOrder(decodedData.order_id);
        const orderForFulfillment =
          storedOrder || (canFulfillFromLiqPayInfo(decodedDataInfo) ? decodedDataInfo : null);
        if (!orderForFulfillment) {
          console.error('payment-callback: missing stored order and invalid LiqPay info; email/CAPI skipped', {
            order_id: decodedData.order_id,
            redis_url_configured: Boolean(process.env.REDIS_URL),
            info_length: typeof decodedData.info === 'string' ? decodedData.info.length : 0
          });
          await alertOrderProblem('Paid order: cart/contacts not found — customer got NO email', {
            order_id: decodedData.order_id,
            amount: `${decodedData.amount} ${decodedData.currency || ''}`,
            phone: decodedData.sender_phone,
            description: decodedData.description,
            redis_url_configured: Boolean(process.env.REDIS_URL)
          });
          try {
            await sendShopPaymentAlert(decodedData);
          } catch (alertErr) {
            console.error('payment-callback: shop alert email failed', alertErr?.message);
          }
        } else {
          if (!storedOrder && decodedDataInfo) {
            console.warn('payment-callback: Redis miss — using LiqPay info only (ensure REDIS_URL and same process for create-payment + callback)', {
              order_id: decodedData.order_id
            });
          }
          console.log('orderData', { fromStore: Boolean(storedOrder), liqPayInfo: decodedDataInfo });

          const paidInfo = { order_id: decodedData.order_id };

          let emailSent = true;
          try {
            await sendOrderEmail({ ...orderForFulfillment, paidInfo });
            console.log('payment-callback: order email sent', { order_id: decodedData.order_id });
          } catch (mailErr) {
            emailSent = false;
            console.error('payment-callback: order email failed', {
              order_id: decodedData.order_id,
              message: mailErr?.message,
              code: mailErr?.code,
              response: mailErr?.response
            });
            await alertOrderProblem('Paid order: confirmation email FAILED', {
              order_id: decodedData.order_id,
              amount: `${decodedData.amount} ${decodedData.currency || ''}`,
              customer_email: orderForFulfillment?.formData?.email,
              phone: orderForFulfillment?.formData?.phone,
              mail_error_code: mailErr?.code,
              mail_error: mailErr?.response
            }, mailErr);
          }

          await notifyNewOrder(orderForFulfillment, {
            paid: true,
            order_id: decodedData.order_id,
            amount: decodedData.amount,
            emailSent
          });

          try {
            const { formData, cartItems, totalPrice } = orderForFulfillment || {};
            const contents = Array.isArray(cartItems) ? cartItems.map((it) => {
              const pricedItem = applyProductDiscount(it);
              return {
                id: it?.sku || it?.code || '',
                quantity: 1,
                item_price: Number(pricedItem?.price) || 0
              };
            }) : [];

            await sendFacebookEvent({
              eventName: 'Purchase',
              eventId: decodedData?.order_id,
              eventSourceUrl: process.env.SITE_DOMAIN || process.env.NEXT_PUBLIC_BASE_URL,
              customData: {
                currency: 'UAH',
                value: Number(totalPrice) || Number(decodedData?.amount) || 0,
                contents,
                content_type: 'product',
                order_id: decodedData?.order_id
              },
              userData: {
                email: formData?.email,
                phone: formData?.phone,
                firstName: formData?.firstName,
                lastName: formData?.lastName
              },
              req
            });
          } catch (capErr) {
            console.error('Facebook CAPI Purchase error:', capErr);
          }
        }
      } else {
        console.warn('payment-callback: status not paid, no email', { order_id: decodedData?.order_id, status: decodedData?.status });
      }
    } else {
      // Invalid signature
      // Handle error
      console.error('Something wrong during comparing generatedSignature === signature');
      await alertOrderProblem('LiqPay callback signature mismatch (wrong LIQPAY_PRIVATE_KEY or forged request)', {});
    }
  
    try {
      // await updatePaymentStatus(order_id, status);
      res.status(200).json({ message: 'Payment status updated' });
      console.log('AFTER PAYMENT REDIRECT SUCCESSFULLY status');
    } catch (error) {
      console.error(error);
      res.status(500).json({ message: 'Failed to update payment status' });
    }
  } catch (error) {
    console.error(error);
    await alertOrderProblem('Payment callback crashed', {}, error);
    res.status(500).json({ message: 'Payment callback failed' });
  }
};
