import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight, Plus, Users } from 'lucide-react';
import { useRef, useState } from 'react';
import { Link } from 'react-router-dom';
import { SmartImage } from '@/components/media/SmartImage';
import { resolveGroupCover } from '@/components/media/mediaCatalog';
import {
  AvatarGroup,
  Alert,
  Badge,
  Button,
  Card,
  EmptyState,
  FormField,
  Input,
  Modal,
  ModalCancelButton,
  SearchInput,
  Skeleton,
  Textarea,
  useToast,
} from '@/components/ui';
import { groupsApi } from '@/services/endpoints/groups.api';

export function GroupsPage() {
  const toast = useToast();
  const queryClient = useQueryClient();
  const [search, setSearch] = useState('');
  const [createOpen, setCreateOpen] = useState(false);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [error, setError] = useState('');
  const createInFlightRef = useRef(false);

  const { data: groups = [], isLoading, error: loadError, refetch } = useQuery({
    queryKey: ['groups', search],
    queryFn: () => groupsApi.list(search || undefined),
    retry: false,
  });

  const createMutation = useMutation({
    mutationFn: groupsApi.create,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['groups'] });
      toast.success('Đã tạo nhóm mới thành công!');
      setName('');
      setDescription('');
      setError('');
      setCreateOpen(false);
    },
    onSettled: () => {
      createInFlightRef.current = false;
    },
  });

  function handleCreate(e: React.FormEvent) {
    e.preventDefault();
    if (createInFlightRef.current || createMutation.isPending) return;
    const trimmed = name.trim();
    if (trimmed.length < 2) {
      setError('Tên nhóm tối thiểu 2 ký tự.');
      document.getElementById('create-group-name')?.focus();
      return;
    }
    if (trimmed.length > 150) {
      setError('Tên nhóm tối đa 150 ký tự.');
      document.getElementById('create-group-name')?.focus();
      return;
    }
    setError('');
    createInFlightRef.current = true;
    createMutation.mutate({ name: trimmed, description: description.trim() || undefined });
  }

  return (
    <div className="space-y-6">
      <div className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
        <div>
          <h1 className="gs-page-title">Nhóm của tôi</h1>
          <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
            Tìm giờ rảnh chung, tổ chức bình chọn và đồng bộ lịch cùng các nhóm của bạn.
          </p>
        </div>

        <div className="flex flex-wrap items-center gap-2">
          <SearchInput
            value={search}
            onChange={setSearch}
            placeholder="Tìm theo tên nhóm..."
            className="w-56"
          />
          <Button size="sm" onClick={() => setCreateOpen(true)}>
            <Plus className="h-4 w-4" />
            Tạo nhóm mới
          </Button>
        </div>
      </div>

      {isLoading ? (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
          <Skeleton className="h-64 w-full" />
        </div>
      ) : loadError ? (
        <Alert tone="danger">
          <p>{loadError.message}</p>
          <Button size="sm" variant="secondary" onClick={() => void refetch()}>Thử lại</Button>
        </Alert>
      ) : groups.length === 0 ? (
        <EmptyState
          icon={<Users className="h-6 w-6" />}
          title={search ? 'Chưa tìm thấy nhóm phù hợp' : 'Bạn chưa có nhóm'}
          description="Hãy tạo nhóm mới hoặc thử từ khóa tìm kiếm khác để bắt đầu đồng bộ lịch."
          action={
            <Button size="sm" onClick={() => setCreateOpen(true)}>
              <Plus className="h-4 w-4" />
              Tạo nhóm đầu tiên
            </Button>
          }
        />
      ) : (
        <div className="grid gap-5 md:grid-cols-2 lg:grid-cols-3">
          {groups.map((g) => (
            <Card
              key={g.id}
              padding="none"
              interactive
              className="group flex flex-col justify-between overflow-hidden"
            >
              <div>
                <SmartImage
                  src={resolveGroupCover(g)}
                  alt={g.name}
                  aspect="16/9"
                  zoomOnHover
                >
                  <div className="absolute inset-0 bg-gradient-to-t from-slate-950/75 via-slate-950/20 to-transparent" />
                  <div className="absolute inset-x-3 top-3 flex items-center justify-between">
                    <Badge tone={g.myRole === 'OWNER' ? 'primary' : 'neutral'}>
                      {g.myRole === 'OWNER' ? 'Trưởng nhóm' : 'Thành viên'}
                    </Badge>
                    <span className="rounded-full bg-slate-950/65 px-2.5 py-0.5 text-[11px] font-medium text-white backdrop-blur-sm tabular-nums">
                      {g.memberCount} thành viên
                    </span>
                  </div>
                </SmartImage>

                <div className="space-y-1.5 p-4">
                  <h2 className="text-base font-bold tracking-tight">{g.name}</h2>
                  <p className="line-clamp-2 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                    {g.description || 'Không gian lập lịch và phối hợp nhóm.'}
                  </p>
                </div>
              </div>

              <div className="flex items-center justify-between border-t border-[var(--color-divider)] px-4 py-3">
                <AvatarGroup
                  members={(g.members || []).map((m) => ({ name: m.fullName }))}
                  max={4}
                  size="sm"
                />

                <Link
                  to={`/app/groups/${g.id}`}
                  className="inline-flex items-center gap-1 text-xs font-semibold text-[var(--color-primary)] hover:underline"
                >
                  Vào nhóm
                  <ArrowRight className="h-3.5 w-3.5" />
                </Link>
              </div>
            </Card>
          ))}
        </div>
      )}

      <Modal
        open={createOpen}
        onClose={() => {
          setCreateOpen(false);
          setName('');
          setDescription('');
          setError('');
          createMutation.reset();
        }}
        title="Tạo nhóm mới"
        size="sm"
        formValues={[name, description]}
        preventClose={createMutation.isPending}
      >
        <form noValidate onSubmit={handleCreate} className="space-y-4">
          {createMutation.error && <p role="alert" className="text-sm text-[var(--color-danger)]">{createMutation.error.message}</p>}
          <FormField label="Tên nhóm" htmlFor="create-group-name" required error={error}>
            <Input
              id="create-group-name"
              value={name}
              maxLength={150}
              onChange={(e) => { setName(e.target.value); if (error) setError(''); }}
              placeholder="Ví dụ: Nhóm đồ án tốt nghiệp"
            />
          </FormField>
          <FormField label="Mô tả ngắn" htmlFor="create-group-description">
            <Textarea
              id="create-group-description"
              rows={3}
              maxLength={500}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Mục đích hoạt động của nhóm..."
            />
          </FormField>
          <div className="flex justify-end gap-2 pt-2">
            <ModalCancelButton />
            <Button type="submit" loading={createMutation.isPending}>
              Tạo nhóm
            </Button>
          </div>
        </form>
      </Modal>
    </div>
  );
}
