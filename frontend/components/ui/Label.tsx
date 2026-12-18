'use client';

import { ReactNode } from 'react';

export interface LabelProps {
  children: ReactNode;
  className?: string;
  htmlFor?: string;
}

export function Label({ children, className = '', htmlFor }: LabelProps) {
  // Base styles - using the design system tokens
  const base = 'text-[var(--text-primary)] text-sm font-medium mb-1';

  return (
    <label
      htmlFor={htmlFor}
      className={`${base} ${className}`}
    >
      {children}
    </label>
  );
}