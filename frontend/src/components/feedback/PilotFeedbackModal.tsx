import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useEffect, useRef, useState } from 'react';
import { useLocation } from 'react-router-dom';
import {
  Alert,
  Button,
  FormField,
  Modal,
  ModalCancelButton,
  Select,
  Textarea,
  useToast,
} from '@/components/ui';
import { notificationsApi } from '@/services/endpoints/notifications.api';
import type { PilotFeedbackDto } from '@/types/admin';

const MIN_MESSAGE_LENGTH = 10;
const MAX_MESSAGE_LENGTH = 2000;
const MAX_PAGE_PATH_LENGTH = 200;

interface PilotFeedbackModalProps {
  open: boolean;
  onClose: () => void;
}

// Chỉ lấy phần đường dẫn tương đối hợp lệ (không query, không fragment) để không gửi nhầm token hay dữ liệu riêng.
function sanitizeClientPagePath(rawPath: string): string | undefined {
  const cleaned = rawPath.trim().split(/[?#]/)[0] ?? '';
  if (!cleaned.startsWith('/') || cleaned.startsWith('//')) {
    return undefined;
  }
  return cleaned.length <= MAX_PAGE_PATH_LENGTH
    ? cleaned
    : cleaned.slice(0, MAX_PAGE_PATH_LENGTH);
}

export function PilotFeedbackModal({ open, onClose }: PilotFeedbackModalProps) {
  const location = useLocation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const submittingRef = useRef(false);

  const [category, setCategory] = useState<PilotFeedbackDto['category']>('UX');
  const [rating, setRating] = useState<number | null>(5);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const resetForm = () => {
    setCategory('UX');
    setRating(5);
    setMessage('');
    setError('');
  };

  const mutation = useMutation({
    mutationFn: notificationsApi.submitFeedback,
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['admin', 'feedbacks'] });
      void queryClient.invalidateQueries({ queryKey: ['admin', 'dashboard'] });
      toast.show('Cảm ơn bạn đã gửi phản hồi!', 'success');
      resetForm();
      onClose();
    },
    onSettled: () => {
      submittingRef.current = false;
    },
  });

  const resetMutationRef = useRef(mutation.reset);
  resetMutationRef.current = mutation.reset;

  useEffect(() => {
    if (!open && !mutation.isPending) {
      setError('');
      resetMutationRef.current();
    }
  }, [open, mutation.isPending]);

  function clearApiError() {
    if (mutation.error && !mutation.isPending) {
      mutation.reset();
    }
  }

  function closeForm() {
    resetForm();
    mutation.reset();
    onClose();
  }

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (submittingRef.current || mutation.isPending) return;
    const trimmed = message.trim();
    if (trimmed.length < MIN_MESSAGE_LENGTH) {
      setError(`Vui lòng nhập nội dung phản hồi tối thiểu ${MIN_MESSAGE_LENGTH} ký tự.`);
      document.getElementById('pilot-feedback-message')?.focus();
      return;
    }
    if (trimmed.length > MAX_MESSAGE_LENGTH) {
      setError(`Nội dung phản hồi tối đa ${MAX_MESSAGE_LENGTH} ký tự.`);
      document.getElementById('pilot-feedback-message')?.focus();
      return;
    }
    setError('');
    submittingRef.current = true;
    mutation.mutate({
      category,
      rating,
      message: trimmed,
      pagePath: sanitizeClientPagePath(location.pathname),
    });
  }

  const trimmedLength = message.trim().length;

  return (
    <Modal
      open={open}
      onClose={closeForm}
      title="Gửi phản hồi trải nghiệm"
      size="sm"
      formValues={[category, rating, message]}
      preventClose={mutation.isPending}
    >
      <form noValidate onSubmit={handleSubmit} className="space-y-4">
        {mutation.error && <Alert tone="danger">{mutation.error.message}</Alert>}

        <FormField label="Phân loại phản hồi" htmlFor="pilot-feedback-category">
          <Select
            id="pilot-feedback-category"
            aria-label="Phân loại phản hồi"
            value={category}
            onChange={(e) => {
              setCategory(e.target.value as PilotFeedbackDto['category']);
              clearApiError();
            }}
            options={[
              { value: 'UX', label: 'Giao diện & Trải nghiệm (UX)' },
              { value: 'FEATURE', label: 'Đề xuất tính năng mới' },
              { value: 'BUG', label: 'Báo lỗi hệ thống' },
              { value: 'PERFORMANCE', label: 'Tốc độ & Hiệu năng' },
              { value: 'OTHER', label: 'Khác' },
            ]}
          />
        </FormField>

        <FormField label="Mức độ hài lòng (tùy chọn)">
          <div className="flex flex-wrap items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => {
                  setRating(star);
                  clearApiError();
                }}
                aria-label={`Đánh giá ${star} sao`}
                aria-pressed={rating === star}
                className="rounded-md p-1 transition hover:bg-[var(--color-bg-elevated)]"
              >
                <Star
                  className={`h-5 w-5 ${
                    rating !== null && star <= rating
                      ? 'fill-[var(--color-warning)] text-[var(--color-warning)]'
                      : 'text-[var(--color-border-strong)]'
                  }`}
                />
              </button>
            ))}
            <span className="ml-2 text-xs text-[var(--color-text-secondary)] tabular-nums">
              {rating !== null ? `${rating}/5 sao` : 'Chưa đánh giá'}
            </span>
            {rating !== null && (
              <button
                type="button"
                onClick={() => {
                  setRating(null);
                  clearApiError();
                }}
                className="ml-auto text-xs text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)] hover:underline"
              >
                Bỏ chọn
              </button>
            )}
          </div>
        </FormField>

        <FormField
          label="Nội dung góp ý"
          htmlFor="pilot-feedback-message"
          required
          error={error}
          hint={`${trimmedLength}/${MAX_MESSAGE_LENGTH} ký tự (tối thiểu ${MIN_MESSAGE_LENGTH} ký tự)`}
        >
          <Textarea
            id="pilot-feedback-message"
            aria-label="Nội dung góp ý"
            rows={4}
            value={message}
            onChange={(e) => {
              setMessage(e.target.value);
              if (error) setError('');
              clearApiError();
            }}
            placeholder="Chia sẻ điều bạn thích hoặc điểm cần cải thiện tại trang này..."
          />
        </FormField>

        <div className="flex justify-end gap-2 pt-2">
          <ModalCancelButton />
          <Button type="submit" loading={mutation.isPending} disabled={mutation.isPending}>
            Gửi phản hồi
          </Button>
        </div>
      </form>
    </Modal>
  );
}
