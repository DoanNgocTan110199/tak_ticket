export type TagReadEvent = {
  eventId: string;
  controllerId: string;
  door: number;
  reader: number;
  tagCode: string;
  deviceTime: string;
  receivedAtUtc: string;
  /** Optional when caller already knows lane (HTTP test). */
  laneId?: string;
};
