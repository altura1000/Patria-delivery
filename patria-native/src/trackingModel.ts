import type {Command, Day, State} from './model';

export const ESTIMATED_MINUTES = 15;
export type TrackingSession = {
  id: string; dayId: string; deliveryId: string; startedAt: string;
  expiresAt: string; endedAt?: string; estimatedMinutes: number;
  position?: {lat: number; lng: number; at: string};
};

// Local preview only. Public tracking is controlled independently by the server.
export function reconcileTracking(state: State, day: Day, command: Command) {
  const sessions = state.tracking ||= [];
  const current = day.started ? day.deliveries.find(d => d.status === 'pending') : undefined;
  const eligible = current?.consent ? current : undefined;
  let active = sessions.find(s => s.dayId === day.id && !s.endedAt);
  if (active && active.deliveryId !== eligible?.id) {
    active.endedAt = command.at;
    delete active.position;
    active = undefined;
  }
  if (eligible && !active) {
    sessions.push({id: command.id, dayId: day.id, deliveryId: eligible.id,
      startedAt: command.at, expiresAt: new Date(Date.parse(command.at) + 2*60*60*1000).toISOString(),
      estimatedMinutes: ESTIMATED_MINUTES,
      position: day.demo && eligible.lat !== undefined && eligible.lng !== undefined
        ? {lat: eligible.lat + 0.003, lng: eligible.lng + 0.004, at: command.at} : undefined});
  }
}

export function trackingView(state: State, id: string, now: number = Date.now()) {
  const session = state.tracking?.find(s => s.id === id);
  if (!session || session.endedAt || Date.parse(session.expiresAt) <= now) return {status: 'ended' as const};
  const day = state.days.find(d => d.id === session.dayId);
  const current = day?.started ? day.deliveries.find(d => d.status === 'pending') : undefined;
  if (!current?.consent || current.id !== session.deliveryId) return {status: 'ended' as const};
  return {status: 'active' as const, session, current};
}
