export type ChatRole = 'user' | 'assistant';

export type ChatMessage = {
  id: string;
  role: ChatRole;
  content: string;
  createdAt: string;
};

export type SessionRecord = {
  id: string;
  title: string;
  createdAt: string;
  updatedAt: string;
  recap: string;
  messages: ChatMessage[];
};

export type NoteRecord = {
  id: string;
  content: string;
  kind: 'memory' | 'idea';
  createdAt: string;
};

export type TaskRecord = {
  id: string;
  title: string;
  status: 'open' | 'done';
  dueAt: string | null;
  source: 'chat' | 'manual';
  createdAt: string;
  updatedAt: string;
};

export type AutomationRecord = {
  id: string;
  label: string;
  description: string;
  status: 'active' | 'paused';
  cadence: string;
  lastRunAt: string | null;
};

export type ProfileRecord = {
  displayName: string;
  assistantName: string;
  tone: string;
  preferences: string[];
};

export type StoreData = {
  profile: ProfileRecord;
  sessions: SessionRecord[];
  notes: NoteRecord[];
  tasks: TaskRecord[];
  automations: AutomationRecord[];
};
