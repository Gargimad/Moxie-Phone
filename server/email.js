
import nodemailer from 'nodemailer';

let transporter = null;
let transporterKey = '';

function getTransporter() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = String(process.env.SMTP_USER || '').trim();
  const password = String(process.env.SMTP_PASSWORD || '').replace(/\s/g, '');

  if (!user || !password) {
    throw new Error(
      'Gmail SMTP is not configured. Set SMTP_USER and SMTP_PASSWORD.'
    );
  }

  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('SMTP_PORT must be a valid port number.');
  }

  if (port !== 465 && port !== 587) {
    throw new Error('Gmail SMTP must use port 465 or 587.');
  }

  const key = `${host}:${port}:${user}:${password}`;

  if (!transporter || transporterKey !== key) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      requireTLS: port === 587,
      auth: {
        user,
        pass: password
      },
      connectionTimeout: 15000,
      greetingTimeout: 15000,
      socketTimeout: 30000
    });

    transporterKey = key;
  }

  return transporter;
}

export async function verifyMoxieEmailConnection() {
  const mailer = getTransporter();

  try {
    await mailer.verify();
    return true;
  } catch (error) {
    throw new Error(
      `Gmail SMTP connection failed: ${error?.code || error?.message || 'Unknown SMTP error'}`
    );
  }
}

export async function sendMoxieEmail(message) {
  if (!message || typeof message !== 'object') {
    throw new Error('An email message is required.');
  }

  if (!message.to) {
    throw new Error('An email recipient is required.');
  }

  if (!message.subject || (!message.text && !message.html)) {
    throw new Error('The email subject and message body are required.');
  }

  const user = String(process.env.SMTP_USER || '').trim();
  const fromName = String(process.env.SMTP_FROM_NAME || 'Moxie')
    .replace(/[\r\n]/g, '')
    .trim() || 'Moxie';

  const mailer = getTransporter();

  try {
    const result = await mailer.sendMail({
      ...message,
      from: {
        name: fromName,
        address: user
      }
    });

    if (!result.accepted || result.accepted.length === 0) {
      throw new Error('The SMTP server did not accept the recipient.');
    }

    return result;
  } catch (error) {
    throw new Error(
      `Gmail SMTP delivery failed: ${error?.code || error?.message || 'Unknown SMTP error'}`
    );
  }
}
