import { apiClient } from '@/services/apiClient';
import type { ApiResponse } from '@/types/api';
import type { CommonSlotDto, GroupDto, GroupInviteDto, PollDto } from '@/types/group';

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
  async commonSlots(groupId: number): Promise<CommonSlotDto[]> {
    const res = await apiClient.get<ApiResponse<CommonSlotDto[]>>(`/groups/${groupId}/common-slots`);
    return res.data.data;
  },
  async listInvites(groupId: number): Promise<GroupInviteDto[]> {
    const res = await apiClient.get<ApiResponse<GroupInviteDto[]>>(`/groups/${groupId}/invites`);
    return res.data.data;
  },
  async createInvite(
    groupId: number,
    payload: { inviteType: 'MEMBER_JOIN' | 'GUEST_ACCESS'; maxUses?: number },
  ): Promise<GroupInviteDto> {
    const res = await apiClient.post<ApiResponse<GroupInviteDto>>(
      `/groups/${groupId}/invites`,
      payload,
    );
    return res.data.data;
  },
  async revokeInvite(inviteId: number): Promise<void> {
    await apiClient.delete(`/invites/${inviteId}`);
  },
  async listPolls(groupId: number): Promise<PollDto[]> {
    const res = await apiClient.get<ApiResponse<PollDto[]>>(`/groups/${groupId}/polls`);
    return res.data.data;
  },
  async createPoll(
    groupId: number,
    payload: {
      title: string;
      description?: string;
      options: Array<{ startTimeUtc: string; endTimeUtc: string; locationHint?: string }>;
    },
  ): Promise<PollDto> {
    const res = await apiClient.post<ApiResponse<PollDto>>(`/groups/${groupId}/polls`, payload);
    return res.data.data;
  },
  async vote(pollId: number, optionIds: number[]): Promise<PollDto> {
    const res = await apiClient.put<ApiResponse<PollDto>>(`/polls/${pollId}/votes`, { optionIds });
    return res.data.data;
  },
  async finalizePoll(pollId: number, winningOptionId: number): Promise<PollDto> {
    const res = await apiClient.post<ApiResponse<PollDto>>(`/polls/${pollId}/finalize`, {
      winningOptionId,
    });
    return res.data.data;
  },
};
