'use client';

import { ReactNode } from 'react';

export interface ButtonProps {
  children: ReactNode;
  variant?: 'default' | 'destructive' | 'outline' | 'secondary' | 'ghost' | 'link';
  size?: 'default' | 'sm' | 'lg' | 'icon';
  asChild?: boolean;
  className?: string;
  disabled?: boolean;
  type?: 'button' | 'submit' | 'reset';
}

export function Button({
  children,
  variant = 'default',
  size = 'default',
  asChild = false,
  className = '',
  disabled = false,
  type = 'button',
}: ButtonProps) {
  // Base styles - using the design system tokens
  const base = 'inline-flex items-center justify-center gap-2 whitespace-nowrap rounded-md text-sm font-medium ring-offset-white transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-ring focus-visible:ring-offset-2 disabled:pointer-events-none disabled:opacity-50 [&_svg]:pointer-events-none [&_svg:not([aria-hidden])]:size-4';

  // Variants
  const variants: Record<string, string> = {
    default: 'bg-[var(--accent-seal)] text-[var(--bg-base)] hover:bg-[var(--accent-seal)]/90',
    destructive: 'bg-[var(--accent-seal)] text-[var(--bg-base)] hover:bg-[var(--accent-seal)]/90',
    outline: 'border border-[var(--border-subtle)] bg-[var(--bg-surface)]/50 hover:bg-[var(--bg-surface)]/70',
    secondary: 'bg-[var(--accent-brass)] text-[var(--bg-base)] hover:bg-[var(--accent-brass)]/90',
    ghost: 'hover:bg-[var(--bg-surface)]/50 hover:text-[var(--accent-seal)]',
    link: 'text-[var(--accent-seal)] underline-offset-4 hover:underline',
  };

  // Sizes
  const sizes: Record<string, string> = {
    default: 'h-10 py-3 px-4',
    sm: 'h-9 px-3',
    lg: 'h-11 px-6',
    icon: 'h-10 w-10',
  };

  const Component = asChild ? ({ className: innerClassName, ...props }: React.PropsWithChildren<{ className?: string }>) => (
    <span className={innerClassName} {...props} />
  ) : 'button';

  return (
    <Component
      className={`${base} ${variants[variant]} ${sizes[size]} ${className}`}
      type={type}
      disabled={disabled}
    >
      {children}
    </Component>
  );
}