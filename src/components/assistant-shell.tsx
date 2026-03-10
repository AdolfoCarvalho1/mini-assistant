'use client';

import { FormEvent, useCallback, useEffect, useMemo, useRef, useState, useTransition } from 'react';

import styles from '@/components/assistant-shell.module.css';

type ChatMessage = {
  id: string;
  role: 'user' | 'assistant';
  content: string;
  createdAt: string;
};

type SessionSummary = {
  id: string;
  title: string;
  recap: string;
  updatedAt: string;
  messageCount: number;
};

type SessionDetail = {
  id: string;
  title: string;
  recap: string;
  createdAt: string;
  updatedAt: string;
  messages: ChatMessage[];
};

type NoteRecord = {
  id: string;
  content: string;
  kind: 'memory' | 'idea';
  createdAt: string;
};

type TaskRecord = {
  id: string;
  title: string;
  status: 'open' | 'done';
  dueAt: string | null;
  source: 'chat' | 'manual';
  createdAt: string;
  updatedAt: string;
};

type AutomationRecord = {
  id: string;
  label: string;
  description: string;
  status: 'active' | 'paused';
  cadence: string;
  lastRunAt: string | null;
};

type BootstrapPayload = {
  profile: {
    displayName: string;
    assistantName: string;
    tone: string;
    preferences: string[];
  };
  sessions: SessionSummary[];
  notes: NoteRecord[];
  tasks: TaskRecord[];
  automations: AutomationRecord[];
  activeSession: SessionDetail | null;
};

type AssistantState = 'loading' | 'idle' | 'responding' | 'saving' | 'error';
type ShutdownState = 'idle' | 'closing' | 'closed' | 'failed';
type MenuSection = 'history' | 'shortcuts' | 'tone' | 'automations' | 'context';

const quickPrompts = [
  'me explica JWT vs sessao e recomende o melhor caminho',
  'anota isso: melhorar a home e sugerir o proximo passo',
  'me lembra amanha as 9 de revisar o deploy',
  'me de 3 ideias criativas para evoluir este app',
];

const responseTraits = [
  {
    title: 'Mais direto',
    body: 'Jarvis responde curto e vai ao ponto.',
  },
  {
    title: 'Criatividade util',
    body: 'Ele propoe caminhos praticos sem enrolar.',
  },
  {
    title: 'Proximo passo',
    body: 'Toda resposta termina com uma acao sugerida.',
  },
];

const menuItems: Array<{ id: MenuSection; label: string }> = [
  { id: 'history', label: 'Historico' },
  { id: 'shortcuts', label: 'Atalhos' },
  { id: 'tone', label: 'Tom' },
  { id: 'automations', label: 'Automacoes' },
  { id: 'context', label: 'Contexto' },
];

