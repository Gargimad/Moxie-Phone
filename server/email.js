import nodemailer from 'nodemailer';

let transporter;

function getTransporter() {
  const host = process.env.SMTP_HOST || 'smtp.gmail.com';
  const port = Number(process.env.SMTP_PORT || 465);
  const user = process.env.SMTP_USER;
  const password = process.env.SMTP_PASSWORD;

  if (!user || !password || !Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error('Email delivery is not configured. Set SMTP_USER and SMTP_PASSWORD in the server environment.');
  }

  if (!transporter) {
    transporter = nodemailer.createTransport({
      host,
      port,
      secure: port === 465,
      auth: { user, pass: password },
      connectionTimeout: 10000,
      greetingTimeout: 10000,
      socketTimeout: 20000
    });
  }

  return transporter;
}

export async function sendMoxieEmail(message) {
  const user = process.env.SMTP_USER;
  const fromName = String(process.env.SMTP_FROM_NAME || 'Moxie').replace(/[\r\n]/g, '').trim();
  const mailer = getTransporter();

  return mailer.sendMail({
    ...message,
    from: { name: fromName || 'Moxie', address: user }
  });
}
