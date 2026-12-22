import { LoginForm } from '@/components/auth/forms';

export const metadata = { title: 'Log in · SplitMate' };

export default function LoginPage({
  searchParams,
}: {
  searchParams: { next?: string; 'check-email'?: string; error?: string };
}) {
  const next = searchParams.next && searchParams.next.startsWith('/') ? searchParams.next : '/dashboard';
  const notice =
    searchParams['check-email'] === '1'
      ? 'Check your inbox to confirm your email, then log in.'
      : searchParams.error === 'deactivated'
        ? 'That account has been deactivated. Please contact support.'
        : undefined;

  return <LoginForm next={next} notice={notice} />;
}
