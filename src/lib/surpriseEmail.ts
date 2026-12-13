import nodemailer from 'nodemailer';

const verification = {
  subject: 'Your one-time passcode for Expense Tracker',
  title: 'Here’s your one-time passcode for Expense Tracker',
  expiry: 'This code expires in 10 minutes.',
  request: 'Use this passcode to access hidden transactions in your account.',
  warning:
    'Never share this code. If you didn’t request it, please ignore this email.',
};

const notices = {
  uk: {
    title: 'Доступ до сюрпризів відкрито',
    body: 'В одній із сесій вашого акаунта підтвердили код. Протягом 5 хвилин у цій сесії можна переглядати, редагувати й видаляти приховані транзакції.',
  },
  en: {
    title: 'Early access to surprises granted',
    body: 'Someone verified a code in one of your account sessions. For the next 5 minutes, they can view, edit and delete hidden transactions in that session.',
  },
};

function buildMessage(ukrainian: boolean, code?: string) {
  if (code !== undefined && !/^[0-9]{6}$/.test(code)) {
    throw new Error('Invalid verification code');
  }

  // Keep the OTP wording consistent across locales for mail client recognition.
  const lang = !code && ukrainian ? 'uk' : 'en';
  const notice = notices[lang];
  const subject = code
    ? verification.subject
    : `${notice.title} — Expense Tracker`;
  const title = code ? verification.title : notice.title;
  const text = code
    ? [
        title,
        `${verification.request} ${verification.expiry}`,
        code,
        verification.warning,
      ].join('\n\n')
    : `${title}\n\n${notice.body}`;
  const codeBlock = code
    ? `
    <p style="margin:0 0 20px">${verification.request} ${verification.expiry}</p>
    <table role="presentation" width="100%" cellpadding="0" cellspacing="0">
      <tr><td align="center" dir="ltr" style="background:#edf5ff;border-radius:12px;padding:20px 8px;font:bold 36px/1.6 monospace;letter-spacing:4px;color:#115eab;white-space:nowrap;-webkit-user-select:all;user-select:all;cursor:text">${code}</td></tr>
    </table>`
    : '';
  const html = `<!doctype html>
<html lang="${lang}">
<head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${title}</title></head>
<body style="margin:0;background:#f4f6fa;font:16px/1.5 Arial,sans-serif;color:#192132">
  <table role="presentation" width="100%" cellpadding="0" cellspacing="0"><tr>
    <td align="center" style="padding:24px 12px">
      <table role="presentation" width="100%" cellpadding="0" cellspacing="0" style="max-width:500px;background:#ffffff;border-radius:16px">
        <tr><td align="left" style="padding:24px">
          <div style="color:#1976d2;font-size:15px;font-weight:bold">Expense Tracker</div>
          <h1 style="font-size:22px;line-height:1.3;margin:12px 0 20px">🎁 ${title}</h1>
          ${code ? codeBlock : `<p style="margin:16px 0 0">${notice.body}</p>`}
          ${code ? `<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #e2e8f0;color:#526174;font-size:14px">${verification.warning}</p>` : ''}
        </td></tr>
      </table>
    </td>
  </tr></table>
</body></html>`;

  return { subject, text, html };
}

export async function sendSurpriseEmail(
  recipients: string[],
  ukrainian: boolean,
  code?: string,
) {
  const { APP_EMAIL: user, APP_EMAIL_PASS: pass } = process.env;

  if (!user || !pass || !recipients.length)
    throw new Error('Email unavailable');

  const message = buildMessage(ukrainian, code);
  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });

  await Promise.all(
    recipients.map(async (to) => {
      const result = await transport.sendMail({
        from: user,
        to,
        ...message,
      });

      if (!result.accepted.length) throw new Error('Delivery rejected');
    }),
  );
}
