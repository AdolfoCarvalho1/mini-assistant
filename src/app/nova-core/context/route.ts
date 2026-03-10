import { clearAssistantContext } from '@/server/store/repository';

export const runtime = 'nodejs';

export async function POST() {
  const result = await clearAssistantContext();
  return Response.json({ result });
}
