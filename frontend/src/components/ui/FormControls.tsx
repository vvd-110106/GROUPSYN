import {
  cloneElement,
  isValidElement,
  useId,
  type InputHTMLAttributes,
  type ReactNode,
  type SelectHTMLAttributes,
  type TextareaHTMLAttributes,
} from 'react';

const baseFieldClass =
  'min-w-0 w-full rounded-lg border border-[var(--color-border-field)] bg-[var(--color-bg-field)] px-3 py-2 text-sm leading-5 text-[var(--color-text-primary)] placeholder:text-[var(--color-text-muted)] transition-colors focus:border-[var(--color-primary)] focus:outline-2 focus:outline-offset-1 focus:outline-[var(--color-primary)] aria-invalid:border-[var(--color-danger)] disabled:cursor-not-allowed disabled:opacity-60';

interface FormFieldProps {
  label?: string;
  htmlFor?: string;
  error?: string;
  hint?: string;
  required?: boolean;
  children: ReactNode;
}

export function FormField({ label, htmlFor, error, hint, required, children }: FormFieldProps) {
  const fieldId = useId();
  const generatedDescriptionId = useId();
  const field =
    isValidElement<InputHTMLAttributes<HTMLInputElement>>(children) &&
    (children.type === Input ||
      children.type === Select ||
      children.type === Textarea ||
      children.type === 'input' ||
      children.type === 'select' ||
      children.type === 'textarea')
      ? children
      : null;
  const controlId = field?.props.id ?? htmlFor ?? (field ? fieldId : undefined);
  const descriptionId = controlId ? `${controlId}-description` : generatedDescriptionId;
  const description = error || hint;
  const describedBy = [field?.props['aria-describedby'], description ? descriptionId : undefined]
    .filter(Boolean)
    .join(' ');
  return (
    <div className="flex flex-col gap-1.5">
      {label && (
        <label htmlFor={controlId} className="text-sm font-medium text-[var(--color-text-primary)]">
          {label}
          {required && <span className="ml-0.5 text-[var(--color-danger)]">*</span>}
        </label>
      )}
      {field
        ? cloneElement(field, {
            id: controlId,
            'aria-invalid': error ? true : field.props['aria-invalid'],
            'aria-required': required || field.props['aria-required'],
            'aria-describedby': describedBy || undefined,
          })
        : children}
      {error ? (
        <p id={descriptionId} role="alert" className="text-xs text-[var(--color-danger)]">
          {error}
        </p>
      ) : (
        hint && (
          <p id={descriptionId} className="text-xs text-[var(--color-text-muted)]">
            {hint}
          </p>
        )
      )}
    </div>
  );
}

export function Input({
  className = '',
  hasError,
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { hasError?: boolean }) {
  return (
    <input
      className={`${baseFieldClass} ${hasError ? 'border-[var(--color-danger)]' : ''} ${className}`}
      {...props}
      aria-invalid={props['aria-invalid'] ?? (hasError || undefined)}
    />
  );
}

export function Textarea({
  className = '',
  hasError,
  ...props
}: TextareaHTMLAttributes<HTMLTextAreaElement> & { hasError?: boolean }) {
  return (
    <textarea
      className={`${baseFieldClass} min-h-[88px] resize-y ${hasError ? 'border-[var(--color-danger)]' : ''} ${className}`}
      {...props}
      aria-invalid={props['aria-invalid'] ?? (hasError || undefined)}
    />
  );
}

export interface SelectOption {
  value: string;
  label: string;
}

export function Select({
  options,
  placeholder,
  className = '',
  hasError,
  ...props
}: SelectHTMLAttributes<HTMLSelectElement> & {
  options: SelectOption[];
  placeholder?: string;
  hasError?: boolean;
}) {
  return (
    <select
      className={`${baseFieldClass} ${hasError ? 'border-[var(--color-danger)]' : ''} ${className}`}
      {...props}
      aria-invalid={props['aria-invalid'] ?? (hasError || undefined)}
    >
      {placeholder && <option value="">{placeholder}</option>}
      {options.map((opt) => (
        <option key={opt.value} value={opt.value}>
          {opt.label}
        </option>
      ))}
    </select>
  );
}

export function Checkbox({
  label,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2 text-sm ${className}`}>
      <input
        type="checkbox"
        className="h-4 w-4 shrink-0 rounded border-[var(--color-border-strong)] accent-[var(--color-brand-action)]"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}

export function Radio({
  label,
  className = '',
  ...props
}: InputHTMLAttributes<HTMLInputElement> & { label: string }) {
  return (
    <label className={`inline-flex cursor-pointer items-center gap-2 text-sm ${className}`}>
      <input
        type="radio"
        className="h-4 w-4 border-[var(--color-border-strong)] accent-[var(--color-primary)]"
        {...props}
      />
      <span>{label}</span>
    </label>
  );
}

export function Switch({
  checked,
  onChange,
  label,
  disabled,
}: {
  checked: boolean;
  onChange: (checked: boolean) => void;
  label?: string;
  disabled?: boolean;
}) {
  return (
    <label className="inline-flex cursor-pointer items-center gap-2.5 text-sm">
      <button
        type="button"
        role="switch"
        aria-checked={checked}
        disabled={disabled}
        onClick={() => onChange(!checked)}
        className={`relative inline-flex h-5 w-9 shrink-0 items-center rounded-full transition ${
          checked ? 'bg-[var(--color-brand-action)]' : 'bg-[var(--color-border-strong)]'
        } disabled:cursor-not-allowed disabled:opacity-50`}
      >
        <span
          className={`inline-block h-4 w-4 transform rounded-full bg-white transition ${
            checked ? 'translate-x-4.5' : 'translate-x-0.5'
          }`}
        />
      </button>
      {label && <span>{label}</span>}
    </label>
  );
}

export function DatePicker(props: InputHTMLAttributes<HTMLInputElement>) {
  return <Input type="date" {...props} />;
}

export function TimePicker(props: InputHTMLAttributes<HTMLInputElement>) {
  return <Input type="time" {...props} />;
}

export function DateRangePicker({
  from,
  to,
  onChange,
}: {
  from: string;
  to: string;
  onChange: (range: { from: string; to: string }) => void;
}) {
  return (
    <div className="flex flex-wrap items-center gap-2">
      <DatePicker
        aria-label="Từ ngày"
        value={from}
        onChange={(e) => onChange({ from: e.target.value, to })}
        className="w-auto"
      />
      <span className="text-xs text-[var(--color-text-muted)]">đến</span>
      <DatePicker
        aria-label="Đến ngày"
        value={to}
        min={from}
        onChange={(e) => onChange({ from, to: e.target.value })}
        className="w-auto"
      />
    </div>
  );
}
