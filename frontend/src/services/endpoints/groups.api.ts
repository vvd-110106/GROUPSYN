import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type {
  AvailabilitySlotDto,
  GroupAvailabilityDto,
  GroupDto,
  GroupInviteDto,
  GroupInvitePreviewDto,
  GroupJoinDto,
  PollDto,
  PollDraftDto,
  PollInviteDto,
  GuestPollDto,
} from '@/types/group';

export const groupsApi = {
  async list(search?: string): Promise<GroupDto[]> {
    const res = await apiClient.get<ApiResponse<GroupDto[]>>('/groups', { params: { search } });
    return res.data.data;
  },
  async detail(groupId: number): Promise<GroupDto> {
    const res = await apiClient.get<ApiResponse<GroupDto>>(`/groups/${groupId}`);
    return res.data.data;
  },
  async create(payload: { name: string; description?: string }): Promise<GroupDto> {
    const res = await apiClient.post<ApiResponse<GroupDto>>('/groups', payload);
    return res.data.data;
  },
  async update(groupId: number, payload: { name: string; description: string }): Promise<GroupDto> {
    const res = await apiClient.put<ApiResponse<GroupDto>>(`/groups/${groupId}`, payload);
    return res.data.data;
  },
  async remove(groupId: number): Promise<void> {
    await apiClient.delete(`/groups/${groupId}`);
  },
  async leave(groupId: number): Promise<void> {
    await apiClient.post(`/groups/${groupId}/leave`);
  },
  async removeMember(groupId: number, userId: number): Promise<void> {
    await apiClient.delete(`/groups/${groupId}/members/${userId}`);
  },
  async commonSlots(groupId: number, date: string, signal?: AbortSignal): Promise<GroupAvailabilityDto> {
    const res = await apiClient.get<ApiResponse<GroupAvailabilityDto>>(`/groups/${groupId}/common-slots`, {
      params: { date }, signal,
    });
    return res.data.data;
  },
  async saveAvailability(groupId: number, date: string, slots: AvailabilitySlotDto[]): Promise<GroupAvailabilityDto> {
    const res = await apiClient.put<ApiResponse<GroupAvailabilityDto>>(`/groups/${groupId}/availability`, { date, slots });
    return res.data.data;
  },
  async listInvites(groupId: number): Promise<GroupInviteDto[]> {
    const res = await apiClient.get<ApiResponse<GroupInviteDto[]>>(`/groups/${groupId}/invites`);
    return res.data.data;
  },
  async createInvite(
    groupId: number,
    payload: { inviteType: GroupInviteDto['inviteType']; expiresAt: string; maxUses?: number },
  ): Promise<GroupInviteDto> {
    const res = await apiClient.post<ApiResponse<GroupInviteDto>>(
      `/groups/${groupId}/invites`,
      payload,
    );
    const invite = res.data.data;
    return {
      ...invite,
      inviteUrl: invite.inviteUrl ? new URL(invite.inviteUrl, window.location.origin).href : undefined,
    };
  },
  async revokeInvite(groupId: number, inviteId: number): Promise<void> {
    await apiClient.delete(`/groups/${groupId}/invites/${inviteId}`);
  },
  async previewInvite(token: string): Promise<GroupInvitePreviewDto> {
    const res = await apiClient.get<ApiResponse<GroupInvitePreviewDto>>(`/public/invites/${encodeURIComponent(token)}`);
    return res.data.data;
  },
  async acceptInvite(token: string): Promise<GroupJoinDto> {
    const res = await apiClient.post<ApiResponse<GroupJoinDto>>(`/public/invites/${encodeURIComponent(token)}/accept`);
    return res.data.data;
  },
  async listPolls(groupId: number): Promise<PollDto[]> {
    const res = await apiClient.get<ApiResponse<PollDto[]>>(`/groups/${groupId}/polls`);
    return res.data.data;
  },
  async createPoll(groupId: number, payload: PollDraftDto): Promise<PollDto> {
    const res = await apiClient.post<ApiResponse<PollDto>>(`/groups/${groupId}/polls`, payload);
    return res.data.data;
  },
  async vote(pollId: number, optionIds: number[], invite?: string): Promise<PollDto> {
    const res = await apiClient.put<ApiResponse<PollDto>>(`/polls/${pollId}/votes`, { optionIds },
      invite ? { headers: { 'X-Guest-Token': invite } } : undefined);
    return res.data.data;
  },
  async finalizePoll(pollId: number, winningOptionId: number): Promise<PollDto> {
    const res = await apiClient.post<ApiResponse<PollDto>>(`/polls/${pollId}/finalize`, {
      winningOptionId,
    });
    return res.data.data;
  },
  async cancelPoll(pollId: number): Promise<PollDto> {
    const res = await apiClient.post<ApiResponse<PollDto>>(`/polls/${pollId}/cancel`);
    return res.data.data;
  },
  async listPollInvites(pollId: number): Promise<PollInviteDto[]> {
    const res = await apiClient.get<ApiResponse<PollInviteDto[]>>(`/polls/${pollId}/invites`);
    return res.data.data;
  },
  async createPollInvite(pollId: number, expiresAt: string): Promise<PollInviteDto> {
    const res = await apiClient.post<ApiResponse<PollInviteDto>>(`/polls/${pollId}/invites`, { expiresAt });
    return res.data.data;
  },
  async guestPoll(pollId: number, token: string): Promise<GuestPollDto> {
    const res = await apiClient.get<ApiResponse<GuestPollDto>>(`/public/polls/${pollId}`, {
      headers: { 'X-Guest-Token': token },
    });
    return res.data.data;
  },
  async startGuestPoll(pollId: number, token: string, displayName: string): Promise<GuestPollDto> {
    const res = await apiClient.post<ApiResponse<GuestPollDto>>(`/public/polls/${pollId}/session`, { displayName }, {
      headers: { 'X-Guest-Token': token },
    });
    return res.data.data;
  },
};
