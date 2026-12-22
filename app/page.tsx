import Link from 'next/link';
import { ArrowRight, Check, Receipt, Scale, Users } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { getAuthUser } from '@/lib/auth/session';

export default async function LandingPage() {
  const user = await getAuthUser();

  return (
    <div className="min-h-screen">
      <header className="mx-auto flex max-w-5xl items-center justify-between px-4 py-5">
        <Link href="/" className="flex items-center gap-2 text-lg font-semibold tracking-tight">
          <span aria-hidden="true" className="inline-flex h-8 w-8 items-center justify-center rounded-lg bg-primary text-primary-foreground">
            ₹
          </span>
          SplitMate
        </Link>
        <nav className="flex items-center gap-2">
          {user ? (
            <Button asChild size="sm">
              <Link href="/dashboard">Go to dashboard</Link>
            </Button>
          ) : (
            <>
              <Button asChild variant="ghost" size="sm">
                <Link href="/login">Log in</Link>
              </Button>
              <Button asChild size="sm">
                <Link href="/signup">Get started</Link>
              </Button>
            </>
          )}
        </nav>
      </header>

      <main className="mx-auto max-w-5xl px-4">
        <section className="py-14 sm:py-20">
          <p className="mb-3 inline-flex items-center gap-2 rounded-full bg-muted px-3 py-1 text-xs font-medium text-muted-foreground">
            <Scale className="h-3 w-3" aria-hidden="true" /> Free to use · your own Supabase project
          </p>
          <h1 className="max-w-3xl text-4xl font-semibold tracking-tight sm:text-5xl">
            Split trip expenses without the awkward maths.
          </h1>
          <p className="mt-4 max-w-2xl text-lg text-muted-foreground">
            Add friends by name — they don&apos;t need an account. Split equally, exactly, by percentage, by shares or item by item.
            Then settle up in the fewest possible payments, at plan level or across the whole group.
          </p>
          <div className="mt-8 flex flex-wrap gap-3">
            <Button asChild size="lg">
              <Link href={user ? '/dashboard' : '/signup'}>
                {user ? 'Open SplitMate' : 'Create your account'} <ArrowRight className="h-4 w-4" aria-hidden="true" />
              </Link>
            </Button>
            <Button asChild variant="outline" size="lg">
              <Link href="/login">I already have an account</Link>
            </Button>
          </div>
        </section>

        <section className="grid gap-4 pb-14 sm:grid-cols-3">
          {[
            {
              icon: Users,
              title: 'Friends without accounts',
              body: 'Add Kabir with just a name. If he signs up later with the same email, every expense, group and balance links itself to him.',
            },
            {
              icon: Receipt,
              title: 'Five ways to split',
              body: 'Equal, exact amounts, percentages, shares, or itemised bills with tax spread proportionally. Shares always add up to the exact total.',
            },
            {
              icon: Scale,
              title: 'Group-level settle up',
              body: 'See who owes whom across every plan in a group, then clear the whole thing in one payment — without touching individual plan balances.',
            },
          ].map((feature) => (
            <Card key={feature.title} className="p-5">
              <feature.icon className="h-5 w-5 text-primary" aria-hidden="true" />
              <h2 className="mt-3 font-semibold">{feature.title}</h2>
              <p className="mt-1 text-sm text-muted-foreground">{feature.body}</p>
            </Card>
          ))}
        </section>

        <section className="mb-20 rounded-2xl border border-border bg-card p-6 sm:p-10">
          <h2 className="text-xl font-semibold">What you get on the free tier</h2>
          <ul className="mt-4 grid gap-3 sm:grid-cols-2">
            {[
              'Groups, trips and events with real balances',
              'A public read-only share link per plan, revocable any time',
              'Settle up at plan level or across a whole group',
              'Full audit trail of every change',
              'Admin back office for users, plans and expenses',
              'No floating point anywhere — every paise is accounted for',
            ].map((item) => (
              <li key={item} className="flex items-start gap-2 text-sm">
                <Check className="mt-0.5 h-4 w-4 shrink-0 text-primary" aria-hidden="true" />
                {item}
              </li>
            ))}
          </ul>
        </section>
      </main>

      <footer className="border-t border-border py-8">
        <div className="mx-auto flex max-w-5xl flex-col gap-2 px-4 text-sm text-muted-foreground sm:flex-row sm:items-center sm:justify-between">
          <p>SplitMate — built for trips, flats and everything shared.</p>
          <p>Free to use. Your data stays in your own Supabase project.</p>
        </div>
      </footer>
    </div>
  );
}
