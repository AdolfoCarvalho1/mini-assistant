import { randomUUID } from 'node:crypto';
import type {
  AutomationRecord,
  ChatMessage,
  NoteRecord,
  SessionRecord,
  StoreData,
  TaskRecord,
} from '@/server/store/types';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();

const defaultStore = {
  profile: {
    displayName: 'Adolf',
    assistantName: 'Jarvis',
    tone: 'criativo, sugestivo, claro e direto',
    preferences: [
      'respostas mais conversadas',
      'criatividade util',
      'explicacoes com aplicacao pratica',
      'sempre sugerir o proximo passo',
    ],
  },
  automations: [
    {
      id: 'session-recap',
      label: 'Recap inteligente',
      description: 'Atualiza o fio da conversa para manter o contexto leve.',
      status: 'active',
      cadence: 'sempre que a conversa cresce',
      lastRunAt: null,
    },
    {
      id: 'memory-capture',
      label: 'Captura de memoria',
      description: 'Salva notas e preferencias quando voce pede explicitamente.',
      status: 'active',
      cadence: 'sob gatilho',
      lastRunAt: null,
    },
    {
      id: 'task-radar',
      label: 'Radar de pendencias',
      description: 'Mantem tarefas abertas visiveis no painel lateral.',
      status: 'active',
      cadence: 'ao abrir o app',
      lastRunAt: null,
    },
  ],
};

function stamp() {
  return new Date().toISOString();
}

function makeId(prefix: string) {
  return `${prefix}_${randomUUID().slice(0, 8)}`;
}

function inferSessionTitle(message: string) {
  const compact = message.replace(/\s+/g, ' ').trim();
  if (!compact) {
    return 'Nova sessao';
  }
  return compact.split(' ').slice(0, 6).join(' ');
}

function summarizeSession(session: SessionRecord, tasks: TaskRecord[], notes: NoteRecord[]) {
  const recentUserMessages = session.messages
    .filter((message) => message.role === 'user')
    .slice(-3)
    .map((message) => `- ${message.content}`);

  const openTasks = tasks
    .filter((task) => task.status === 'open')
    .slice(0, 3)
    .map((task) => `- ${task.title}${task.dueAt ? ` (${task.dueAt})` : ''}`);

  const freshNotes = notes
    .slice(-2)
    .map((note) => `- ${note.content}`);

  return [
    recentUserMessages.length ? 'Pedidos recentes:\n' + recentUserMessages.join('\n') : '',
    openTasks.length ? 'Pendencias abertas:\n' + openTasks.join('\n') : '',
    freshNotes.length ? 'Memorias recentes:\n' + freshNotes.join('\n') : '',
  ]
    .filter(Boolean)
    .join('\n\n');
}

export async function getBootstrapData() {
  const profileRecord = await prisma.profile.findFirst();
  const profile = profileRecord
    ? {
        ...profileRecord,
        preferences: JSON.parse(profileRecord.preferences),
      }
    : defaultStore.profile;

  const sessionsDb = await prisma.session.findMany({
    orderBy: { updatedAt: 'desc' },
    include: { messages: true },
  });

  const sessions = sessionsDb.map((s) => ({
    id: s.id,
    title: s.title,
    recap: s.recap,
    updatedAt: s.updatedAt,
    messageCount: s.messages.length,
    messages: s.messages.map(m => ({
        id: m.id,
        role: m.role as ChatMessage["role"],
        content: m.content,
        createdAt: m.createdAt
    }))
  }));

  const notesDb = await prisma.note.findMany({
    orderBy: { createdAt: 'desc' },
    take: 8,
  });

  const tasksDb = await prisma.task.findMany({
    orderBy: { updatedAt: 'desc' },
  });

  const automationsDb = await prisma.automation.findMany();

  const automations = defaultStore.automations.map((automation) => {
    const existing = automationsDb.find((entry) => entry.id === automation.id);
    return existing ? { ...automation, ...existing } : automation;
  }) as AutomationRecord[];

  return {
    profile,
    sessions,
    notes: notesDb.map((n) => ({ ...n, kind: n.kind as NoteRecord['kind'] })).reverse(),
    tasks: tasksDb.map((t) => ({ ...t, status: t.status as TaskRecord['status'], source: t.source as TaskRecord['source'] })).reverse(),
    automations,
    activeSession: sessions[0] ?? null,
  };
}

export async function getSession(sessionId: string) {
  const s = await prisma.session.findUnique({
    where: { id: sessionId },
    include: { messages: { orderBy: { createdAt: 'asc' } } },
  });

  if (!s) return null;

  return {
    ...s,
    messages: s.messages.map((m) => ({
      id: m.id,
      role: m.role as ChatMessage['role'],
      content: m.content,
      createdAt: m.createdAt,
    })),
  } as SessionRecord;
}

