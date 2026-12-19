import type { AnchorHTMLAttributes, ReactNode } from "react";

// Plain-anchor stand-in for next/link (no Next router in unit tests).
const Link = ({
  href,
  children,
  ...rest
}: AnchorHTMLAttributes<HTMLAnchorElement> & { href: string; children: ReactNode }) => (
  <a href={href} {...rest}>
    {children}
  </a>
);

export default Link;
