import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  CheckCircle2,
  Download,
  Eye,
  EyeOff,
  KeyRound,
  MapPin,
  MessageSquarePlus,
  Pencil,
  Plus,
  ShieldAlert,
  Smartphone,
  Trash2,
  WifiOff,
} from 'lucide-react';
import { useEffect, useRef, useState, type FormEvent } from 'react';
import { env } from '@/app/env';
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
  ModalCancelButton,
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
import { useThemeStore, type ThemeMode } from '@/stores/themeStore';
import type { NormalizedApiError } from '@/types/api';
import type { SavedPlaceCategory, SavedPlaceDto, TransportMode } from '@/types/travel';

const themePreferences = { light: 'LIGHT', dark: 'DARK', system: 'SYSTEM' } as const;
const themeModes = { LIGHT: 'light', DARK: 'dark', SYSTEM: 'system' } as const;

function browserPermission() {
  if (!('Notification' in window)) return 'Trình duyệt không hỗ trợ thông báo.';
  const labels = { granted: 'Đã cấp quyền', denied: 'Đã chặn', default: 'Chưa cấp quyền' };
  return labels[Notification.permission];
}

export function SettingsPage() {
  const user = useAuthStore((state) => state.user);
  const { mode, setMode, applyProfileMode } = useThemeStore();
  const pwa = usePwaInstall();
  const toast = useToast();
  const queryClient = useQueryClient();

  const [tab, setTab] = useState('profile');

  const [fullNameDraft, setFullNameDraft] = useState<string | null>(null);
  const [profileNameError, setProfileNameError] = useState('');
  const [timezoneDraft, setTimezoneDraft] = useState<string | null>(null);
  const [pwOpen, setPwOpen] = useState(false);
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmNewPassword, setConfirmNewPassword] = useState('');
  const [showCurrentPassword, setShowCurrentPassword] = useState(false);
  const [showNewPassword, setShowNewPassword] = useState(false);
  const [showConfirmPassword, setShowConfirmPassword] = useState(false);
  const [currentPasswordError, setCurrentPasswordError] = useState('');
  const [newPasswordError, setNewPasswordError] = useState('');
  const [confirmNewPasswordError, setConfirmNewPasswordError] = useState('');
  const [passwordFormError, setPasswordFormError] = useState('');
  const [feedbackOpen, setFeedbackOpen] = useState(false);

  const pwSubmittingRef = useRef(false);

  function focusFieldById(id: string) {
    const element = document.getElementById(id);
    if (element instanceof HTMLElement) element.focus();
  }

  const [placeModalOpen, setPlaceModalOpen] = useState(false);
  const [editingPlace, setEditingPlace] = useState<SavedPlaceDto | null>(null);
  const [placeLabel, setPlaceLabel] = useState('');
  const [placeCategory, setPlaceCategory] = useState<SavedPlaceCategory>('FAVORITE');
  const [placeAddress, setPlaceAddress] = useState('');
  const [placeMode, setPlaceMode] = useState<TransportMode>('MOTORBIKE');
  const [placeBuffer, setPlaceBuffer] = useState('10');
  const [deletePlaceTarget, setDeletePlaceTarget] = useState<SavedPlaceDto | null>(null);

  const preview = env.apiMode === 'mock';
  const [permission, setPermission] = useState(browserPermission);
  const [pwaModalOpen, setPwaModalOpen] = useState(false);
  const [offline, setOffline] = useState(!navigator.onLine);
  useEffect(() => {
    function update() {
      setOffline(!navigator.onLine);
      setPermission(browserPermission());
    }
    window.addEventListener('focus', update);
    window.addEventListener('online', update);
    window.addEventListener('offline', update);
    return () => {
      window.removeEventListener('focus', update);
      window.removeEventListener('online', update);
      window.removeEventListener('offline', update);
    };
  }, []);

  const profileKey = ['user-profile', user?.id];
  const profileQuery = useQuery({
    queryKey: profileKey,
    queryFn: authApi.me,
    enabled: Boolean(user) && tab === 'profile',
  });
  const profile = profileQuery.data ?? user;
  const fullName = fullNameDraft ?? profile?.fullName ?? '';
  const timezone = timezoneDraft ?? profile?.timezone ?? 'Asia/Ho_Chi_Minh';

  useEffect(() => {
    const preference = profileQuery.data?.themePreference;
    if (preference) applyProfileMode(themeModes[preference]);
  }, [profileQuery.data?.themePreference, applyProfileMode]);

  const { data: savedPlaces = [], isError: placesError, isPending: placesLoading } = useQuery({
    queryKey: ['saved-places'],
    queryFn: travelApi.listPlaces,
    enabled: preview,
  });

  const { data: prefs, isError: prefsError } = useQuery({
    queryKey: ['notification-prefs'],
    queryFn: notificationsApi.getPreferences,
    enabled: preview,
  });

  const [localPrefs, setLocalPrefs] = useState(prefs);
  useEffect(() => {
    if (prefs) setLocalPrefs(prefs);
  }, [prefs]);

  const profileMutation = useMutation({
    mutationFn: authApi.updateProfile,
    onSuccess: (updated) => {
      const session = useAuthStore.getState();
      if (session.user?.id !== updated.id || !session.accessToken) return;
      queryClient.setQueryData(profileKey, updated);
      session.updateSession(updated, session.accessToken);
      setFullNameDraft(null);
      setTimezoneDraft(null);
      toast.success('Đã cập nhật thông tin hồ sơ!');
    },
  });

  const pwMutation = useMutation<void, NormalizedApiError, { currentPassword: string; newPassword: string }>({
    mutationFn: authApi.changePassword,
    onSuccess: () => {
      toast.success('Đã đổi mật khẩu thành công!');
      closePasswordForm();
    },
    onError: (error) => {
      const currentErr = error.fieldErrors?.find((item) => item.field === 'currentPassword')?.message;
      const nextErr = error.fieldErrors?.find((item) => item.field === 'newPassword')?.message;
      if (currentErr) {
        setCurrentPasswordError(currentErr);
        focusFieldById('settings-current-password');
      }
      if (nextErr) {
        setNewPasswordError(nextErr);
        if (!currentErr) focusFieldById('settings-new-password');
      }
      if (!currentErr && !nextErr) {
        setPasswordFormError(error.message || 'Không thể đổi mật khẩu lúc này.');
      }
    },
    onSettled: () => {
      pwSubmittingRef.current = false;
    },
  });

  function chooseTheme(nextMode: ThemeMode) {
    setMode(nextMode);
  }

  function saveProfile(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (profileMutation.isPending) return;
    const name = fullName.trim();
    if (name.length < 2 || name.length > 120) {
      setProfileNameError('Vui lòng nhập họ và tên từ 2 đến 120 ký tự.');
      focusFieldById('settings-fullname');
      return;
    }
    setProfileNameError('');
    profileMutation.mutate({ fullName: name, timezone, themePreference: themePreferences[mode] });
  }

  function submitPassword(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (pwSubmittingRef.current || pwMutation.isPending) return;
    pwMutation.reset();
    setPasswordFormError('');

    let nextCurrentErr = '';
    let nextNewErr = '';
    let nextConfirmErr = '';

    if (!currentPassword.trim()) {
      nextCurrentErr = 'Vui lòng nhập mật khẩu hiện tại.';
    } else if (currentPassword.length > 128) {
      nextCurrentErr = 'Mật khẩu hiện tại tối đa 128 ký tự.';
    }

    if (!newPassword.trim()) {
      nextNewErr = 'Vui lòng nhập mật khẩu mới.';
    } else if (newPassword.length < 8 || new TextEncoder().encode(newPassword).length > 72) {
      nextNewErr = 'Mật khẩu mới cần ít nhất 8 ký tự và tối đa 72 byte UTF-8.';
    } else if (newPassword === currentPassword) {
      nextNewErr = 'Mật khẩu mới phải khác mật khẩu hiện tại.';
    }

    if (!confirmNewPassword) {
      nextConfirmErr = 'Vui lòng xác nhận mật khẩu mới.';
    } else if (confirmNewPassword !== newPassword) {
      nextConfirmErr = 'Mật khẩu xác nhận không khớp.';
    }

    setCurrentPasswordError(nextCurrentErr);
    setNewPasswordError(nextNewErr);
    setConfirmNewPasswordError(nextConfirmErr);

    if (nextCurrentErr) {
      focusFieldById('settings-current-password');
      return;
    }
    if (nextNewErr) {
      focusFieldById('settings-new-password');
      return;
    }
    if (nextConfirmErr) {
      focusFieldById('settings-confirm-password');
      return;
    }

    pwSubmittingRef.current = true;
    pwMutation.mutate({ currentPassword, newPassword });
  }

  function closePasswordForm() {
    pwSubmittingRef.current = false;
    setPwOpen(false);
    setCurrentPassword('');
    setNewPassword('');
    setConfirmNewPassword('');
    setShowCurrentPassword(false);
    setShowNewPassword(false);
    setShowConfirmPassword(false);
    setCurrentPasswordError('');
    setNewPasswordError('');
    setConfirmNewPasswordError('');
    setPasswordFormError('');
    pwMutation.reset();
  }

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
      toast.info('Đã cập nhật tùy chọn mô phỏng trên môi trường phát triển.');
    },
    onError: () => toast.error('Không thể lưu tùy chọn thông báo.'),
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

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <div>
        <h1 className="gs-page-title">Hồ sơ &amp; Cài đặt</h1>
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
              <Avatar name={profile?.fullName ?? ''} size="lg" />
              <div>
                <h2 className="text-base font-semibold">{profile?.fullName}</h2>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  {profile?.email}
                </p>
              </div>
            </div>

            <form
              onSubmit={saveProfile}
              noValidate
              className="grid gap-4 sm:grid-cols-2"
            >
              <FormField label="Họ và tên" htmlFor="settings-fullname" required error={profileNameError}>
                <Input
                  id="settings-fullname"
                  aria-label="Họ và tên"
                  hasError={Boolean(profileNameError)}
                  aria-describedby={profileNameError ? 'settings-fullname-description' : undefined}
                  maxLength={120}
                  value={fullName}
                  onChange={(e) => {
                    setFullNameDraft(e.target.value);
                    if (profileNameError) setProfileNameError('');
                    if (profileMutation.isError) profileMutation.reset();
                  }}
                  disabled={profileMutation.isPending}
                />
              </FormField>
              <FormField label="Múi giờ hiển thị">
                <Select
                  value={timezone}
                  aria-label="Múi giờ hiển thị"
                  onChange={(e) => setTimezoneDraft(e.target.value)}
                  disabled={profileMutation.isPending}
                  options={[
                    { value: 'Asia/Ho_Chi_Minh', label: 'Asia/Ho_Chi_Minh (GMT+7)' },
                    { value: 'UTC', label: 'UTC (GMT+0)' },
                  ]}
                />
              </FormField>
              {(profileQuery.isError || profileMutation.isError) && (
                <div className="sm:col-span-2">
                  <Alert variant="danger">
                    {profileMutation.error?.message ?? 'Không thể tải hồ sơ. Vui lòng thử lại.'}
                  </Alert>
                </div>
              )}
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
                <div className="text-sm font-semibold">Giao diện hiển thị</div>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  Chọn giao diện sáng hoặc tối. Nhấn Lưu thay đổi để lưu cho tài khoản.
                </p>
              </div>
              <Switch checked={mode === 'dark'} onChange={(enabled) => chooseTheme(enabled ? 'dark' : 'light')} />
            </div>

            <div className="grid gap-3 pt-1 sm:grid-cols-2">
              <button
                type="button"
                aria-pressed={mode === 'light'}
                onClick={() => chooseTheme('light')}
                className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                  mode === 'light'
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]/50'
                    : 'border-[var(--color-border)] hover:bg-[var(--color-bg-elevated)]'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold">Giao diện sáng</div>
                  <div className="text-[11px] text-[var(--color-text-secondary)]">
                    Nền #F8FAFC · Độ tương phản cao
                  </div>
                </div>
                <span className="h-6 w-10 rounded-md border border-slate-200 bg-white shadow-xs" />
              </button>

              <button
                type="button"
                aria-pressed={mode === 'dark'}
                onClick={() => chooseTheme('dark')}
                className={`flex items-center justify-between rounded-xl border p-3 text-left transition ${
                  mode === 'dark'
                    ? 'border-[var(--color-primary)] bg-[var(--color-primary-soft)]/50'
                    : 'border-[var(--color-border)] hover:bg-[var(--color-bg-elevated)]'
                }`}
              >
                <div>
                  <div className="text-xs font-semibold">Giao diện tối</div>
                  <div className="text-[11px] text-[var(--color-text-secondary)]">
                    Nền xám than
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

      {tab === 'places' && (!preview ? <Alert tone="info">Chưa hỗ trợ lưu địa điểm thường xuyên.</Alert>
        : placesError ? <Alert tone="danger">Không thể tải địa điểm.</Alert>
        : placesLoading ? <p>Đang tải địa điểm…</p> : (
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
      ))}

      {tab === 'notifications' && (
        <Card className="space-y-3">
          <h2 className="font-semibold">Quyền thông báo của trình duyệt</h2>
          <p>{permission}</p>
          <p>Bạn có thể đặt lời nhắc trong từng sự kiện. Web Push và tùy chọn chung chưa khả dụng.</p>
          {prefsError && <Alert tone="danger">Không thể tải tùy chọn thông báo.</Alert>}
        </Card>
      )}

      {tab === 'notifications' && preview && localPrefs && (
        <div className="space-y-6">
          <Card className="space-y-4">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <h2 className="text-base font-semibold">Tùy chọn kênh &amp; loại nhắc nhở</h2>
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
                <h3 className="text-sm font-semibold">Kết nối mạng</h3>
                <p className="text-xs text-[var(--color-text-secondary)]">
                  {offline ? "Trình duyệt đang ngoại tuyến." : "Trình duyệt có kết nối mạng. Cần kết nối máy chủ để lưu thay đổi."}
                </p>
              </div>
            </div>

            {offline && (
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
                Chưa hỗ trợ mở lịch ngoại tuyến hoặc nhận thông báo khi đóng ứng dụng.
              </span>
            </div>
          </Alert>
        </div>
      )}

      <Modal
        open={placeModalOpen}
        onClose={() => setPlaceModalOpen(false)}
        formValues={[placeLabel, placeCategory, placeAddress, placeMode, placeBuffer]}
        preventClose={savePlaceMutation.isPending}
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

          {savePlaceMutation.error && <Alert tone="danger">{savePlaceMutation.error.message}</Alert>}
          <div className="flex justify-end gap-2 pt-2">
            <ModalCancelButton />
            <Button type="submit" loading={savePlaceMutation.isPending}>
              {editingPlace ? 'Cập nhật' : 'Lưu địa điểm'}
            </Button>
          </div>
        </form>
      </Modal>

      <ConfirmDialog
        open={Boolean(deletePlaceTarget)}
        title={`Xóa địa điểm “${deletePlaceTarget?.label ?? ''}”?`}
        description="Địa điểm sẽ bị xóa khỏi danh sách địa điểm thường xuyên của bạn."
        confirmLabel="Xóa địa điểm"
        danger
        onCancel={() => setDeletePlaceTarget(null)}
        onConfirm={async () => { if (deletePlaceTarget) await deletePlaceMutation.mutateAsync(deletePlaceTarget.id); }}
      />

      <Modal
        open={pwOpen}
        onClose={closePasswordForm}
        title="Đổi mật khẩu"
        size="sm"
        preventClose={pwMutation.isPending}
        formValues={[currentPassword, newPassword, confirmNewPassword]}
        footer={
          <>
            <ModalCancelButton />
            <Button type="submit" form="change-password" loading={pwMutation.isPending}>Đổi mật khẩu</Button>
          </>
        }
      >
        <form
          id="change-password"
          onSubmit={submitPassword}
          noValidate
          className="space-y-4"
        >
          <p className="text-sm text-[var(--color-text-secondary)]">Nhập mật khẩu hiện tại để xác nhận. Dùng mật khẩu mới cho lần đăng nhập tiếp theo.</p>
          {passwordFormError && <Alert tone="danger">{passwordFormError}</Alert>}
          <FormField
            label="Mật khẩu hiện tại"
            htmlFor="settings-current-password"
            required
            error={currentPasswordError}
          >
            <div className="relative">
              <Input
                id="settings-current-password"
                type={showCurrentPassword ? 'text' : 'password'}
                aria-label="Mật khẩu hiện tại"
                hasError={Boolean(currentPasswordError)}
                aria-describedby={currentPasswordError ? 'settings-current-password-description' : undefined}
                autoComplete="current-password"
                className="pr-10"
                value={currentPassword}
                onChange={(e) => {
                  setCurrentPassword(e.target.value);
                  if (currentPasswordError) setCurrentPasswordError('');
                  if (passwordFormError) setPasswordFormError('');
                  if (pwMutation.isError) pwMutation.reset();
                }}
              />
              <button
                type="button"
                onClick={() => setShowCurrentPassword((visible) => !visible)}
                aria-label={showCurrentPassword ? 'Ẩn mật khẩu hiện tại' : 'Hiện mật khẩu hiện tại'}
                aria-controls="settings-current-password"
                className="absolute right-2.5 top-2 rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              >
                {showCurrentPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </FormField>
          <FormField
            label="Mật khẩu mới"
            htmlFor="settings-new-password"
            required
            error={newPasswordError}
          >
            <div className="relative">
              <Input
                id="settings-new-password"
                type={showNewPassword ? 'text' : 'password'}
                aria-label="Mật khẩu mới"
                hasError={Boolean(newPasswordError)}
                aria-describedby={newPasswordError ? 'settings-new-password-description' : undefined}
                autoComplete="new-password"
                className="pr-10"
                value={newPassword}
                onChange={(e) => {
                  setNewPassword(e.target.value);
                  if (newPasswordError) setNewPasswordError('');
                  if (passwordFormError) setPasswordFormError('');
                  if (pwMutation.isError) pwMutation.reset();
                }}
                placeholder="Tối thiểu 8 ký tự"
              />
              <button
                type="button"
                onClick={() => setShowNewPassword((visible) => !visible)}
                aria-label={showNewPassword ? 'Ẩn mật khẩu mới' : 'Hiện mật khẩu mới'}
                aria-controls="settings-new-password"
                className="absolute right-2.5 top-2 rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              >
                {showNewPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </FormField>
          <FormField
            label="Xác nhận mật khẩu mới"
            htmlFor="settings-confirm-password"
            required
            error={confirmNewPasswordError}
          >
            <div className="relative">
              <Input
                id="settings-confirm-password"
                type={showConfirmPassword ? 'text' : 'password'}
                aria-label="Xác nhận mật khẩu mới"
                hasError={Boolean(confirmNewPasswordError)}
                aria-describedby={confirmNewPasswordError ? 'settings-confirm-password-description' : undefined}
                autoComplete="new-password"
                className="pr-10"
                value={confirmNewPassword}
                onChange={(e) => {
                  setConfirmNewPassword(e.target.value);
                  if (confirmNewPasswordError) setConfirmNewPasswordError('');
                  if (passwordFormError) setPasswordFormError('');
                  if (pwMutation.isError) pwMutation.reset();
                }}
                placeholder="Nhập lại mật khẩu mới"
              />
              <button
                type="button"
                onClick={() => setShowConfirmPassword((visible) => !visible)}
                aria-label={showConfirmPassword ? 'Ẩn mật khẩu xác nhận' : 'Hiện mật khẩu xác nhận'}
                aria-controls="settings-confirm-password"
                className="absolute right-2.5 top-2 rounded p-1 text-[var(--color-text-muted)] hover:text-[var(--color-text-primary)]"
              >
                {showConfirmPassword ? <EyeOff className="h-4 w-4" /> : <Eye className="h-4 w-4" />}
              </button>
            </div>
          </FormField>
        </form>
      </Modal>

      <PilotFeedbackModal open={feedbackOpen} onClose={() => setFeedbackOpen(false)} />
      <PwaInstallModal open={pwaModalOpen} onClose={() => setPwaModalOpen(false)} />
    </div>
  );
}
