// Завдаток переказом: формат номера й сума. Спільне для кабінету й сторінки гостя.
export const cardFmt = s => /^U/i.test(s) ? s.replace(/^(.{4})/, '$1 ').replace(/ (.*)$/, (_, r) => ' ' + r.replace(/(.{4})(?=.)/g, '$1 ')) : s.replace(/(\d{4})(?=\d)/g, '$1 ');
/** Скільки переказати: до цілих десяток, щоб сума була рівна, але не більше всієї */
export const depositOf = (total, c) => c.percent >= 100 ? total : Math.min(total, Math.ceil(total * c.percent / 1000) * 10);
