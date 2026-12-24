export type LaneEvent = {
  type: string;
  at: string;
  laneId?: string;
  credential?: string | null;
  result?: string;
  reason?: string;
  vehicleKind?: string;
  direction?: string;
  message?: string;
  ownerCode?: string | null;
  ownerName?: string | null;
  imageFaceBase64?: string | null;
};

type Handler = (event: LaneEvent) => void;
const handlers = new Set<Handler>();

export function subscribeLaneEvents(handler: Handler) {
  handlers.add(handler);
  return () => handlers.delete(handler);
}

export function publishLaneEvent(event: LaneEvent) {
  for (const h of handlers) {
    try {
      h(event);
    } catch (e) {
      console.warn("[events-bus]", e);
    }
  }
}
