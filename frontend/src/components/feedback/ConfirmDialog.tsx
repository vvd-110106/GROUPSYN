import { Button } from '@/components/ui/Button';
import { Modal } from '@/components/ui/Overlay';

export interface ConfirmDialogProps {
  open: boolean;
  onClose?: () => void;
  onCancel?: () => void;
  onConfirm: () => void;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: 'primary' | 'danger';
  danger?: boolean;
  loading?: boolean;
}

export function ConfirmDialog({
  open,
  onClose,
  onCancel,
  onConfirm,
  title,
  description,
  confirmLabel = 'Xác nhận',
  cancelLabel = 'Hủy',
  variant,
  danger,
  loading = false,
}: ConfirmDialogProps) {
  const handleClose = onClose ?? onCancel ?? (() => {});
  const resolvedVariant = variant ?? (danger === false ? 'primary' : 'danger');
  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      size="sm"
      preventClose={loading}
      footer={
        <>
          <Button variant="secondary" onClick={handleClose} disabled={loading}>
            {cancelLabel}
          </Button>
          <Button variant={resolvedVariant} onClick={onConfirm} loading={loading}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <p className="text-sm text-[var(--color-text-secondary)]">{description}</p>
    </Modal>
  );
}
