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
  inviteUrl: string;
  expiresAt: string;
  usedCount: number;
  maxUses?: number;
}

export interface CommonSlotDto {
  startTimeUtc: string;
  endTimeUtc: string;
  availableCount: number;
  totalParticipants: number;
  score: number;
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
  options: PollOptionDto[];
}
