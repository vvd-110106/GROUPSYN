import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  Bell,
  CheckCircle2,
  Download,
  KeyRound,
  MapPin,
  MessageSquarePlus,
  Pencil,
  Plus,
  Send,
  ShieldAlert,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useEffect, useState } from 'react';
import { PilotFeedbackModal } from '@/components/feedback/PilotFeedbackModal';
import { PwaInstallModal } from '@/components/pwa/PwaInstallModal';
import { WebPushPreviewPanel } from '@/components/pwa/WebPushPreviewPanel';
import {
  getTransportLabel,
  PLACE_CATEGORY_LABELS,
  TRANSPORT_OPTIONS,
} from '@/components/travel/travelUtils';
import {
  Alert,
  Avatar,
  Badge,
  Button,
  Card,
  ConfirmDialog,
  EmptyState,
  FormField,
  Input,
  Modal,
  Select,
  Switch,
  Tabs,
  useToast,
} from '@/components/ui';
import { usePwaInstall } from '@/hooks/usePwaInstall';
import { authApi } from '@/services/endpoints/auth.api';
import { notificationsApi } from '@/services/endpoints/notifications.api';
import { travelApi } from '@/services/endpoints/travel.api';
import { useAuthStore } from '@/stores/authStore';
import { useThemeStore } from '@/stores/themeStore';
import type { SavedPlaceCategory, SavedPlaceDto, TransportMode } from '@/types/travel';

type PermissionPreviewState = 'default' | 'granted' | 'denied' | 'unsupported' | 'disabled';

function detectInitialPermission(): PermissionPreviewState {
  if (typeof window === 'undefined' || !('Notification' in window)) return 'unsupported';
  if (Notification.permission === 'granted') return 'granted';
  if (Notification.permission === 'denied') return 'denied';
  return 'default';
}

