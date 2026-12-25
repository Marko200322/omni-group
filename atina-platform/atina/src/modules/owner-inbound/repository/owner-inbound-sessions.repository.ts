import { query } from '../../../database/connection';
import type { AvatarSessionRow } from '../../video-meetings/repository/avatar-sessions.repository';

export type OwnerInboundChannel = 'telegram' | 'email';

export class OwnerInboundSessionsRepository {
  findActiveSession(adminUserId: string, channel: OwnerInboundChannel, channelKey: string) {
    return query<AvatarSessionRow>(
      `SELECT * FROM avatar_conversation_sessions
       WHERE user_id = $1
         AND agent_type = 'support'
         AND status = 'active'
         AND metadata->>'ownerInbound' = 'true'
         AND metadata->>'channel' = $2
         AND metadata->>'channelKey' = $3
       ORDER BY updated_at DESC
       LIMIT 1`,
      [adminUserId, channel, channelKey],
    );
  }
}