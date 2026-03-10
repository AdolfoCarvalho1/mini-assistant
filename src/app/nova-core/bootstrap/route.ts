import { z } from 'zod';

import { getBootstrapData, getSession } from '@/server/store/repository';

export const runtime = 'nodejs';

const querySchema = z.object({
  sessionId: z.string().optional(),
});

export async function GET(request: Request) {
  const url = new URL(request.url);
  const query = querySchema.parse({
    sessionId: url.searchParams.get('sessionId') ?? undefined,
  });

  const bootstrap = await getBootstrapData();
  const requestedSession = query.sessionId ? await getSession(query.sessionId) : null;
  const activeSession = requestedSession ?? (bootstrap.activeSession ? await getSession(bootstrap.activeSession.id) : null);

  return Response.json({
    ...bootstrap,
    activeSession,
  });
}
