import { readFile, readdir } from 'node:fs/promises';
import path from 'node:path';

const knowledgeRoot = path.join(process.cwd(), 'knowledge');

type KnowledgeDocument = {
  id: string;
  title: string;
  body: string;
  category: string;
};

let cache: KnowledgeDocument[] | null = null;

async function walk(dir: string): Promise<string[]> {
  const entries = await readdir(dir, { withFileTypes: true });
  const nested = await Promise.all(
    entries.map((entry) => {
      const fullPath = path.join(dir, entry.name);
      return entry.isDirectory() ? walk(fullPath) : [fullPath];
    }),
  );

  return nested.flat();
}

async function loadDocuments() {
  if (cache) {
    return cache;
  }

  const files = await walk(knowledgeRoot);
  const docs = await Promise.all(
    files
      .filter((file) => file.endsWith('.md'))
      .map(async (file) => {
        const body = await readFile(file, 'utf8');
        return {
          id: path.relative(knowledgeRoot, file),
          title: path.basename(file, '.md').replace(/-/g, ' '),
          body,
          category: path.dirname(path.relative(knowledgeRoot, file)),
        } satisfies KnowledgeDocument;
      }),
  );

  cache = docs;
  return docs;
}

function scoreDocument(query: string, document: KnowledgeDocument) {
  const tokens = query
    .toLowerCase()
    .split(/[^a-z0-9à-ÿ]+/i)
    .filter((token) => token.length > 2);

  return tokens.reduce((score, token) => {
    const haystack = `${document.title} ${document.body}`.toLowerCase();
    return haystack.includes(token) ? score + 1 : score;
  }, 0);
}

export async function searchKnowledge(query: string, limit = 3) {
  const docs = await loadDocuments();
  return docs
    .map((document) => ({
      ...document,
      score: scoreDocument(query, document),
    }))
    .filter((document) => document.score > 0)
    .sort((a, b) => b.score - a.score)
    .slice(0, limit)
    .map((document) => ({
      id: document.id,
      title: document.title,
      category: document.category,
      excerpt: document.body.slice(0, 520),
    }));
}
