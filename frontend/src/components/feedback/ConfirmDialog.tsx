import { useEffect, useId, useRef, useState, type ReactNode } from 'react';
import { Button, type ButtonVariant } from '@/components/ui/Button';
import { Alert } from '@/components/ui/Display';
import { Modal, ModalCancelButton, type ModalProps } from '@/components/ui/Overlay';

export interface ConfirmDialogProps {
  open: boolean;
  onClose?: () => void;
  onCancel?: () => void;
  onConfirm: () => Promise<unknown>;
  title: string;
  description: string;
  confirmLabel?: string;
  cancelLabel?: string;
  variant?: ButtonVariant;
  danger?: boolean;
  confirmDisabled?: boolean;
  formValues?: ModalProps['formValues'];
  size?: ModalProps['size'];
  children?: ReactNode;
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
  confirmDisabled = false,
  formValues,
  size = 'sm',
  children,
}: ConfirmDialogProps) {
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState('');
  const descriptionId = useId();
  const requestInFlight = useRef(false);
  const handleClose = onClose ?? onCancel ?? (() => {});
  const resolvedVariant = variant ?? (danger === false ? 'primary' : 'danger');

  useEffect(() => {
    if (!open) setError('');
  }, [open]);

  async function handleConfirm() {
    if (requestInFlight.current) return;
    requestInFlight.current = true;
    setLoading(true);
    setError('');
    try {
      const result = await onConfirm();
      if (result === false) {
        return;
      }
      handleClose();
    } catch (reason) {
      const message = typeof reason === 'object' && reason && 'message' in reason ? reason.message : '';
      setError(typeof message === 'string' && message ? message : 'Thao tác thất bại. Vui lòng thử lại.');
    } finally {
      requestInFlight.current = false;
      setLoading(false);
    }
  }
  return (
    <Modal
      open={open}
      onClose={handleClose}
      title={title}
      descriptionId={descriptionId}
      size={size}
      formValues={formValues}
      preventClose={loading}
      footer={
        <>
          <ModalCancelButton>{cancelLabel}</ModalCancelButton>
          <Button variant={resolvedVariant} onClick={handleConfirm} loading={loading} disabled={confirmDisabled}>
            {confirmLabel}
          </Button>
        </>
      }
    >
      <div className="space-y-3">
        <p id={descriptionId} className="wrap-anywhere text-sm text-[var(--color-text-secondary)]">{description}</p>
        {error && <Alert tone="danger">{error}</Alert>}
        {children}
      </div>
    </Modal>
  );
}
