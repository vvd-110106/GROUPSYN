import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Star } from 'lucide-react';
import { useState } from 'react';
import { useLocation } from 'react-router-dom';
import { Button, FormField, Modal, Select, Textarea, useToast } from '@/components/ui';
import { notificationsApi } from '@/services/endpoints/notifications.api';
import type { PilotFeedbackDto } from '@/types/admin';

interface PilotFeedbackModalProps {
  open: boolean;
  onClose: () => void;
}

export function PilotFeedbackModal({ open, onClose }: PilotFeedbackModalProps) {
  const location = useLocation();
  const toast = useToast();
  const queryClient = useQueryClient();
  const [category, setCategory] = useState<PilotFeedbackDto['category']>('UX');
  const [rating, setRating] = useState(5);
  const [message, setMessage] = useState('');
  const [error, setError] = useState('');

  const mutation = useMutation({
    mutationFn: notificationsApi.submitFeedback,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['admin', 'feedbacks'] });
      toast.show('Cảm ơn bạn! Phản hồi của bạn đã được ghi nhận.', 'success');
      setMessage('');
      setRating(5);
      setError('');
      onClose();
    },
    onError: () => {
      toast.show('Không thể gửi phản hồi lúc này. Vui lòng thử lại.', 'error');
    },
  });

  function handleSubmit(e: React.FormEvent) {
    e.preventDefault();
    if (message.trim().length < 10) {
      setError('Vui lòng nhập nội dung phản hồi tối thiểu 10 ký tự.');
      return;
    }
    setError('');
    mutation.mutate({
      category,
      rating,
      message: message.trim(),
      pagePath: location.pathname,
    });
  }

  return (
    <Modal open={open} onClose={onClose} title="Gửi phản hồi trải nghiệm" size="sm">
      <form onSubmit={handleSubmit} className="space-y-4">
        <FormField label="Phân loại phản hồi">
          <Select
            value={category}
            onChange={(e) => setCategory(e.target.value as PilotFeedbackDto['category'])}
            options={[
              { value: 'UX', label: 'Giao diện & Trải nghiệm (UX)' },
              { value: 'FEATURE', label: 'Đề xuất tính năng mới' },
              { value: 'BUG', label: 'Báo lỗi hệ thống' },
              { value: 'PERFORMANCE', label: 'Tốc độ & Hiệu năng' },
              { value: 'OTHER', label: 'Khác' },
            ]}
          />
        </FormField>

        <FormField label="Mức độ hài lòng">
          <div className="flex items-center gap-1.5">
            {[1, 2, 3, 4, 5].map((star) => (
              <button
                key={star}
                type="button"
                onClick={() => setRating(star)}
                aria-label={`Đánh giá ${star} sao`}
                className="rounded-md p-1 transition hover:bg-[var(--color-bg-elevated)]"
              >
                <Star
                  className={`h-5 w-5 ${
                    star <= rating
                      ? 'fill-[var(--color-warning)] text-[var(--color-warning)]'
                      : 'text-[var(--color-border-strong)]'
                  }`}
                />
              </button>
            ))}
            <span className="ml-2 text-xs text-[var(--color-text-secondary)]">{rating}/5 sao</span>
          </div>
        </FormField>

        <FormField label="Nội dung góp ý" required error={error}>
          <Textarea
            rows={4}
            value={message}
            onChange={(e) => setMessage(e.target.value)}
            placeholder="Chia sẻ điều bạn thích hoặc điểm cần cải thiện tại trang này..."
          />
        </FormField>

        <div className="flex justify-end gap-2 pt-2">
          <Button type="button" variant="secondary" onClick={onClose}>
            Hủy
          </Button>
          <Button type="submit" loading={mutation.isPending}>
            Gửi phản hồi
          </Button>
        </div>
      </form>
    </Modal>
  );
}
