import { avatarTone, cn, initials } from '@/lib/utils';

export function Avatar({ id, name, src, size = 'md' }: { id: string; name: string; src?: string | null; size?: 'sm' | 'md' | 'lg' }) {
  const dimensions = size === 'sm' ? 'h-7 w-7 text-[10px]' : size === 'lg' ? 'h-12 w-12 text-base' : 'h-9 w-9 text-xs';
  if (src) {
    // eslint-disable-next-line @next/next/no-img-element -- avatar URLs come from Supabase Storage; next/image would need a remote pattern per project.
    return <img src={src} alt={name} className={cn('rounded-full object-cover', dimensions)} />;
  }
  return (
    <span
      aria-hidden="true"
      className={cn('inline-flex items-center justify-center rounded-full font-semibold', dimensions, avatarTone(id))}
    >
      {initials(name)}
    </span>
  );
}

export function AvatarStack({ people, max = 4 }: { people: { id: string; name: string; avatarUrl?: string | null }[]; max?: number }) {
  const shown = people.slice(0, max);
  const extra = people.length - shown.length;
  return (
    <span className="flex items-center -space-x-2">
      {shown.map((p) => (
        <span key={p.id} className="ring-2 ring-background rounded-full">
          <Avatar id={p.id} name={p.name} src={p.avatarUrl} size="sm" />
        </span>
      ))}
      {extra > 0 ? (
        <span className="inline-flex h-7 w-7 items-center justify-center rounded-full bg-muted text-[10px] font-semibold ring-2 ring-background">
          +{extra}
        </span>
      ) : null}
    </span>
  );
}
