import { z } from 'zod';

import { createTask, listTasks, updateTask } from '@/server/store/repository';

export const runtime = 'nodejs';

const createTaskSchema = z.object({
  title: z.string().min(2),
  dueAt: z.string().datetime().nullable().optional(),
});

const updateTaskSchema = z.object({
  id: z.string().min(2),
  status: z.enum(['open', 'done']),
});

export async function GET() {
  return Response.json({
    tasks: await listTasks(),
  });
}

export async function POST(request: Request) {
  const payload = createTaskSchema.parse(await request.json());
  const task = await createTask(payload.title, payload.dueAt ?? null, 'manual');
  return Response.json({ task }, { status: 201 });
}

export async function PATCH(request: Request) {
  const payload = updateTaskSchema.parse(await request.json());
  const task = await updateTask(payload.id, payload.status);
  return Response.json({ task });
}
