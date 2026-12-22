import Link from 'next/link';
import { Check } from 'lucide-react';

export default function AuthLayout({ children }: { children: React.ReactNode }) {
  return (
    <div className="grid min-h-screen lg:grid-cols-2">
      <div className="hidden flex-col justify-between bg-primary/5 p-10 lg:flex">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <span aria-hidden="true" className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            ₹
          </span>
          SplitMate
        </Link>
        <div className="max-w-sm">
          <h2 className="text-2xl font-semibold tracking-tight">Split the bill, keep the friends.</h2>
          <ul className="mt-6 space-y-3 text-sm">
            {[
              'Add friends by name — no sign-up needed',
              'Five split modes, exact to the paise',
              'Settle up in the fewest payments, plan or group level',
            ].map((line) => (
              <li key={line} className="flex items-start gap-2">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                {line}
              </li>
            ))}
          </ul>
        </div>
        <p className="text-xs text-muted-foreground">Free to use. Your data stays in your own Supabase project.</p>
      </div>
      <div className="flex items-center justify-center p-6">
        <div className="w-full max-w-sm">{children}</div>
      </div>
    </div>
  );
}
