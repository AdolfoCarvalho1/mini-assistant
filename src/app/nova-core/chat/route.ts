import { z } from 'zod';

import { searchKnowledge } from '@/server/assistant/knowledge';
import { streamFromOllama } from '@/server/assistant/ollama';
import { buildConversationWindow, buildSystemPrompt } from '@/server/assistant/prompt';
import { detectTriggers, type TriggerDetection } from '@/server/assistant/triggers';
import {
  appendMessage,
  createNote,
  createTask,
  ensureSession,
  refreshSessionRecap,
  snapshotContext,
} from '@/server/store/repository';

export const runtime = 'nodejs';

const requestSchema = z.object({
  sessionId: z.string().nullable().optional(),
  message: z.string().min(1).max(4000),
});

function toLine(payload: Record<string, unknown>) {
  return `${JSON.stringify(payload)}\n`;
}

function inferNextStep(message: string, triggers: TriggerDetection) {
  if (triggers.taskTitle) {
    return 'me diga se voce quer que eu quebre essa tarefa em uma checklist curta e priorizada.';
  }

  if (triggers.noteContent) {
    return 'me diga se voce quer que eu transforme essa memoria em uma acao pratica ou em uma regra permanente do assistente.';
  }

  if (triggers.wantsKnowledge) {
    return 'se quiser, eu comparo duas abordagens possiveis e te digo qual faz mais sentido para este app agora.';
  }

  if (/(ui|interface|layout|responsiv|dark|tema|frontend)/i.test(message)) {
    return 'se quiser, eu transformo isso em um plano visual com 3 mudancas de interface em ordem de impacto.';
  }

  if (/(arquitetura|api|backend|banco|memoria|automac)/i.test(message)) {
    return 'se quiser, eu converto essa ideia em um plano tecnico curto com prioridades e trade-offs.';
  }

  return 'me diga se voce quer que eu transforme isso em um plano curto, uma checklist ou a primeira implementacao.';
}

function trimIncompleteEnding(responseText: string) {
  const trimmed = responseText.trim();
  if (!trimmed) {
    return trimmed;
  }

  const hasCleanEnding = /[.!?)]$/.test(trimmed);
  if (hasCleanEnding) {
    return trimmed;
  }

  const lastSentenceBreak = Math.max(trimmed.lastIndexOf('.'), trimmed.lastIndexOf('!'), trimmed.lastIndexOf('?'));
  if (lastSentenceBreak >= Math.floor(trimmed.length * 0.25)) {
    return trimmed.slice(0, lastSentenceBreak + 1).trim();
  }

  return trimmed;
}
function ensureNextStep(responseText: string, message: string, triggers: TriggerDetection) {
  const trimmed = trimIncompleteEnding(responseText) || 'Posso seguir por outro angulo e te entregar algo mais util.';
  if (/proximo passo\s*:/i.test(trimmed)) {
    return trimmed;
  }

  return `${trimmed}\n\nProximo passo: ${inferNextStep(message, triggers)}`;
}

export async function POST(request: Request) {
  const payload = requestSchema.parse(await request.json());
  const session = await ensureSession(payload.sessionId ?? null, payload.message);
  await appendMessage(session.id, 'user', payload.message);

  const triggers = detectTriggers(payload.message);
  const automationEvents: string[] = [];

  if (triggers.noteContent) {
    const note = await createNote(triggers.noteContent, 'memory');
    automationEvents.push(`Memoria salva: ${note.content}`);
  }

  if (triggers.taskTitle) {
    const task = await createTask(triggers.taskTitle, triggers.reminderAt, 'chat');
    automationEvents.push(
      `Tarefa criada: ${task.title}${task.dueAt ? ` para ${new Date(task.dueAt).toLocaleString('pt-BR')}` : ''}`,
    );
  }

  const context = await snapshotContext(session.id);
  const knowledge = triggers.wantsKnowledge ? await searchKnowledge(payload.message, 3) : [];
  const systemPrompt = buildSystemPrompt({
    profile: context.profile,
    session: context.session,
    notes: context.notes,
    tasks: context.tasks,
    knowledge,
    automationEvents,
  });
  const history = buildConversationWindow(context.session);

  const encoder = new TextEncoder();

  const stream = new ReadableStream<Uint8Array>({
    start(controller) {
      const push = (line: Record<string, unknown>) => {
        controller.enqueue(encoder.encode(toLine(line)));
      };

      void (async () => {
        try {
          push({
            type: 'meta',
            sessionId: session.id,
            automationEvents,
            retrievedKnowledge: knowledge.map((item) => item.title),
          });

          const responseText = await streamFromOllama({
            systemPrompt,
            history,
            onToken(token) {
              push({ type: 'token', value: token });
            },
          });

          const finalResponse = ensureNextStep(responseText, payload.message, triggers);
          const suffix = finalResponse.slice(responseText.length);
          if (suffix) {
            push({ type: 'token', value: suffix });
          }

          await appendMessage(session.id, 'assistant', finalResponse);
          const updatedSession = await refreshSessionRecap(session.id);

          push({
            type: 'done',
            sessionId: session.id,
            recap: updatedSession.recap,
          });

          controller.close();
        } catch (error) {
          const message = error instanceof Error ? error.message : 'Falha inesperada ao responder.';
          push({ type: 'error', message });
          controller.close();
        }
      })();
    },
  });

  return new Response(stream, {
    headers: {
      'Content-Type': 'text/plain; charset=utf-8',
      'Cache-Control': 'no-store',
    },
  });
}





