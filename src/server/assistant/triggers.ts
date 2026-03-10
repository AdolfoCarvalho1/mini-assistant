import type { TaskRecord } from '@/server/store/types';

export type TriggerDetection = {
  wantsKnowledge: boolean;
  wantsTaskList: boolean;
  wantsNotesList: boolean;
  noteContent: string | null;
  taskTitle: string | null;
  reminderAt: string | null;
};

const notePattern = /(?:anota(?: isso)?|guarda(?: isso)?|salva(?: isso)?)(?::|\s+)(.+)$/i;
const reminderPattern = /(?:me lembra|cria (?:uma )?tarefa|cria (?:um )?lembrete)(?::|\s+)(.+)$/i;

export function detectTriggers(message: string): TriggerDetection {
  const normalized = message.trim();
  const noteMatch = normalized.match(notePattern);
  const reminderMatch = normalized.match(reminderPattern);

  return {
    wantsKnowledge: /(backend|frontend|react|next|api|jwt|sess[aã]o|cache|sql|acessibilidade|performance|estado|css)/i.test(normalized),
    wantsTaskList: /(tarefas|pend[eê]ncias|lembretes abertos)/i.test(normalized),
    wantsNotesList: /(notas salvas|mem[oó]rias|o que voc[eê] sabe sobre mim)/i.test(normalized),
    noteContent: noteMatch ? noteMatch[1].trim() : null,
    taskTitle: reminderMatch ? cleanupReminderText(reminderMatch[1]) : null,
    reminderAt: reminderMatch ? parseDueAt(reminderMatch[1]) : null,
  };
}

function cleanupReminderText(input: string) {
  return input
    .replace(/amanh[aã].*/i, '')
    .replace(/hoje.*/i, '')
    .replace(/\s+às\s+\d{1,2}(?::\d{2})?/i, '')
    .replace(/\s+as\s+\d{1,2}(?::\d{2})?/i, '')
    .replace(/\s+/g, ' ')
    .trim();
}

function parseDueAt(input: string) {
  const hourMatch = input.match(/(?:às|as)\s+(\d{1,2})(?::(\d{2}))?/i);
  const now = new Date();
  const due = new Date(now);

  if (/amanh[aã]/i.test(input)) {
    due.setDate(now.getDate() + 1);
  }

  if (/hoje/i.test(input)) {
    due.setDate(now.getDate());
  }

  if (hourMatch) {
    due.setHours(Number(hourMatch[1]), Number(hourMatch[2] ?? '0'), 0, 0);
    return due.toISOString();
  }

  if (/amanh[aã]/i.test(input)) {
    due.setHours(9, 0, 0, 0);
    return due.toISOString();
  }

  return null;
}

export function formatTasksForPrompt(tasks: TaskRecord[]) {
  const openTasks = tasks.filter((task) => task.status === 'open').slice(0, 5);
  if (!openTasks.length) {
    return 'Nenhuma tarefa aberta.';
  }

  return openTasks
    .map((task) => `- ${task.title}${task.dueAt ? ` | vence ${new Date(task.dueAt).toLocaleString('pt-BR')}` : ''}`)
    .join('\n');
}
