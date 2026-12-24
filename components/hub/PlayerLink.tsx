import Link from "next/link";
import type { ComponentPropsWithoutRef } from "react";

// League tabs listen for native hashchange events. Keep those links native,
// but avoid tearing down the active session on internal page changes.
export function PlayerLink({
  href,
  ...props
}: Omit<ComponentPropsWithoutRef<"a">, "href"> & { href: string }) {
  return href.startsWith("/") && !href.startsWith("//") && !props.target ? (
    <Link {...props} href={href} prefetch={false} />
  ) : (
    <a {...props} href={href} />
  );
}
