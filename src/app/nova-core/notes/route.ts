import { z } from 'zod';

import { listNotes, createNote } from '@/server/store/repository';

export const runtime = 'nodejs';

const createNoteSchema = z.object({
  content: z.string().min(2),
  kind: z.enum(['memory', 'idea']).default('memory'),
});

export async function GET() {
  return Response.json({
    notes: await listNotes(),
  });
}

export async function POST(request: Request) {
  const payload = createNoteSchema.parse(await request.json());
  const note = await createNote(payload.content, payload.kind);
  return Response.json({ note }, { status: 201 });
}
