import { phoneNumber } from './model';

function recipient(raw: string) {
  const number = phoneNumber(raw);
  if (!/^\+?\d{2,15}$/.test(number)) throw new Error('The recipient number is invalid.');
  return number;
}

export function callUri(phone: string) {
  return 'tel:' + recipient(phone);
}

export function smsUri(phone: string, message: string, separator: '?' | '&' = '?') {
  return 'sms:' + recipient(phone) + separator + 'body=' + encodeURIComponent(message);
}