export async function ensureSession(sessionId: string | null, firstMessage?: string) {
  if (sessionId) {
    const s = await getSession(sessionId);
    if (s) return s;
  }

  const now = stamp();
  const newSession = await prisma.session.create({
    data: {
      id: makeId('session'),
      title: inferSessionTitle(firstMessage ?? 'Nova sessao'),
      createdAt: now,
      updatedAt: now,
      recap: '',
    },
  });

  return { ...newSession, messages: [] } as SessionRecord;
}

export async function appendMessage(sessionId: string, role: ChatMessage['role'], content: string) {
  let session = await getSession(sessionId);
  if (!session) {
    throw new Error('Sessao nao encontrada.');
  }

  const message = await prisma.message.create({
    data: {
      id: makeId(role),
      role,
      content,
      createdAt: stamp(),
      sessionId: session.id,
    },
  });

  const allMessages = [...session.messages, message as ChatMessage];
  const isFirstUserMessage = allMessages.filter(m => m.role === 'user').length === 1 && role === 'user';
  
  const tasks = await listTasks();
  const notes = await listNotes();

  const updatedSession = await prisma.session.update({
    where: { id: session.id },
    data: {
      updatedAt: message.createdAt,
      title: isFirstUserMessage ? inferSessionTitle(content) : session.title,
      recap: summarizeSession({ ...session, messages: allMessages }, tasks, notes),
    },
  });

  return {
    session: {
      ...updatedSession,
      messages: allMessages,
    } as SessionRecord,
    message: message as ChatMessage,
  };
}

export async function refreshSessionRecap(sessionId: string) {
  const session = await getSession(sessionId);
  if (!session) throw new Error('Sessao nao encontrada.');

  await prisma.automation.updateMany({
    where: { id: 'session-recap' },
    data: { lastRunAt: stamp() },
  });

  const tasks = await listTasks();
  const notes = await listNotes();

  const updatedSession = await prisma.session.update({
    where: { id: session.id },
    data: {
      recap: summarizeSession(session, tasks, notes),
    },
  });

  return { ...updatedSession, messages: session.messages } as SessionRecord;
}

export async function createNote(content: string, kind: NoteRecord['kind'] = 'memory') {
  const note = await prisma.note.create({
    data: {
      id: makeId('note'),
      content,
      kind,
      createdAt: stamp(),
    },
  });

  await prisma.automation.updateMany({
    where: { id: 'memory-capture' },
    data: { lastRunAt: note.createdAt },
  });

  return note as NoteRecord;
}

export async function listNotes() {
  const notes = await prisma.note.findMany({
    orderBy: { createdAt: 'desc' },
  });
  return notes.map(n => ({ ...n, kind: n.kind as NoteRecord['kind'] }));
}

export async function createTask(title: string, dueAt: string | null, source: TaskRecord['source']) {
  const now = stamp();
  const task = await prisma.task.create({
    data: {
      id: makeId('task'),
      title,
      status: 'open',
      dueAt,
      source,
      createdAt: now,
      updatedAt: now,
    },
  });

  await prisma.automation.updateMany({
    where: { id: 'task-radar' },
    data: { lastRunAt: now },
  });

  return task as TaskRecord;
}

export async function updateTask(taskId: string, status: TaskRecord['status']) {
  const task = await prisma.task.update({
    where: { id: taskId },
    data: {
      status,
      updatedAt: stamp(),
    },
  });
  return task as TaskRecord;
}

export async function listTasks() {
  const tasks = await prisma.task.findMany({
    orderBy: { updatedAt: 'desc' },
  });
  return tasks.map(t => ({ ...t, status: t.status as TaskRecord['status'], source: t.source as TaskRecord['source'] })).reverse();
}

export async function clearAssistantContext() {
  await prisma.message.deleteMany();
  await prisma.session.deleteMany();
  await prisma.note.deleteMany();
  await prisma.task.deleteMany();
  await prisma.automation.updateMany({
    data: { lastRunAt: null },
  });

  return {
    sessions: 0,
    notes: 0,
    tasks: 0,
  };
}

export async function snapshotContext(sessionId: string) {
  const profileRecord = await prisma.profile.findFirst();
  const profile = profileRecord
    ? {
        ...profileRecord,
        preferences: JSON.parse(profileRecord.preferences),
      }
    : defaultStore.profile;

  const session = await getSession(sessionId);
  const notes = await listNotes();
  const tasks = await listTasks();
  const automations = await prisma.automation.findMany();

  return {
    profile,
    session,
    notes,
    tasks,
    automations,
  };
}
