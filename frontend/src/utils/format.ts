import { format } from 'date-fns';

export function formatVnd(amount: number): string {
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: 'VND',
    maximumFractionDigits: 0,
  }).format(amount);
}

export function formatDateTime(isoUtc: string): string {
  return format(new Date(isoUtc), 'dd/MM/yyyy HH:mm');
}
