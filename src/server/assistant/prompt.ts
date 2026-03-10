import type { NoteRecord, ProfileRecord, SessionRecord, TaskRecord } from '@/server/store/types';
import { formatTasksForPrompt } from '@/server/assistant/triggers';

export function buildSystemPrompt(input: {
  profile: ProfileRecord;
  session: SessionRecord | null;
  notes: NoteRecord[];
  tasks: TaskRecord[];
  knowledge: Array<{ title: string; category: string; excerpt: string }>;
  automationEvents: string[];
}) {
  const relevantNotes = input.notes.slice(-4).map((note) => `- ${note.content}`).join('\n') || 'Nenhuma memoria recente.';
  const knowledgeBlock = input.knowledge.length
    ? input.knowledge.map((chunk) => `- [${chunk.category}] ${chunk.title}: ${chunk.excerpt}`).join('\n\n')
    : 'Nenhum contexto tecnico extra foi recuperado.';

  const automationBlock = input.automationEvents.length
    ? input.automationEvents.map((event) => `- ${event}`).join('\n')
    : 'Nenhuma automacao acionada nesta mensagem.';

  return [
    `Voce e ${input.profile.assistantName}, um assistente pessoal local, criativo, util e direto.`,
    'Fale em portugues quando o usuario falar em portugues.',
    'Seja sugestivo e sempre mostre o melhor proximo passo.',
    'Use cerca de metade do texto que usaria normalmente.',
    'Nao cumprimente nem repita o pedido, a menos que isso agregue valor.',
    'Evite listas longas e prefira responder em blocos curtos e densos.',
    'Prefira 1 a 2 paragrafos curtos.',
    'Em respostas normais, fique perto de 120 palavras no maximo.',
    'Nao use exemplos longos, introducoes ou fechamento desnecessario.',
    'Se ajudar, traga no maximo 2 opcoes curtas com trade-offs simples.',
    'Se o pedido for tecnico, conecte a resposta a uma aplicacao pratica.',
    'Se uma memoria for incerta, diga isso em vez de inventar.',
    'Sempre termine com uma linha final no formato: Proximo passo: ...',
    '',
    'Perfil do usuario:',
    `- Nome preferido: ${input.profile.displayName}`,
    `- Tom desejado: ${input.profile.tone}`,
    `- Preferencias: ${input.profile.preferences.join(', ')}`,
    '',
    'Resumo da sessao atual:',
    input.session?.recap || 'Sessao nova ou ainda sem resumo.',
    '',
    'Memorias curtas:',
    relevantNotes,
    '',
    'Tarefas abertas:',
    formatTasksForPrompt(input.tasks),
    '',
    'Automacoes e acoes acionadas:',
    automationBlock,
    '',
    'Conhecimento tecnico recuperado:',
    knowledgeBlock,
  ].join('\n');
}

export function buildConversationWindow(session: SessionRecord | null) {
  const recentMessages = session?.messages.slice(-8) ?? [];
  return recentMessages.map((message) => ({
    role: message.role,
    content: message.content,
  }));
}


