const baseUrl = process.env.PYTHON_ENGINE_URL ?? 'http://127.0.0.1:8000';
const model = process.env.OLLAMA_MODEL ?? 'gemma3:4b';

export async function streamFromOllama(input: {
  systemPrompt: string;
  history: Array<{ role: 'user' | 'assistant'; content: string }>;
  onToken: (token: string) => void;
}) {
  const response = await fetch(`${baseUrl}/api/chat`, {
    method: 'POST',
    headers: {
      'Content-Type': 'application/json',
    },
    body: JSON.stringify({
      model,
      stream: true,
      options: {
        temperature: 0.88,
        top_p: 0.9,
        repeat_penalty: 1.05,
        num_predict: 110,
        num_ctx: 8192,
      },
      messages: [
        { role: 'system', content: input.systemPrompt },
        ...input.history,
      ],
    }),
    cache: 'no-store',
  });

  if (!response.ok || !response.body) {
    const details = await response.text().catch(() => 'Sem detalhes');
    throw new Error(`Falha ao conversar com o Ollama: ${details}`);
  }

  const decoder = new TextDecoder();
  const reader = response.body.getReader();
  let buffer = '';
  let fullResponse = '';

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

      const payload = JSON.parse(line) as {
        done?: boolean;
        message?: { content?: string };
      };

      const token = payload.message?.content ?? '';
      if (token) {
        fullResponse += token;
        input.onToken(token);
      }
    }
  }

  return fullResponse.trim();
}



