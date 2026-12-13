import nodemailer from 'nodemailer';

export async function sendSurpriseEmail(
  recipients: string[],
  ukrainian: boolean,
  code?: string,
) {
  const { APP_EMAIL: user, APP_EMAIL_PASS: pass } = process.env;

  if (!user || !pass || !recipients.length)
    throw new Error('Email unavailable');

  const transport = nodemailer.createTransport({
    service: 'gmail',
    auth: { user, pass },
  });
  const subject = ukrainian
    ? '🎁 Достроковий перегляд сюрпризів'
    : '🎁 Early access to surprises';
  const request = ukrainian
    ? `Хтось у вашому акаунті запитав доступ до прихованих транзакцій. Код на 10 хвилин — ${code}. Якщо це не ви, не вводьте код і нікому його не повідомляйте.`
    : `Someone requested access to hidden transactions in your account. Your code is ${code} and expires in 10 minutes. If this wasn't you, ignore this message. Never share the code.`;
  const notice = ukrainian
    ? 'Код підтверджено. Одна сесія вашого акаунта отримала доступ до перегляду, редагування й видалення прихованих транзакцій на 5 хвилин.'
    : 'Code confirmed. One session on your account has access to view, edit and delete hidden transactions for 5 minutes.';

  await Promise.all(
    recipients.map(async (to) => {
      const result = await transport.sendMail({
        from: user,
        to,
        subject,
        text: code ? request : notice,
      });

      if (!result.accepted.length) throw new Error('Delivery rejected');
    }),
  );
}
