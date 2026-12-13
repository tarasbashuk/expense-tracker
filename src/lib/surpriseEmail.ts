import nodemailer from 'nodemailer';

const copy = {
  uk: {
    subject: 'Код підтвердження Expense Tracker',
    title: 'Достроковий перегляд сюрпризів',
    label: 'Ваш код підтвердження',
    expiry: 'Код діє 10 хвилин.',
    request: 'Хтось у вашому акаунті запитав доступ до прихованих транзакцій.',
    warning:
      'Нікому не повідомляйте код. Якщо ви не запитували доступ, проігноруйте цей лист.',
    confirmed: 'Доступ до сюрпризів відкрито',
    notice:
      'В одній із сесій вашого акаунта підтвердили код. Протягом 5 хвилин у цій сесії можна переглядати, редагувати й видаляти приховані транзакції.',
  },
  en: {
    subject: 'Expense Tracker verification code',
    title: 'Early access to surprises',
    label: 'Your verification code',
    expiry: 'This code expires in 10 minutes.',
    request: 'Someone requested access to hidden transactions in your account.',
    warning:
      'Never share this code. If you didn’t request access, ignore this email.',
    confirmed: 'Early access to surprises granted',
    notice:
      'Someone verified a code in one of your account sessions. For the next 5 minutes, they can view, edit and delete hidden transactions in that session.',
  },
};

function buildMessage(ukrainian: boolean, code?: string) {
  if (code !== undefined && !/^[0-9]{6}$/.test(code)) {
    throw new Error('Invalid verification code');
  }

  const lang = ukrainian ? 'uk' : 'en';
  const t = copy[lang];
  const subject = code
    ? `${code} — ${t.subject}`
    : `${t.confirmed} — Expense Tracker`;
  const title = code ? t.title : t.confirmed;
  const text = code
    ? [title, `${t.label}: ${code}`, t.expiry, t.request, t.warning].join(
        '\n\n',
      )
    : `${title}\n\n${t.notice}`;
  const codeBlock = code
    ? `
    <div style="background:#edf5ff;border-radius:12px;padding:20px 8px;text-align:center">
      <div style="font-size:15px;color:#334155">${t.label}</div>
      <div dir="ltr" style="font:bold 36px/1.6 monospace;letter-spacing:5px;color:#115eab;white-space:nowrap;user-select:all">${code}</div>
      <div style="font-size:14px;color:#475569">${t.expiry}</div>
    </div>`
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
          ${codeBlock}
          <p style="margin:16px 0 0">${code ? t.request : t.notice}</p>
          ${code ? `<p style="margin:20px 0 0;padding-top:16px;border-top:1px solid #e2e8f0;color:#526174;font-size:14px">${t.warning}</p>` : ''}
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
