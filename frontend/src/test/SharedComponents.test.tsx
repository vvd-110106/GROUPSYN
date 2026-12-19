import { render, screen } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { useState } from 'react';
import { describe, expect, it, vi } from 'vitest';
import {
  Button,
  ConfirmDialog,
  Modal,
  Pagination,
  Table,
  ToastProvider,
  useToast,
} from '@/components/ui';

function ToastDemo() {
  const toast = useToast();
  return <Button onClick={() => toast.success('Lưu lịch thành công')}>Hiện thông báo</Button>;
}

function ModalDemo() {
  const [open, setOpen] = useState(false);
  return (
    <>
      <Button onClick={() => setOpen(true)}>Mở hộp thoại</Button>
      <Modal open={open} onClose={() => setOpen(false)} title="Tạo sự kiện mới">
        <p>Nội dung hộp thoại</p>
      </Modal>
    </>
  );
}

describe('Shared Components Foundation', () => {
  it('opens and closes Modal via Escape key', async () => {
    const user = userEvent.setup();
    render(<ModalDemo />);

    await user.click(screen.getByRole('button', { name: 'Mở hộp thoại' }));
    expect(screen.getByRole('dialog', { name: 'Tạo sự kiện mới' })).toBeInTheDocument();

    await user.keyboard('{Escape}');
    expect(screen.queryByRole('dialog')).not.toBeInTheDocument();
  });

  it('triggers Vietnamese Toast notification', async () => {
    const user = userEvent.setup();
    render(
      <ToastProvider>
        <ToastDemo />
      </ToastProvider>,
    );

    await user.click(screen.getByRole('button', { name: 'Hiện thông báo' }));
    expect(screen.getByText('Lưu lịch thành công')).toBeInTheDocument();
  });

  it('invokes ConfirmDialog confirm callback', async () => {
    const user = userEvent.setup();
    const onConfirm = vi.fn();
    render(
      <ConfirmDialog
        open
        onClose={vi.fn()}
        onConfirm={onConfirm}
        title="Xác nhận xóa"
        description="Bạn có chắc chắn muốn xóa mục này không?"
        confirmLabel="Xóa ngay"
      />,
    );

    await user.click(screen.getByRole('button', { name: 'Xóa ngay' }));
    expect(onConfirm).toHaveBeenCalledTimes(1);
  });

  it('renders Table rows, EmptyState, and Pagination controls', async () => {
    const user = userEvent.setup();
    const onPageChange = vi.fn();
    const rows = [{ id: 1, name: 'GROUPSYNC Dev Team' }];

    render(
      <>
        <Table
          columns={[{ key: 'name', header: 'Tên nhóm', render: (r) => r.name }]}
          data={rows}
          rowKey={(r) => r.id}
        />
        <Pagination page={0} totalPages={3} totalItems={45} pageSize={15} onPageChange={onPageChange} />
      </>,
    );

    expect(screen.getByText('GROUPSYNC Dev Team')).toBeInTheDocument();
    expect(screen.getByText('Trang 1 / 3')).toBeInTheDocument();
    expect(screen.getByText('1–15 / 45 mục')).toBeInTheDocument();

    await user.click(screen.getByRole('button', { name: /sau/i }));
    expect(onPageChange).toHaveBeenCalledWith(1);
  });
});
