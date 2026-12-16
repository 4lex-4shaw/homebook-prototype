export interface MessageChannelHandle {
  unsubscribe: () => void;
}

/**
 * Realtime rejects a home_id filter when the join has no user JWT.
 * That join is anon, anon cannot select the table, and the server reports
 * "invalid column for filter home_id". Set the token before subscribe.
 */
export async function openMessageChannel(input: {
  homeId: string;
  accessToken: string;
  setAuth: (token: string) => Promise<void>;
  listen: (filter: string, onInsert: () => void) => MessageChannelHandle;
  onInsert: () => void;
}): Promise<MessageChannelHandle | null> {
  if (!input.accessToken) return null;
  await input.setAuth(input.accessToken);
  return input.listen(`home_id=eq.${input.homeId}`, input.onInsert);
}
