import React from 'react';
import { getPlayerPath, navigateToPath } from '../lib/routing';

interface PlayerLinkProps {
  personId?: string;
  className?: string;
  children: React.ReactNode;
  title?: string;
}

/** A játékos nevére kattintva az adatlapja nyílik meg (új lapon is nyitható). */
export default function PlayerLink({ personId, className = '', children, title }: PlayerLinkProps) {
  if (!personId) {
    return <span className={className}>{children}</span>;
  }

  const href = getPlayerPath(personId);
  return (
    <a
      href={href}
      title={title}
      className={`hover:text-brand-red hover:underline underline-offset-2 decoration-brand-red/40 transition-colors ${className}`}
      onClick={(event) => {
        if (event.defaultPrevented || event.button !== 0 || event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) {
          return;
        }
        event.preventDefault();
        navigateToPath(href);
      }}
    >
      {children}
    </a>
  );
}
