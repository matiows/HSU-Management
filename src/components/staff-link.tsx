import Link from "next/link";

// Staff pages re-check the session and role on every visit; a prefetched copy
// would skip that check (e.g. a just-deactivated account could keep browsing).
export function StaffLink(props: React.ComponentProps<typeof Link>) {
  return <Link prefetch={false} {...props} />;
}
