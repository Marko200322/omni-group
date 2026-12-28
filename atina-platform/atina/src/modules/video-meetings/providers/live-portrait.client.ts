import { config } from '../../../config';

export class LivePortraitClient {
  isConfigured(): boolean {
    const media = config.videoMeetings.avatarMedia;
    return Boolean(media.livePortraitUrl.trim() && media.livePortraitKey.trim());
  }

  async animate(payload: Record<string, unknown>): Promise<Record<string, unknown> | null> {
    if (!this.isConfigured()) return null;
    const media = config.videoMeetings.avatarMedia;
    const base = media.livePortraitUrl.replace(/\/$/, '');
    const res = await fetch(`${base}/v1/animate`, {
      method: 'POST',
      headers: {
        'Content-Type': 'application/json',
        Authorization: `Bearer ${media.livePortraitKey}`,
      },
      body: JSON.stringify(payload),
    });
    if (!res.ok) return null;
    return (await res.json()) as Record<string, unknown>;
  }
}
