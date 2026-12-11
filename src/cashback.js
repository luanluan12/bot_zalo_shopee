export const CASHBACK_RATE = 0.7;

export function calculateCashback(commission, rate = CASHBACK_RATE) {
  if (commission == null || commission === "") return null;
  const amount = Number(commission);
  return Number.isFinite(amount) && amount >= 0 ? Math.round(amount * rate) : null;
}
