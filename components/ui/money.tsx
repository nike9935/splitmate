import { formatMinor, formatSignedMinor } from '@/lib/domain/money';
import { cn } from '@/lib/utils';

export function Money({ minor, currency = 'INR', className }: { minor: bigint; currency?: string; className?: string }) {
  return <span className={cn('tabular', className)}>{formatMinor(minor, currency)}</span>;
}

/** Signed balance: green when you are owed, red when you owe. */
export function BalanceAmount({ minor, currency = 'INR', className }: { minor: bigint; currency?: string; className?: string }) {
  const tone = minor > 0n ? 'text-positive' : minor < 0n ? 'text-negative' : 'text-muted-foreground';
  const label = minor === 0n ? 'settled up' : formatSignedMinor(minor, currency);
  return <span className={cn('tabular font-medium', tone, className)}>{label}</span>;
}
