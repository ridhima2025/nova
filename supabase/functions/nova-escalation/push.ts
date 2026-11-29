export type PushJob = { id: number; token: string; event_id: string; kind: 'missed' | 'resolved' };
type ExpoResult = { status?: string; id?: string; details?: { error?: string } };
type Outcome = { id: number; state: 'ticket' | 'provider_accepted' | 'failed' | 'unknown'; providerId?: string; error?: string };

export async function expoPush(
  work: { send: PushJob[]; receipts: { id: number; provider_id: string }[] },
  token: string, transport = fetch,
): Promise<Outcome[]> {
  async function request<T>(path: string, body: unknown): Promise<T> {
    const response = await transport('https://exp.host/--/api/v2/push/' + path, {
      method: 'POST', redirect: 'error', signal: AbortSignal.timeout(10000),
      headers: { Authorization: 'Bearer ' + token, 'Content-Type': 'application/json' },
      body: JSON.stringify(body),
    });
    if (!response.ok) throw new Error('Expo request failed');
    return (await response.json()).data;
  }

  const result: Outcome[] = [];
  // Each device is independent. One invalid or wrong-project token cannot reject a mixed batch.
  async function submit(job: PushJob): Promise<Outcome> {
    try {
      const [ticket] = await request<ExpoResult[]>('send', [{
        to: job.token, title: 'NOVA safety update',
        body: job.kind === 'resolved' ? 'A private safety update was resolved. Open NOVA for details.' :
          'Open NOVA to view this private journey update.',
        channelId: 'nova-cloud-alerts', priority: 'high', ttl: 300,
        data: { novaAlert: job.event_id },
      }]);
      if (ticket?.status === 'ok' && ticket.id) return { id: job.id, state: 'ticket', providerId: ticket.id };
      if (ticket?.status === 'error') return { id: job.id, state: 'failed', error: ticket.details?.error ?? 'Rejected' };
      return { id: job.id, state: 'unknown', error: 'MissingTicket' };
    } catch {
      // A lost HTTP response may have been accepted. Retrying could duplicate an alert.
      return { id: job.id, state: 'unknown', error: 'UnconfirmedSubmission' };
    }
  }
  for (let start = 0; start < work.send.length; start += 10) {
    result.push(...await Promise.all(work.send.slice(start, start + 10).map(submit)));
  }
  if (work.receipts.length) {
    try {
      const receipts = await request<Record<string, ExpoResult>>('getReceipts', { ids: work.receipts.map(job => job.provider_id) });
      for (const job of work.receipts) {
        const receipt = receipts?.[job.provider_id];
        if (receipt?.status === 'ok') result.push({ id: job.id, state: 'provider_accepted' });
        else if (receipt?.status === 'error') result.push({ id: job.id, state: 'failed', error: receipt.details?.error ?? 'Rejected' });
      }
    } catch { /* The next run can repeat receipt lookup without sending another push. */ }
  }
  return result;
}