function wait(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function AssistantShell() {
  const [bootstrap, setBootstrap] = useState<BootstrapPayload | null>(null);
  const [activeSession, setActiveSession] = useState<SessionDetail | null>(null);
  const [draft, setDraft] = useState('');
  const [noteDraft, setNoteDraft] = useState('');
  const [taskDraft, setTaskDraft] = useState('');
  const [dueDraft, setDueDraft] = useState('');
  const [statusLine, setStatusLine] = useState('Preparando o Jarvis...');
  const [assistantState, setAssistantState] = useState<AssistantState>('loading');
  const [shutdownState, setShutdownState] = useState<ShutdownState>('idle');
  const [menuOpen, setMenuOpen] = useState(false);
  const [menuSection, setMenuSection] = useState<MenuSection>('history');
  const [freshChat, setFreshChat] = useState(false);
  const [inspector, setInspector] = useState<{ automationEvents: string[]; retrievedKnowledge: string[] }>({
    automationEvents: [],
    retrievedKnowledge: [],
  });
  const [isPending, startTransition] = useTransition();
  const transcriptEndRef = useRef<HTMLDivElement | null>(null);
  const [isListening, setIsListening] = useState(false);
  const [autoSpeak, setAutoSpeak] = useState(true);
  const [deferredPrompt, setDeferredPrompt] = useState<any>(null);
  const initialLoadRef = useRef(false);
  const abortRef = useRef<AbortController | null>(null);
  const recognitionRef = useRef<any>(null);

  const openTasks = useMemo(
    () => (bootstrap?.tasks ?? []).filter((task) => task.status === 'open').slice(0, 5),
    [bootstrap?.tasks],
  );

  useEffect(() => {
    transcriptEndRef.current?.scrollIntoView({ behavior: 'smooth', block: 'end' });
  }, [activeSession?.messages.length, assistantState]);

  const loadBootstrap = useCallback(async (sessionId?: string) => {
    setAssistantState((state) => (state === 'responding' ? state : 'loading'));

    try {
      const response = await fetch(
        sessionId ? `/nova-core/bootstrap?sessionId=${encodeURIComponent(sessionId)}` : '/nova-core/bootstrap',
        { cache: 'no-store' },
      );

      if (!response.ok) {
        throw new Error('Nao foi possivel carregar o contexto inicial.');
      }

      const data = (await response.json()) as BootstrapPayload;
      setBootstrap(data);
      setActiveSession(freshChat && !sessionId ? null : data.activeSession);
      setStatusLine('Tudo pronto.');
      setAssistantState('idle');
    } catch (error) {
      setAssistantState('error');
      setStatusLine(error instanceof Error ? error.message : 'Falha ao carregar o app.');
    }
  }, [freshChat]);
  useEffect(() => {
    if (initialLoadRef.current) {
      return;
    }

    initialLoadRef.current = true;
    void loadBootstrap();
  }, [loadBootstrap]);
  async function handleSend() {
    const message = draft.trim();
    if (!message || assistantState === 'responding' || shutdownState === 'closing') {
      return;
    }

    const now = new Date().toISOString();
    const optimisticSession: SessionDetail = activeSession ?? {
      id: `local-${Date.now()}`,
      title: message.split(' ').slice(0, 6).join(' '),
      recap: '',
      createdAt: now,
      updatedAt: now,
      messages: [],
    };

    const assistantPlaceholderId = `assistant-${Date.now()}`;

    const controller = new AbortController();
    abortRef.current = controller;

    setDraft('');
    setInspector({ automationEvents: [], retrievedKnowledge: [] });
    setStatusLine('Montando resposta...');
    setAssistantState('responding');
    setActiveSession({
      ...optimisticSession,
      updatedAt: now,
      messages: [
        ...optimisticSession.messages,
        { id: `user-${Date.now()}`, role: 'user', content: message, createdAt: now },
        { id: assistantPlaceholderId, role: 'assistant', content: '', createdAt: now },
      ],
    });

    try {
      const response = await fetch('/nova-core/chat', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          sessionId: freshChat ? null : activeSession?.id ?? null,
          message,
        }),
        signal: controller.signal,
      });

      if (!response.ok || !response.body) {
        throw new Error('Nao consegui iniciar a conversa com o Ollama.');
      }

      const reader = response.body.getReader();
      const decoder = new TextDecoder();
      let buffer = '';
      let serverSessionId = activeSession?.id ?? null;

      while (true) {
        const { done, value } = await reader.read();
        if (done) {
          break;
        }

        buffer += decoder.decode(value, { stream: true });
        const lines = buffer.split('\n');
        buffer = lines.pop() ?? '';

        for (const line of lines) {
          if (!line.trim()) {
            continue;
          }

          const event = JSON.parse(line) as {
            type: 'meta' | 'token' | 'done' | 'error';
            sessionId?: string;
            value?: string;
            message?: string;
            automationEvents?: string[];
            retrievedKnowledge?: string[];
            routedToName?: string;
            routedToModel?: string;
          };

          if (event.type === 'meta') {
            serverSessionId = event.sessionId ?? serverSessionId;
            setInspector({
              automationEvents: event.automationEvents ?? [],
              retrievedKnowledge: event.retrievedKnowledge ?? [],
            });
            const modelLabel = event.routedToName ?? 'Jarvis';
            setStatusLine(`${modelLabel} respondendo...`);
          }

          if (event.type === 'token' && event.value) {
            setActiveSession((current) => {
              if (!current) {
                return current;
              }

              return {
                ...current,
                id: serverSessionId ?? current.id,
                messages: current.messages.map((entry) =>
                  entry.id === assistantPlaceholderId
                    ? { ...entry, content: `${entry.content}${event.value}` }
                    : entry,
                ),
              };
            });
          }

          if (event.type === 'error') {
            throw new Error(event.message ?? 'Falha inesperada no stream.');
          }

          if (event.type === 'done') {
            setFreshChat(false);
            setAssistantState('saving');
            setStatusLine('Atualizando contexto...');
            await loadBootstrap(serverSessionId ?? undefined);
            return;
          }
        }
      }

      setFreshChat(false);
      await loadBootstrap(serverSessionId ?? undefined);
    } catch (error) {
      if (error instanceof DOMException && error.name === 'AbortError') {
        setAssistantState('idle');
        setStatusLine('Resposta interrompida.');
      } else {
        setAssistantState('error');
        setStatusLine(error instanceof Error ? error.message : 'Algo falhou durante a resposta.');
      }
    } finally {
      abortRef.current = null;
    }
  }

  // --- AUDIO LOGIC ---
  useEffect(() => {
    if (typeof window !== 'undefined') {
      const SpeechRecognition = (window as any).SpeechRecognition || (window as any).webkitSpeechRecognition;
      if (SpeechRecognition) {
        const recognition = new SpeechRecognition();
        recognition.lang = 'pt-BR';
        recognition.continuous = false;
        recognition.interimResults = false;

        recognition.onstart = () => setIsListening(true);
        recognition.onend = () => setIsListening(false);
        recognition.onresult = (event: any) => {
          const transcript = event.results[0][0].transcript;
          setDraft(transcript);
          // Opcional: handleSend(); se quiser enviar direto
        };
        recognitionRef.current = recognition;
      }
    }
  }, []);

  function toggleListening() {
    if (isListening) {
      recognitionRef.current?.stop();
    } else {
      recognitionRef.current?.start();
    }
  }

  const speak = useCallback((text: string) => {
    if (!autoSpeak || typeof window === 'undefined') return;
    
    // Limpeza de texto para leitura mais fluida
    const cleanedText = text
      .replace(/\*\*/g, '') // remove negrito
      .replace(/\*/g, '')   // remove italico/bullets
      .replace(/#/g, '')    // remove headers
      .replace(/[`~$%\^&/\\|<>]/g, ' ') // remove simbolos estranhos citados
      .replace(/\[(.*?)\]\(.*?\)/g, '$1') // simplifica links
      .trim();

    window.speechSynthesis.cancel();
    const utterance = new SpeechSynthesisUtterance(cleanedText);
    utterance.lang = 'pt-BR';
    utterance.rate = 1.6; // Aumentado em ~0.50 (era 1.1)
    window.speechSynthesis.speak(utterance);
  }, [autoSpeak]);

  function stopSpeaking() {
    if (typeof window !== 'undefined') {
      window.speechSynthesis.cancel();
    }
  }

  // Atalho de teclado 'v' para falar
  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      // Nao dispara se estiver digitando em campos de texto
      if (e.target instanceof HTMLTextAreaElement || e.target instanceof HTMLInputElement) return;
      
      if (e.key.toLowerCase() === 'v') {
        e.preventDefault();
        toggleListening();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [isListening]); // Depende do estado para alternar corretamente

  // Efeito para falar quando uma nova mensagem do assistente chega
  useEffect(() => {
    const lastMessage = activeSession?.messages[activeSession.messages.length - 1];
    if (assistantState === 'idle' && lastMessage?.role === 'assistant' && lastMessage.content) {
      speak(lastMessage.content);
    }
  }, [assistantState, activeSession?.messages.length, speak]);


  function handleStop() {
    if (abortRef.current) {
      abortRef.current.abort();
      abortRef.current = null;
    }
  }

  // --- PWA INSTALL LOGIC ---
  useEffect(() => {
    const handler = (e: any) => {
      e.preventDefault();
      setDeferredPrompt(e);
    };
    window.addEventListener('beforeinstallprompt', handler);
    return () => window.removeEventListener('beforeinstallprompt', handler);
  }, []);

  async function handleInstall() {
    if (!deferredPrompt) return;
    deferredPrompt.prompt();
    const { outcome } = await deferredPrompt.userChoice;
    if (outcome === 'accepted') {
      setDeferredPrompt(null);
    }
  }

  async function handleNoteSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!noteDraft.trim() || shutdownState === 'closing') {
      return;
    }

    await fetch('/nova-core/notes', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ content: noteDraft.trim(), kind: 'memory' }),
    });

    setNoteDraft('');
    await loadBootstrap(activeSession?.id ?? undefined);
  }

  async function handleTaskSubmit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!taskDraft.trim() || shutdownState === 'closing') {
      return;
    }

    await fetch('/nova-core/tasks', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        title: taskDraft.trim(),
        dueAt: dueDraft ? new Date(dueDraft).toISOString() : null,
      }),
    });

    setTaskDraft('');
    setDueDraft('');
    await loadBootstrap(activeSession?.id ?? undefined);
  }

  async function toggleTask(task: TaskRecord) {
    if (shutdownState === 'closing') {
      return;
    }

    await fetch('/nova-core/tasks', {
      method: 'PATCH',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({
        id: task.id,
        status: task.status === 'open' ? 'done' : 'open',
      }),
    });

    await loadBootstrap(activeSession?.id ?? undefined);
  }

  function handleNewChat() {
    setFreshChat(true);
    setMenuOpen(false);
    setActiveSession(null);
    setDraft('');
    setInspector({ automationEvents: [], retrievedKnowledge: [] });
    setStatusLine('Novo chat pronto.');
    setAssistantState('idle');
  }

  async function handleResetContext() {
    if (!window.confirm('Isso vai apagar historico, memorias rapidas e pendencias. Deseja continuar?')) {
      return;
    }

    setAssistantState('saving');
    setStatusLine('Zerando contexto...');

    try {
      const response = await fetch('/nova-core/context', {
        method: 'POST',
      });

      if (!response.ok) {
        throw new Error('Nao consegui zerar o contexto.');
      }

      setFreshChat(true);
      setMenuOpen(false);
      setMenuSection('history');
      setActiveSession(null);
      setDraft('');
      setNoteDraft('');
      setTaskDraft('');
      setDueDraft('');
      setInspector({ automationEvents: [], retrievedKnowledge: [] });
      await loadBootstrap();
      setStatusLine('Contexto zerado.');
      setAssistantState('idle');
    } catch (error) {
      setAssistantState('error');
      setStatusLine(error instanceof Error ? error.message : 'Falha ao zerar o contexto.');
    }
  }

  async function handleShutdown() {
    if (shutdownState === 'closing') {
      return;
    }

    setShutdownState('closing');
    setStatusLine('Encerrando o app local com seguranca...');

    try {
      const response = await fetch('/nova-core/shutdown', {
        method: 'POST',
      });

      if (!response.ok) {
        throw new Error('Nao consegui acionar o desligamento local.');
      }

      const deadline = Date.now() + 15000;
      while (Date.now() < deadline) {
        await wait(900);
        try {
          const probe = await fetch('/nova-core/bootstrap', { cache: 'no-store' });
          if (!probe.ok) {
            throw new Error('offline');
          }
        } catch {
          setShutdownState('closed');
          setStatusLine('App encerrado por completo.');
          return;
        }
      }

      setShutdownState('failed');
      setStatusLine('Nao consegui confirmar o fechamento completo.');
    } catch (error) {
      setShutdownState('failed');
      setStatusLine(error instanceof Error ? error.message : 'Falha ao fechar o app.');
    }
  }

  function openMenu(section: MenuSection) {
    setMenuSection(section);
    setMenuOpen(true);
  }

  const messages = activeSession?.messages ?? [];
  const assistantName = bootstrap?.profile.assistantName ?? 'Jarvis';
  const currentTitle = freshChat ? 'Novo chat' : activeSession?.title ?? 'Conversa nova';

  const menuMeta: Record<MenuSection, { title: string; count: number | string; hint: string }> = {
    history: {
      title: 'Historico de chat',
      count: bootstrap?.sessions.length ?? 0,
      hint: 'Retome conversas e contextos anteriores.',
    },
    shortcuts: {
      title: 'Atalhos',
      count: quickPrompts.length,
      hint: 'Prompts prontos para acelerar o fluxo.',
    },
    tone: {
      title: 'Tom do Jarvis',
      count: responseTraits.length,
      hint: 'Como ele conversa e sugere proximos passos.',
    },
    automations: {
      title: 'Automacoes',
      count: bootstrap?.automations.length ?? 0,
      hint: 'Rotinas e recaps automaticos ativos.',
    },
    context: {
      title: 'Contexto usado',
      count: inspector.retrievedKnowledge.length + inspector.automationEvents.length,
      hint: 'Base tecnica e acoes usadas na mensagem atual.',
    },
  };

  return (
    <main className={styles.shell}>
      <aside className={styles.leftRail}>
        <button
          type="button"
          className={styles.menuToggle}
          onClick={() => setMenuOpen((current) => !current)}
          aria-expanded={menuOpen}
          aria-controls="jarvis-drawer"
        >
          <span className={styles.menuGlyph} aria-hidden>
            <span />
            <span />
            <span />
          </span>
          <span className={styles.menuLabel}>Menu</span>
        </button>

        <div className={styles.railMark}>
          <span>J</span>
        </div>
      </aside>

      <section className={styles.workspace}>
        <header className={styles.workspaceHeader}>
          <div className={styles.headerMeta}>
            <p className={styles.kicker}>assistente ativo</p>
            <h2>{assistantName}</h2>
            <p className={styles.supportCopy}>Minimalista, direto e com o historico organizado fora do centro da conversa.</p>
          </div>
          <div className={styles.headerActions}>
            {deferredPrompt && (
              <button type="button" className={styles.primaryButton} onClick={handleInstall} style={{ background: 'var(--accent)', color: '#fff' }}>
                <span className="material-symbols-outlined" style={{ fontSize: '1.2rem', marginRight: '0.4rem' }}>install_desktop</span>
                Instalar Jarvis
              </button>
            )}
            <button type="button" className={styles.utilityButton} onClick={handleNewChat}>
              Novo chat
            </button>
            <button type="button" className={styles.dangerButton} onClick={() => void handleResetContext()}>
              Zerar contexto
            </button>
            <div className={styles.statusPill} data-state={assistantState}>
              <span className={styles.statusDot} />
              {statusLine}
            </div>
            <button type="button" className={styles.ghostButton} onClick={() => void handleShutdown()} disabled={shutdownState === 'closing'}>
              Fechar app
            </button>
          </div>
        </header>

        <div className={styles.chatStage}>
          <div className={styles.transcript}>
            {messages.length ? (
              messages.map((message) => (
                <article
                  key={message.id}
                  className={message.role === 'assistant' ? styles.assistantBubble : styles.userBubble}
                >
                  <p className={styles.bubbleRole}>{message.role === 'assistant' ? assistantName : 'Voce'}</p>
                  <div className={styles.bubbleContent}>{message.content || '...'}</div>
                </article>
              ))
            ) : (
              <div className={styles.heroState}>
                <p className={styles.kicker}>pronto para iniciar</p>
                <h3>Abra uma ideia e eu puxo o proximo passo.</h3>
                <p>O centro fica livre para a conversa. Historico e ferramentas auxiliares vivem no menu lateral.</p>
                <div className={styles.heroActions}>
                  <button type="button" className={styles.heroAction} onClick={() => openMenu('history')}>
                    Ver historico
                  </button>
                  <button type="button" className={styles.heroAction} onClick={() => openMenu('shortcuts')}>
                    Ver atalhos
                  </button>
                </div>
              </div>
            )}
            <div ref={transcriptEndRef} />
          </div>

          <form
            className={styles.composer}
            onSubmit={(event) => {
              event.preventDefault();
              void handleSend();
            }}
          >
            <div className={styles.composerTopline}>
              <span className={styles.composerBadge}>modo desenvolvimento</span>
              <span className={styles.composerHint}>{currentTitle}</span>
            </div>
            <textarea
              className={styles.input}
              value={draft}
              onChange={(event) => setDraft(event.target.value)}
              onKeyDown={(event) => {
                if (event.key === 'Enter' && !event.shiftKey) {
                  event.preventDefault();
                  void handleSend();
                }
              }}
              placeholder="Ex.: me sugira 3 caminhos para melhorar este app e escolha um"
              rows={3}
              disabled={shutdownState === 'closing'}
            />
            <div className={styles.composerFooter}>
              <p>
                Rotas internas em <code>/nova-core/*</code>.
              </p>
              <div style={{ display: 'flex', gap: '0.6rem', alignItems: 'center' }}>
                {assistantState === 'responding' ? (
                  <button type="button" className={styles.dangerButton} onClick={handleStop}>
                    <span className="material-symbols-outlined">stop</span>
                  </button>
                ) : (
                  <div className={styles.audioControls}>
                    <button 
                      type="button" 
                      className={styles.micButton} 
                      onClick={toggleListening}
                      data-active={isListening}
                      title={isListening ? "Ouvindo..." : "Clique para falar"}
                    >
                      <span className="material-symbols-outlined">{isListening ? 'mic_active' : 'mic'}</span>
                    </button>
                    <button 
                      type="button" 
                      className={styles.speakerButton}
                      onClick={() => setAutoSpeak(!autoSpeak)}
                      onDoubleClick={stopSpeaking}
                      data-active={autoSpeak}
                      title={autoSpeak ? "Voz ativada (Clique duplo para parar)" : "Voz desativada"}
                    >
                      <span className="material-symbols-outlined">{autoSpeak ? 'volume_up' : 'volume_off'}</span>
                    </button>
                    {autoSpeak && (
                      <button 
                        type="button" 
                        className={styles.stopButton} 
                        onClick={stopSpeaking}
                        title="Parar de falar"
                      >
                        <span className="material-symbols-outlined">block</span>
                      </button>
                    )}
                  </div>
                )}
                <button 
                  type="submit" 
                  className={styles.primaryButton} 
                  disabled={!draft.trim() || assistantState === 'responding' || shutdownState === 'closing'}
                  title="Enviar"
                >
                  <span className="material-symbols-outlined">send</span>
                </button>
              </div>
            </div>
          </form>
        </div>
      </section>

      <aside className={styles.rightRail}>
        <section className={`${styles.panel} ${styles.notesPanel}`}>
          <div className={styles.sectionHeader}>
            <h2>Memoria rapida</h2>
            <span>{bootstrap?.notes.length ?? 0}</span>
          </div>
          <form className={styles.stack} onSubmit={handleNoteSubmit}>
            <textarea
              className={styles.smallInput}
              placeholder="Salve uma nota curta."
              value={noteDraft}
              onChange={(event) => setNoteDraft(event.target.value)}
              rows={3}
              disabled={shutdownState === 'closing'}
            />
            <button type="submit" className={styles.secondaryButton} disabled={shutdownState === 'closing'}>
              Salvar nota
            </button>
          </form>
          <div className={styles.listScroll}>
            {(bootstrap?.notes ?? []).length ? (
              (bootstrap?.notes ?? []).map((note) => (
                <article key={note.id} className={styles.miniCard}>
                  <strong>{note.kind === 'memory' ? 'Memoria' : 'Ideia'}</strong>
                  <p>{note.content}</p>
                </article>
              ))
            ) : (
              <p className={styles.emptyCopy}>Nada salvo por enquanto.</p>
            )}
          </div>
        </section>

        <section className={`${styles.panel} ${styles.tasksPanel}`}>
          <div className={styles.sectionHeader}>
            <h2>Pendencias</h2>
            <span>{openTasks.length}</span>
          </div>
          <form className={styles.stack} onSubmit={handleTaskSubmit}>
            <input
              className={styles.smallInput}
              value={taskDraft}
              onChange={(event) => setTaskDraft(event.target.value)}
              placeholder="Nova tarefa curta"
              disabled={shutdownState === 'closing'}
            />
            <input
              className={styles.smallInput}
              type="datetime-local"
              value={dueDraft}
              onChange={(event) => setDueDraft(event.target.value)}
              disabled={shutdownState === 'closing'}
            />
            <button type="submit" className={styles.secondaryButton} disabled={shutdownState === 'closing'}>
              Criar tarefa
            </button>
          </form>
          <div className={styles.listScroll}>
            {(bootstrap?.tasks ?? []).slice(0, 6).length ? (
              (bootstrap?.tasks ?? []).slice(0, 6).map((task) => (
                <button key={task.id} type="button" className={styles.taskCard} onClick={() => void toggleTask(task)} disabled={shutdownState === 'closing'}>
                  <div>
                    <strong>{task.title}</strong>
                    <p>{task.dueAt ? new Date(task.dueAt).toLocaleString('pt-BR') : 'Sem horario definido'}</p>
                  </div>
                  <span data-done={task.status === 'done'}>{task.status === 'done' ? 'feito' : 'aberta'}</span>
                </button>
              ))
            ) : (
              <p className={styles.emptyCopy}>Sem pendencias abertas.</p>
            )}
          </div>
        </section>
      </aside>

      <div
        className={menuOpen ? styles.drawerBackdropVisible : styles.drawerBackdrop}
        onClick={() => setMenuOpen(false)}
        aria-hidden="true"
      />

      <aside id="jarvis-drawer" className={menuOpen ? `${styles.drawer} ${styles.drawerOpen}` : styles.drawer}>
        <div className={styles.drawerHeader}>
          <div>
            <p className={styles.kicker}>menu lateral</p>
            <h3 className={styles.drawerTitle}>Jarvis</h3>
            <p className={styles.drawerCopy}>Historico, atalhos e contexto auxiliar em uma vista limpa.</p>
          </div>
          <button type="button" className={styles.drawerClose} onClick={() => setMenuOpen(false)}>
            Fechar
          </button>
        </div>

        <section className={styles.drawerIntro}>
          <strong>{assistantName}</strong>
          <p>Minimalista, direto e sempre com um proximo passo util.</p>
        </section>

        <div className={styles.drawerTabs}>
          {menuItems.map((item) => (
            <button
              key={item.id}
              type="button"
              className={menuSection === item.id ? styles.drawerTabActive : styles.drawerTab}
              onClick={() => setMenuSection(item.id)}
            >
              {item.label}
            </button>
          ))}
        </div>

        <section className={styles.drawerContentPanel}>
          <div className={styles.drawerContentHeader}>
            <div>
              <h4>{menuMeta[menuSection].title}</h4>
              <p>{menuMeta[menuSection].hint}</p>
            </div>
            <span>{menuMeta[menuSection].count}</span>
          </div>

          <div className={styles.drawerContentScroll}>
            {menuSection === 'history' && (
              <div className={styles.drawerStack}>
                {(bootstrap?.sessions ?? []).map((session) => (
                  <button
                    key={session.id}
                    type="button"
                    className={session.id === activeSession?.id && !freshChat ? styles.sessionItemActive : styles.sessionItem}
                    onClick={() => {
                      setFreshChat(false);
                      setMenuOpen(false);
                      startTransition(() => void loadBootstrap(session.id));
                    }}
                  >
                    <strong>{session.title}</strong>
                    <span>{session.messageCount} mensagens</span>
                  </button>
                ))}
                {!bootstrap?.sessions.length && <p className={styles.emptyCopy}>Ainda nao ha conversas salvas.</p>}
              </div>
            )}

            {menuSection === 'shortcuts' && (
              <div className={styles.drawerStack}>
                {quickPrompts.map((prompt) => (
                  <button
                    key={prompt}
                    type="button"
                    className={styles.chip}
                    onClick={() => {
                      setDraft(prompt);
                      setMenuOpen(false);
                    }}
                  >
                    {prompt}
                  </button>
                ))}
              </div>
            )}

            {menuSection === 'tone' && (
              <div className={styles.drawerStack}>
                {responseTraits.map((trait) => (
                  <article key={trait.title} className={styles.featureCard}>
                    <strong>{trait.title}</strong>
                    <p>{trait.body}</p>
                  </article>
                ))}
              </div>
            )}

            {menuSection === 'automations' && (
              <div className={styles.drawerStack}>
                {(bootstrap?.automations ?? []).map((automation) => (
                  <article key={automation.id} className={styles.miniCard}>
                    <strong>{automation.label}</strong>
                    <p>{automation.description}</p>
                    <small>
                      {automation.status} · {automation.cadence}
                    </small>
                  </article>
                ))}
              </div>
            )}

            {menuSection === 'context' && (
              <div className={styles.drawerStack}>
                {inspector.automationEvents.length > 0 && (
                  <article className={styles.miniCard}>
                    <strong>Acoes nesta mensagem</strong>
                    <p>{inspector.automationEvents.join(' · ')}</p>
                  </article>
                )}
                {inspector.retrievedKnowledge.length > 0 ? (
                  inspector.retrievedKnowledge.map((item) => (
                    <article key={item} className={styles.miniCard}>
                      <strong>Base tecnica</strong>
                      <p>{item}</p>
                    </article>
                  ))
                ) : (
                  <p className={styles.emptyCopy}>O contexto tecnico aparece aqui quando ajudar.</p>
                )}
              </div>
            )}
          </div>
        </section>
      </aside>

      {(isPending || assistantState === 'loading') && <div className={styles.cornerGlow} />}

      {shutdownState !== 'idle' && (
        <div className={styles.shutdownOverlay}>
          <div className={styles.shutdownCard}>
            <p className={styles.kicker}>encerramento local</p>
            <h3>
              {shutdownState === 'closing'
                ? 'Fechando o app com confirmacao real da porta local...'
                : shutdownState === 'closed'
                  ? 'Tudo foi encerrado.'
                  : 'Nao consegui confirmar o fechamento completo.'}
            </h3>
            <p>
              {shutdownState === 'closed'
                ? 'A porta 3217 nao respondeu mais. Pode fechar esta aba e, quando quiser, reabrir pelo abrir-atelier.cmd.'
                : shutdownState === 'failed'
                  ? 'Se quiser garantir manualmente, use o atalho fechar-atelier.cmd ou npm run fechar.'
                  : 'Aguarde alguns segundos enquanto o launcher derruba o servidor e verifica se ele realmente saiu do ar.'}
            </p>
          </div>
        </div>
      )}
    </main>
  );
}





