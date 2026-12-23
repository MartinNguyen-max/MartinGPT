const number = new Intl.NumberFormat('da-DK');
const dateTime = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
const date = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'long', year: 'numeric' });

const dayMonth = new Intl.DateTimeFormat('da-DK', { day: 'numeric', month: 'long' });

export const formatNumber = (value: number) => number.format(value);
export const formatDateTime = (iso: string) => dateTime.format(new Date(iso));
export const formatDay = (iso: string) => dayMonth.format(new Date(iso));
export const formatDate = (iso: string) => date.format(new Date(iso));
export const plural = (count: number, one: string, many: string) => `${formatNumber(count)} ${count === 1 ? one : many}`;

const kroner = new Intl.NumberFormat('da-DK', { minimumFractionDigits: 2, maximumFractionDigits: 2 });
/** Whole kroner when the amount is large, øre shown when it is small: 320 kr., 5,40 kr. */
export const formatKr = (kr: number) => `${kr >= 100 || Number.isInteger(kr) ? formatNumber(Math.round(kr)) : kroner.format(kr)} kr.`;
export const formatOre = (ore: number) => formatKr(ore / 100);
