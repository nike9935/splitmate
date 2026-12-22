/** Supported currencies for v1 (multi-currency FX is Phase 2). */
export const SUPPORTED_CURRENCIES = ['INR', 'USD', 'EUR', 'GBP', 'AED', 'SGD'] as const;
export type CurrencyCode = (typeof SUPPORTED_CURRENCIES)[number];

export function isSupportedCurrency(code: string): code is CurrencyCode {
  return (SUPPORTED_CURRENCIES as readonly string[]).includes(code);
}

export function normalizeCurrency(code: string): string {
  return code.trim().toUpperCase().slice(0, 3);
}

export function currencyLabel(code: string): string {
  const names: Record<string, string> = {
    INR: 'Indian Rupee',
    USD: 'US Dollar',
    EUR: 'Euro',
    GBP: 'Pound Sterling',
    AED: 'UAE Dirham',
    SGD: 'Singapore Dollar',
  };
  return names[code] ?? code;
}

/** v1 rule: an expense must be in the plan's currency. */
export function assertSameCurrency(expenseCurrency: string, planCurrency: string): void {
  if (normalizeCurrency(expenseCurrency) !== normalizeCurrency(planCurrency)) {
    throw new Error(`Expense currency ${expenseCurrency} must match the plan currency ${planCurrency}.`);
  }
}
