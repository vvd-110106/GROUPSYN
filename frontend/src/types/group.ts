export type GroupMemberRole = 'OWNER' | 'MEMBER';
export type PollStatus = 'OPEN' | 'FINALIZED' | 'CANCELLED';
export type GroupTheme =
  | 'TRAVEL'
  | 'WEEKEND'
  | 'MEETING'
  | 'STUDY'
  | 'BIRTHDAY'
  | 'TEAM_BUILDING'
  | 'FAMILY'
  | 'SPORTS'
  | 'DINING';

export interface GroupMemberDto {
  userId: number;
  fullName: string;
  email: string;
  role: GroupMemberRole;
  joinedAt: string;
}

export interface GroupDto {
  id: number;
  name: string;
  description?: string;
  ownerId: number;
  memberCount: number;
  myRole: GroupMemberRole;
  status: 'ACTIVE' | 'ARCHIVED';
  createdAt: string;
  theme?: GroupTheme;
  coverImageUrl?: string;
  members?: GroupMemberDto[];
}

export interface GroupInviteDto {
  id: number;
  inviteType: 'MEMBER_JOIN' | 'GUEST_ACCESS';
  inviteUrl?: string | null;
  expiresAt: string;
  usedCount: number;
  maxUses?: number;
}

export interface GroupInvitePreviewDto {
  groupId: number;
  groupName: string;
  inviteType: GroupInviteDto['inviteType'];
  expiresAt: string;
  hasRemainingUses: boolean;
}

export interface GroupJoinDto {
  groupId: number;
  alreadyMember: boolean;
}

export interface CommonSlotDto {
  startTimeUtc: string;
  endTimeUtc: string;
  availableCount: number;
  totalParticipants: number;
  score: number;
}

export type AvailabilitySlotDto = Pick<CommonSlotDto, 'startTimeUtc' | 'endTimeUtc'>;

export interface GroupAvailabilityDto {
  date: string;
  timezone: string;
  totalParticipants: number;
  missingMembers: Array<Pick<GroupMemberDto, 'userId' | 'fullName'>>;
  mySlots: AvailabilitySlotDto[];
  heatmap: CommonSlotDto[];
  rankedSlots: CommonSlotDto[];
}

export interface PollOptionDto {
  id: number;
  startTimeUtc: string;
  endTimeUtc: string;
  locationHint?: string;
  voteCount: number;
  votedByMe: boolean;
}

export interface PollDto {
  id: number;
  groupId: number;
  title: string;
  description?: string;
  status: PollStatus;
  winningOptionId?: number;
  closesAt?: string;
  votingOpen?: boolean;
  options: PollOptionDto[];
}

export interface PollDraftDto {
  title: string;
  description?: string;
  closesAt: string;
  options: Array<{ startTimeUtc: string; endTimeUtc: string; locationHint?: string }>;
}

export interface PollInviteDto {
  id: number;
  inviteUrl: string;
  expiresAt: string;
}

export interface GuestPollDto {
  poll: PollDto;
  guestName?: string | null;
}
