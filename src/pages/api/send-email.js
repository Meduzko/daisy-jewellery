import { sendOrderEmail } from '../../lib/orderEmail';
import { alertOrderProblem, notifyNewOrder } from '../../lib/orderAlerts';
import { getDb } from '../../lib/db';
import { findItemsMissingSize } from '../../lib/catalog/repository';

export default async function handler(req, res) {
  if (req.method !== 'POST') {
    return res.status(405).json({ message: 'Method Not Allowed' });
  }

  const body = req.body || {};
  const isCashOrder = !body.paidInfo?.order_id;

  // Paid orders are already charged: they are emailed as they are, never refused.
  if (isCashOrder && Array.isArray(body.cartItems)) {
    try {
      const noSize = await findItemsMissingSize(getDb(), body.cartItems);
      if (noSize.length) {
        return res.status(400).json({ message: `Size missing for ${noSize.join(', ')}`, error: 'Оберіть розмір каблучки — видаліть її з кошика й додайте знову зі сторінки товару' });
      }
    } catch (error) {
      console.error('send-email size check failed:', error); // DB down must not lose the order
    }
  }

  try {
    await sendOrderEmail(body);
    if (isCashOrder) await notifyNewOrder(body, { paid: false, emailSent: true });
    return res.status(200).json({ message: 'Email sent successfully!' });
  } catch (error) {
    // Only a real order (has contact + items) gets an order notification; bad requests just get the error alert.
    if (isCashOrder && !error?.statusCode) await notifyNewOrder(body, { paid: false, emailSent: false });
    console.error('send-email failed:', error?.message, error?.code || '', error?.response || '');
    await alertOrderProblem(
      body.paidInfo?.order_id ? 'Order email failed' : 'Cash-on-delivery order email failed — order may be LOST',
      {
        order_id: body.paidInfo?.order_id,
        customer_email: body.formData?.email,
        phone: body.formData?.phone,
        name: [body.formData?.firstName, body.formData?.lastName].filter(Boolean).join(' '),
        total: body.totalPrice,
        items: Array.isArray(body.cartItems) ? body.cartItems.map((i) => `${i.code}${i.size ? ` (${i.size})` : ''}`).join(', ') : undefined,
        mail_error_code: error?.code,
        mail_error: error?.response
      },
      error
    );
    return res.status(error?.statusCode || 500).json({ message: error?.statusCode ? error.message : 'Failed to send email.' });
  }
}