export function SettingsPage() {
  const { user, accessToken, setSession } = useAuthStore();
  const { mode, setMode } = useThemeStore();
  const pwa = usePwaInstall();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('profile');

  const [fullName, setFullName] = useState(user?.fullName || 'Minh Nguyễn');
  const [timezone, setTimezone] = useState(user?.timezone || 'Asia/Ho_Chi_Minh');
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [editingPlace, setEditingPlace] = useState<SavedPlaceDto | null>(null);
  const [placeLabel, setPlaceLabel] = useState('');
  const [placeCategory, setPlaceCategory] = useState<SavedPlaceCategory>('FAVORITE');
  const [placeAddress, setPlaceAddress] = useState('');
  const [placeMode, setPlaceMode] = useState<TransportMode>('MOTORBIKE');
  const [placeBuffer, setPlaceBuffer] = useState('10');
  const [deletePlaceTarget, setDeletePlaceTarget] = useState<SavedPlaceDto | null>(null);

  const [permState, setPermState] = useState<PermissionPreviewState>(detectInitialPermission);
  const [pwaModalOpen, setPwaModalOpen] = useState(false);
  const [previewOffline, setPreviewOffline] = useState(false);

  const { data: savedPlaces = [] } = useQuery({
    queryKey: ['saved-places'],
    queryFn: travelApi.listPlaces,
  });

  const { data: prefs } = useQuery({
    queryKey: ['notification-prefs'],
    queryFn: notificationsApi.getPreferences,
  });

  const [localPrefs, setLocalPrefs] = useState(prefs);
  useEffect(() => {
    if (prefs) setLocalPrefs(prefs);
  }, [prefs]);

  const profileMutation = useMutation({
    mutationFn: () => authApi.updateProfile({ fullName, timezone }),
    onSuccess: (updated) => {
      if (accessToken) setSession(updated, accessToken);
      toast.success('Đã cập nhật thông tin hồ sơ!');
    },
  });

  const pwMutation = useMutation({
    mutationFn: () => authApi.changePassword({ currentPassword, newPassword }),
    onSuccess: () => {
      toast.success('Đã đổi mật khẩu thành công!');
      setCurrentPassword('');
      setNewPassword('');
      setPwOpen(false);
    },
  });

  const savePlaceMutation = useMutation({
    mutationFn: (payload: Omit<SavedPlaceDto, 'id'>) =>
      editingPlace
        ? travelApi.updatePlace(editingPlace.id, payload)
        : travelApi.createPlace(payload),
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['saved-places'] });
      toast.success(editingPlace ? 'Đã cập nhật địa điểm!' : 'Đã thêm địa điểm thường xuyên!');
      setPlaceModalOpen(false);
      setEditingPlace(null);
    },
  });

  const deletePlaceMutation = useMutation({
    mutationFn: travelApi.removePlace,
    onSuccess: () => {
      queryClient.invalidateQueries({ queryKey: ['saved-places'] });
      toast.info('Đã xóa địa điểm.');
      setDeletePlaceTarget(null);
    },
  });

  const prefsMutation = useMutation({
    mutationFn: notificationsApi.updatePreferences,
    onSuccess: (updated) => {
      setLocalPrefs(updated);
      queryClient.invalidateQueries({ queryKey: ['notification-prefs'] });
      toast.success('Đã lưu cài đặt thông báo!');
    },
  });

  function openNewPlaceModal() {
    setEditingPlace(null);
    setPlaceLabel('');
    setPlaceCategory('FAVORITE');
    setPlaceAddress('');
    setPlaceMode('MOTORBIKE');
    setPlaceBuffer('10');
    setPlaceModalOpen(true);
  }

  function openEditPlaceModal(p: SavedPlaceDto) {
    setEditingPlace(p);
    setPlaceLabel(p.label);
    setPlaceCategory(p.category);
    setPlaceAddress(p.address);
    setPlaceMode(p.defaultTransportMode);
    setPlaceBuffer(String(p.defaultBufferMinutes));
    setPlaceModalOpen(true);
  }

  async function requestBrowserPermission() {
    if (typeof window === 'undefined' || !('Notification' in window)) {
      setPermState('unsupported');
      toast.warning('Trình duyệt hiện tại không hỗ trợ thông báo đẩy.');
      return;
    }
    const result = await Notification.requestPermission();
    setPermState(result);
    if (result === 'granted') {
      toast.success('Đã cấp quyền thông báo đẩy trên thiết bị này!');
    } else if (result === 'denied') {
      toast.warning('Quyền thông báo đang bị từ chối. Xem hướng dẫn bật lại bên dưới.');
    }
  }

  function sendTestNotification() {
    if (permState === 'disabled' || !localPrefs?.inAppEnabled) {
      toast.warning('Thông báo đang tắt. Hãy bật lại để nhận thông báo thử.');
      return;
    }
    if (permState === 'granted' && typeof window !== 'undefined' && 'Notification' in window) {
      try {
        new Notification('GROUPSYNC — Thông báo thử', {
          body: 'Đến giờ chuẩn bị xuất phát! Bạn nên xuất phát lúc 06:25 để đến trường đúng giờ.',
          icon: '/icon.svg',
        });
      } catch {
        // Fallback sang toast nếu môi trường trình duyệt hạn chế Notification constructor.
      }
    }
    toast.info('Thông báo thử: "Bạn nên xuất phát lúc 06:25 để đến nơi đúng giờ."');
  }

  const effectivePermState: PermissionPreviewState =
    localPrefs && !localPrefs.webPushEnabled && !localPrefs.inAppEnabled ? 'disabled' : permState;

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="text-2xl font-bold tracking-tight">Hồ sơ &amp; Cài đặt</h1>
        <p className="mt-1 text-sm text-[var(--color-text-secondary)]">
          Quản lý hồ sơ cá nhân, địa điểm thường xuyên, thông báo thông minh và cài đặt ứng dụng PWA.
        </p>
      </div>

      <Tabs
        activeKey={tab}
        onChange={setTab}
        items={[
          { key: 'profile', label: 'Hồ sơ & Giao diện' },
          { key: 'places', label: `Địa điểm thường xuyên (${savedPlaces.length})` },
          { key: 'notifications', label: 'Thông báo & Push' },
          { key: 'pwa', label: 'Cài đặt ứng dụng (PWA)' },
        ]}
      />

      {tab === 'profile' && (
        <div className="space-y-6">
          <Card className="space-y-5">
            <div className="flex items-center gap-4">
              <Avatar name={fullName} size="lg" />
              <div>
                <h2 className="text-base font-semibold">{fullName}</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  {user?.email || 'user@groupsync.vn'}
                </p>
              </div>
            </div>

            <form
              onSubmit={(e) => {
                e.preventDefault();
                profileMutation.mutate();
              }}
              className="grid gap-4 sm:grid-cols-2"
            >
              <FormField label="Họ và tên" required>
                <Input value={fullName} onChange={(e) => setFullName(e.target.value)} />
              </FormField>
              <FormField label="Múi giờ hiển thị">
                <Select
                  value={timezone}
                  onChange={(e) => setTimezone(e.target.value)}
                  options={[
                    { value: 'Asia/Ho_Chi_Minh', label: 'Asia/Ho_Chi_Minh (GMT+7)' },
                    { value: 'UTC', label: 'UTC (GMT+0)' },
                  ]}
                />
              </FormField>
              <div className="flex justify-end sm:col-span-2">
                <Button type="submit" size="sm" loading={profileMutation.isPending}>
                  Lưu thay đổi
                </Button>
              </div>
            </form>
          </Card>

          <Card className="space-y-3">
            <div className="flex items-center justify-between">
              <div>
                <div className="text-sm font-semibold">Giao diện hiển thị (Light / Dark Mode)</div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Chọn giao diện sáng rõ ban ngày hoặc giao diện tối dịu mắt vào buổi tối.
                </p>
              </div>
              <Switch checked={mode === 'dark'} onChange={(v) => setMode(v ? 'dark' : 'light')} />
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <button
                type="button"
                onClick={() => setMode('light')}
                className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                  mode === 'light'
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]/50'
                    : 'border-[var(--color-border)] hover:bg-[var(--color-bg-elevated)]'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold">Chế độ Sáng (Light)</div>
                  <div className="text-[11px] text-[var(--color-text-secondary)]">
                    Nền #F8FAFC · Độ tương phản cao
                  </div>
                </div>
                <span className="h-6 w-10 rounded-md border border-slate-200 bg-white shadow-xs" />
              </button>

              <button
                type="button"
                onClick={() => setMode('dark')}
                className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                  mode === 'dark'
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]/50'
                    : 'border-[var(--color-border)] hover:bg-[var(--color-bg-elevated)]'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold">Chế độ Tối (Dark)</div>
                  <div className="text-[11px] text-[var(--color-text-secondary)]">
                    Nền Slate sâu · Dịu mắt ban đêm
                  </div>
                </div>
                <span className="h-6 w-10 rounded-md border border-slate-700 bg-slate-900 shadow-xs" />
              </button>
            </div>
          </Card>

          <Card className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Bảo mật &amp; Phản hồi</h2>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Cập nhật mật khẩu định kỳ hoặc gửi góp ý cải thiện trải nghiệm sản phẩm.
              </p>
            </div>
            <div className="flex flex-wrap gap-2">
              <Button variant="secondary" size="sm" onClick={() => setPwOpen(true)}>
                <KeyRound className="h-4 w-4" />
                Đổi mật khẩu
              </Button>
              <Button variant="secondary" size="sm" onClick={() => setFeedbackOpen(true)}>
                <MessageSquarePlus className="h-4 w-4" />
                Gửi phản hồi Pilot
              </Button>
            </div>
          </Card>
        </div>
      )}

      {tab === 'places' && (
        <div className="space-y-4">
          <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
            <div>
              <h2 className="text-base font-semibold">Địa điểm thường xuyên &amp; Di chuyển mặc định</h2>
              <p className="text-xs text-[var(--color-text-secondary)]">
                Lưu Nhà riêng, Trường học, Nơi làm việc và địa điểm yêu thích để tính giờ xuất phát nhanh hơn.
              </p>
            </div>
            <Button size="sm" onClick={openNewPlaceModal}>
              <Plus className="h-4 w-4" />
              Thêm địa điểm
            </Button>
          </div>

          {savedPlaces.length === 0 ? (
            <EmptyState
              title="Chưa có địa điểm thường xuyên nào"
              description="Thêm Nhà riêng hoặc Trường học để chọn nhanh điểm xuất phát khi tạo sự kiện."
            />
          ) : (
            <div className="grid gap-3 md:grid-cols-2">
              {savedPlaces.map((p) => (
                <Card key={p.id} className="flex flex-col justify-between gap-3">
                  <div className="space-y-1.5">
                    <div className="flex items-center justify-between gap-2">
                      <div className="flex items-center gap-2">
                        <MapPin className="h-4 w-4 text-[var(--color-primary)]" />
                        <span className="text-sm font-semibold">{p.label}</span>
                      </div>
                      <Badge tone="primary">{PLACE_CATEGORY_LABELS[p.category]}</Badge>
                    </div>
                    <p className="text-xs text-[var(--color-text-secondary)]">{p.address}</p>
                    <p className="text-[11px] text-[var(--color-text-muted)]">
                      Mặc định: {getTransportLabel(p.defaultTransportMode)} · Dự phòng{' '}
                      {p.defaultBufferMinutes} phút
                    </p>
                  </div>

                  <div className="flex justify-end gap-2 border-t border-[var(--color-border)] pt-2.5">
                    <Button size="sm" variant="secondary" onClick={() => openEditPlaceModal(p)}>
                      <Pencil className="h-3.5 w-3.5" />
                      Sửa
                    </Button>
                    <Button size="sm" variant="danger" onClick={() => setDeletePlaceTarget(p)}>
                      <Trash2 className="h-3.5 w-3.5" />
                      Xóa
                    </Button>
                  </div>
                </Card>
              ))}
            </div>
          )}
        </div>
      )}

      {tab === 'notifications' && localPrefs && (
        <div className="space-y-6">
          <Card className="space-y-4">
            <div className="flex flex-col justify-between gap-3 sm:flex-row sm:items-center">
              <div>
                <h2 className="text-base font-semibold">Trạng thái quyền thông báo trình duyệt</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Kiểm tra quyền Web Push hiện tại trên thiết bị hoặc xem trước các trạng thái phản hồi.
                </p>
              </div>
              <Select
                aria-label="Xem trạng thái quyền thông báo"
                value={effectivePermState}
                onChange={(e) => setPermState(e.target.value as PermissionPreviewState)}
                className="sm:w-56"
                options={[
                  { value: 'default', label: 'Trạng thái: Chưa cấp quyền' },
                  { value: 'granted', label: 'Trạng thái: Đã cấp quyền' },
                  { value: 'denied', label: 'Trạng thái: Đã từ chối' },
                  { value: 'unsupported', label: 'Trạng thái: Không hỗ trợ' },
                  { value: 'disabled', label: 'Trạng thái: Đang tắt' },
                ]}
              />
            </div>

            {effectivePermState === 'granted' && (
              <Alert tone="success">
                Đã cấp quyền thông báo đẩy trên trình duyệt này. Bạn có thể gửi thông báo thử bên dưới.
              </Alert>
            )}
            {effectivePermState === 'default' && (
              <Alert tone="info">
                <div className="flex flex-wrap items-center justify-between gap-2">
                  <span>Bạn chưa cấp quyền thông báo đẩy cho GROUPSYNC trên trình duyệt này.</span>
                  <Button size="sm" onClick={requestBrowserPermission}>
                    <Bell className="h-3.5 w-3.5" />
                    Cấp quyền thông báo
                  </Button>
                </div>
              </Alert>
            )}
            {effectivePermState === 'denied' && (
              <Alert tone="warning" title="Quyền thông báo đang bị chặn trên trình duyệt">
                <div className="mt-1 space-y-1 text-xs">
                  <p>
                    Hệ thống sẽ không tự ý hỏi lại để tránh làm phiền. Để bật lại, hãy làm theo 3 bước:
                  </p>
                  <ol className="list-decimal pl-4">
                    <li>Nhấn vào biểu tượng ổ khóa / cài đặt trang web cạnh thanh địa chỉ URL.</li>
                    <li>Tìm mục <strong>Thông báo (Notifications)</strong> và đổi sang <strong>Cho phép (Allow)</strong>.</li>
                    <li>Tải lại trang để kích hoạt thông báo đẩy.</li>
                  </ol>
                </div>
              </Alert>
            )}
            {effectivePermState === 'unsupported' && (
              <Alert tone="danger">
                Trình duyệt hoặc chế độ duyệt web hiện tại không hỗ trợ Web Push API. Bạn vẫn nhận
                được đầy đủ thông báo bên trong Trung tâm thông báo của GROUPSYNC.
              </Alert>
            )}
            {effectivePermState === 'disabled' && (
              <Alert tone="warning">
                Thông báo đang được tắt bởi người dùng. Bật lại công tắc bên dưới để tiếp tục nhận nhắc nhở.
              </Alert>
            )}
          </Card>

          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Tùy chọn kênh &amp; loại nhắc nhở</h2>
              <Button size="sm" variant="secondary" onClick={sendTestNotification}>
                <Send className="h-3.5 w-3.5" />
                Gửi thông báo thử
              </Button>
            </div>

            <div className="divide-y divide-[var(--color-border)]">
              {[
                {
                  key: 'inAppEnabled' as const,
                  title: 'Thông báo trong GROUPSYNC',
                  desc: 'Hiển thị chuông thông báo và danh sách trong Trung tâm thông báo.',
                },
                {
                  key: 'webPushEnabled' as const,
                  title: 'Thông báo đẩy về điện thoại và máy tính',
                  desc: 'Gửi Web Push Notification khi trình duyệt và thiết bị cho phép.',
                },
                {
                  key: 'personalReminder' as const,
                  title: 'Nhắc lịch cá nhân',
                  desc: 'Nhắc trước giờ bắt đầu các sự kiện trên lịch cá nhân.',
                },
                {
                  key: 'departureReminder' as const,
                  title: 'Nhắc giờ xuất phát thông minh',
                  desc: 'Nhắc chuẩn bị trước giờ nên rời đi dựa theo thời gian di chuyển & dự phòng.',
                },
                {
                  key: 'conflictAlert' as const,
                  title: 'Cảnh báo xung đột & thiếu thời gian di chuyển',
                  desc: 'Thông báo ngay khi phát hiện hai sự kiện không đủ thời gian chuyển tiếp.',
                },
                {
                  key: 'groupReminder' as const,
                  title: 'Nhắc lịch nhóm & bình chọn',
                  desc: 'Cập nhật khi có phiên bình chọn mới, chốt lịch hoặc thay đổi kế hoạch.',
                },
                {
                  key: 'checklistReminder' as const,
                  title: 'Nhắc công việc checklist',
                  desc: 'Nhắc các đầu việc được phân công sắp đến hạn.',
                },
              ].map((item) => (
                <div key={item.key} className="flex items-center justify-between gap-4 py-3 first:pt-0 last:pb-0">
                  <div>
                    <div className="text-sm font-medium">{item.title}</div>
                    <p className="text-xs text-[var(--color-text-secondary)]">{item.desc}</p>
                  </div>
                  <Switch
                    checked={Boolean(localPrefs[item.key])}
                    onChange={(val) =>
                      prefsMutation.mutate({ ...localPrefs, [item.key]: val })
                    }
                  />
                </div>
              ))}
            </div>

            <div className="grid gap-4 border-t border-[var(--color-border)] pt-4 sm:grid-cols-2">
              <FormField label="Thời gian nhắc sự kiện mặc định">
                <Select
                  value={String(localPrefs.defaultReminderMinutes)}
                  onChange={(e) =>
                    prefsMutation.mutate({
                      ...localPrefs,
                      defaultReminderMinutes: Number(e.target.value),
                    })
                  }
                  options={[
                    { value: '5', label: 'Trước 5 phút' },
                    { value: '10', label: 'Trước 10 phút' },
                    { value: '15', label: 'Trước 15 phút' },
                    { value: '30', label: 'Trước 30 phút' },
                    { value: '60', label: 'Trước 1 giờ' },
                  ]}
                />
              </FormField>

              <FormField label="Nhắc chuẩn bị trước giờ xuất phát mặc định">
                <Select
                  value={String(localPrefs.defaultPrepReminderMinutes)}
                  onChange={(e) =>
                    prefsMutation.mutate({
                      ...localPrefs,
                      defaultPrepReminderMinutes: Number(e.target.value),
                    })
                  }
                  options={[
                    { value: '5', label: 'Trước 5 phút' },
                    { value: '10', label: 'Trước 10 phút' },
                    { value: '15', label: 'Trước 15 phút' },
                    { value: '30', label: 'Trước 30 phút' },
                  ]}
                />
              </FormField>
            </div>
          </Card>

          <Card>
            <WebPushPreviewPanel />
          </Card>
        </div>
      )}

      {tab === 'pwa' && (
        <div className="space-y-6">
          <Card className="flex flex-col justify-between gap-4 sm:flex-row sm:items-center">
            <div className="flex items-center gap-3.5">
              <img src="/icon.svg" alt="GROUPSYNC PWA" className="h-14 w-14 rounded-2xl shadow-sm" />
              <div>
                <div className="flex items-center gap-2">
                  <h2 className="text-base font-bold">Cài đặt GROUPSYNC (PWA)</h2>
                  <Badge
                    tone={
                      pwa.status === 'installed'
                        ? 'success'
                        : pwa.status === 'ready'
                          ? 'primary'
                          : 'neutral'
                    }
                  >
                    {pwa.status === 'installed'
                      ? 'Đã cài đặt'
                      : pwa.status === 'ready'
                        ? 'Sẵn sàng cài đặt'
                        : 'Cài thủ công qua trình duyệt'}
                  </Badge>
                </div>
                <p className="mt-1 text-xs text-[var(--color-text-secondary)]">
                  Thêm GROUPSYNC lên màn hình chính điện thoại hoặc máy tính như một ứng dụng độc lập.
                </p>
              </div>
            </div>

            <div className="flex flex-wrap gap-2">
              <Button size="sm" onClick={() => setPwaModalOpen(true)}>
                <Download className="h-4 w-4" />
                Cài đặt GROUPSYNC
              </Button>
            </div>
          </Card>

          <div className="grid gap-4 md:grid-cols-2">
            <Card className="space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <Smartphone className="h-4 w-4 text-[var(--color-primary)]" />
                Cài đặt trên Android (Chrome)
              </div>
              <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                <li>Mở GROUPSYNC trên trình duyệt Google Chrome.</li>
                <li>Nhấn nút <strong>Cài đặt GROUPSYNC</strong> hoặc chọn biểu tượng <strong>⋮ → Thêm vào màn hình chính</strong>.</li>
                <li>Biểu tượng GROUPSYNC xuất hiện trên màn hình chính và mở ở chế độ toàn màn hình.</li>
              </ol>
            </Card>

            <Card className="space-y-2.5">
              <div className="flex items-center gap-2 font-semibold text-sm">
                <CheckCircle2 className="h-4 w-4 text-[var(--color-primary)]" />
                Thêm vào màn hình chính trên iPhone (Safari)
              </div>
              <ol className="list-decimal space-y-1 pl-5 text-xs leading-relaxed text-[var(--color-text-secondary)]">
                <li>Mở GROUPSYNC bằng <strong>Safari</strong> trên iOS 16.4 trở lên.</li>
                <li>Nhấn biểu tượng <strong>Chia sẻ (Share)</strong> ở thanh dưới cùng.</li>
                <li>Chọn <strong>Thêm vào MH chính (Add to Home Screen)</strong> → <strong>Thêm</strong>.</li>
              </ol>
            </Card>
          </div>

          <Card className="space-y-3">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div>
                <h3 className="text-sm font-semibold">Trạng thái mất kết nối (Offline State)</h3>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Khi mất mạng, GROUPSYNC hiển thị cảnh báo rõ ràng và không giả định dữ liệu đã được đồng bộ.
                </p>
              </div>
              <Switch
                checked={previewOffline}
                onChange={setPreviewOffline}
                label="Xem thử cảnh báo mất mạng"
              />
            </div>

            {previewOffline && (
              <Alert tone="warning" title="Đang ngoại tuyến — Dữ liệu chưa được đồng bộ">
                <div className="flex items-center gap-2 text-xs">
                  <WifiOff className="h-4 w-4 shrink-0" />
                  <span>
                    Không có kết nối Internet. Vui lòng kết nối lại mạng trước khi tạo hoặc chỉnh sửa
                    lịch trình để đảm bảo đồng bộ chính xác với máy chủ.
                  </span>
                </div>
              </Alert>
            )}
          </Card>

          <Alert tone="info">
            <div className="flex items-center gap-2 text-xs">
              <ShieldAlert className="h-4 w-4 shrink-0" />
              <span>
                Chế độ PWA không yêu cầu xây dựng app native riêng trên App Store hay Google Play;
                mọi cập nhật giao diện được đồng bộ tự động qua web.
              </span>
            </div>
          </Alert>
        </div>
      )}

      <Modal
        open={placeModalOpen}
        onClose={() => setPlaceModalOpen(false)}
        title={editingPlace ? 'Chỉnh sửa địa điểm thường xuyên' : 'Thêm địa điểm thường xuyên'}
        size="sm"
      >
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (!placeLabel.trim() || !placeAddress.trim()) {
              toast.warning('Vui lòng nhập đầy đủ tên gọi và địa chỉ.');
              return;
            }
            savePlaceMutation.mutate({
              label: placeLabel.trim(),
              category: placeCategory,
              address: placeAddress.trim(),
              defaultTransportMode: placeMode,
              defaultBufferMinutes: Number(placeBuffer) || 10,
            });
          }}
          className="space-y-4"
        >
          <FormField label="Tên gợi nhớ" required>
            <Input
              value={placeLabel}
              onChange={(e) => setPlaceLabel(e.target.value)}
              placeholder="Ví dụ: Nhà riêng, Trường học..."
            />
          </FormField>

          <FormField label="Nhóm địa điểm">
            <Select
              value={placeCategory}
              onChange={(e) => setPlaceCategory(e.target.value as SavedPlaceCategory)}
              options={[
                { value: 'HOME', label: 'Nhà riêng' },
                { value: 'SCHOOL', label: 'Trường học' },
                { value: 'WORK', label: 'Nơi làm việc' },
                { value: 'FAVORITE', label: 'Địa điểm yêu thích' },
              ]}
            />
          </FormField>

          <FormField label="Địa chỉ chi tiết" required>
            <Input
              value={placeAddress}
              onChange={(e) => setPlaceAddress(e.target.value)}
              placeholder="Số nhà, đường, quận/huyện..."
            />
          </FormField>

          <div className="grid grid-cols-2 gap-3">
            <FormField label="Phương tiện mặc định">
              <Select
                value={placeMode}
                onChange={(e) => setPlaceMode(e.target.value as TransportMode)}
                options={TRANSPORT_OPTIONS}
              />
            </FormField>
            <FormField label="Dự phòng mặc định (phút)">
              <Input
                type="number"
                min={0}
                max={60}
                value={placeBuffer}
                onChange={(e) => setPlaceBuffer(e.target.value)}
              />
            </FormField>
          </div>

          <div className="flex justify-end gap-2 pt-2">
            <Button type="button" variant="secondary" onClick={() => setPlaceModalOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={savePlaceMutation.isPending}>
              {editingPlace ? 'Cập nhật' : 'Lưu địa điểm'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletePlaceTarget)}
        title="Xóa địa điểm thường xuyên"
        description={`Bạn có chắc chắn muốn xóa "${deletePlaceTarget?.label}" khỏi danh sách địa điểm đã lưu?`}
        confirmLabel="Xóa địa điểm"
        danger
        loading={deletePlaceMutation.isPending}
        onCancel={() => setDeletePlaceTarget(null)}
        onConfirm={() => deletePlaceTarget && deletePlaceMutation.mutate(deletePlaceTarget.id)}
      />

      <Modal open={pwOpen} onClose={() => setPwOpen(false)} title="Đổi mật khẩu" size="sm">
        <form
          onSubmit={(e) => {
            e.preventDefault();
            if (newPassword.length < 8) {
              toast.warning('Mật khẩu mới cần tối thiểu 8 ký tự.');
              return;
            }
            pwMutation.mutate();
          }}
          className="space-y-4"
        >
          <FormField label="Mật khẩu hiện tại" required>
            <Input
              type="password"
              value={currentPassword}
              onChange={(e) => setCurrentPassword(e.target.value)}
            />
          </FormField>
          <FormField label="Mật khẩu mới" required>
            <Input
              type="password"
              value={newPassword}
              onChange={(e) => setNewPassword(e.target.value)}
              placeholder="Tối thiểu 8 ký tự"
            />
          </FormField>
          <div className="flex justify-end gap-2">
            <Button type="button" variant="secondary" onClick={() => setPwOpen(false)}>
              Hủy
            </Button>
            <Button type="submit" loading={pwMutation.isPending}>
              Cập nhật mật khẩu
            </Button>
          </div>
        </form>
      </Modal>

      <PilotFeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <PwaInstallModal open={pwaModalOpen} onClose={() => setPwaModalOpen(false)} />
    </div>
  );
}
