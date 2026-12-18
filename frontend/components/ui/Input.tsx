'use client';

import { ReactNode } from 'react';

export interface InputProps {
  value?: string;
  defaultValue?: string;
  onChange?: (value: string) => void;
  placeholder?: string;
  className?: string;
  disabled?: boolean;
  type?: 'text' | 'password' | 'email' | 'number' | 'search' | 'tel' | 'url';
  autoComplete?: string;
  id?: string;
  name?: string;
  required?: boolean;
  min?: number | string;
  max?: number | string;
  step?: number | string;
}

export function Input({
  value = '',
  defaultValue,
  onChange,
  placeholder = '',
  className = '',
  disabled = false,
  type = 'text',
  autoComplete = 'off',
  id,
  name,
  required = false,
  min,
  max,
  step,
}: InputProps) {
  const handleChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    onChange?.(e.target.value);
  };

  // Base styles - using the design system tokens
  const base = 'flex h-10 w-full rounded-md border border-[var(--border-subtle)] bg-[var(--bg-elevated)]/50 px-4 py-3 text-[var(--text-primary)] shadow-sm transition-colors focus-visible:outline-none focus-visible:ring-2 focus-visible:ring-[var(--accent-seal)] focus-visible:border-[var(--accent-seal)] disabled:cursor-not-allowed disabled:opacity-50';

  return (
    <input
      type={type}
      value={value}
      defaultValue={defaultValue}
      onChange={handleChange}
      placeholder={placeholder}
      className={`${base} ${className}`}
      disabled={disabled}
      autoComplete={autoComplete}
      id={id}
      name={name}
      required={required}
      min={min}
      max={max}
      step={step}
    />
  );
}