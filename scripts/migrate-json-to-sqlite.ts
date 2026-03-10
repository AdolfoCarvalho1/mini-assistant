import { readFileSync, existsSync } from 'node:fs';
import path from 'node:path';
import { PrismaClient } from '@prisma/client';

const prisma = new PrismaClient();
const dataDir = path.join(process.cwd(), 'data');
const storePath = path.join(dataDir, 'store.json');

async function main() {
  if (!existsSync(storePath)) {
    console.log('Nenhum store.json encontrado. Nada para migrar.');
    return;
  }

  console.log('Lendo store.json...');
  const raw = readFileSync(storePath, 'utf8');
  const store = JSON.parse(raw);

  // Profile
  if (store.profile) {
    const existingProfile = await prisma.profile.findFirst();
    if (!existingProfile) {
      console.log('Migrando Profile...');
      await prisma.profile.create({
        data: {
          displayName: store.profile.displayName || 'Adolf',
          assistantName: store.profile.assistantName || 'Jarvis',
          tone: store.profile.tone || 'criativo, sugestivo, claro e direto',
          preferences: JSON.stringify(store.profile.preferences || []),
        },
      });
    }
  }

  // Sessions e Messages
  if (store.sessions && Array.isArray(store.sessions)) {
    console.log(`Migrando ${store.sessions.length} sessões...`);
    for (const session of store.sessions) {
      await prisma.session.upsert({
        where: { id: session.id },
        update: {},
        create: {
          id: session.id,
          title: session.title,
          createdAt: session.createdAt,
          updatedAt: session.updatedAt,
          recap: session.recap || '',
        },
      });

      if (session.messages && Array.isArray(session.messages)) {
        for (const msg of session.messages) {
          await prisma.message.upsert({
            where: { id: msg.id },
            update: {},
            create: {
              id: msg.id,
              role: msg.role,
              content: msg.content,
              createdAt: msg.createdAt,
              sessionId: session.id,
            },
          });
        }
      }
    }
  }

  // Notes
  if (store.notes && Array.isArray(store.notes)) {
    console.log(`Migrando ${store.notes.length} notas...`);
    for (const note of store.notes) {
      await prisma.note.upsert({
        where: { id: note.id },
        update: {},
        create: {
          id: note.id,
          content: note.content,
          kind: note.kind,
          createdAt: note.createdAt,
        },
      });
    }
  }

  // Tasks
  if (store.tasks && Array.isArray(store.tasks)) {
    console.log(`Migrando ${store.tasks.length} tarefas...`);
    for (const task of store.tasks) {
      await prisma.task.upsert({
        where: { id: task.id },
        update: {},
        create: {
          id: task.id,
          title: task.title,
          status: task.status,
          dueAt: task.dueAt,
          source: task.source,
          createdAt: task.createdAt,
          updatedAt: task.updatedAt,
        },
      });
    }
  }

  // Automations
  if (store.automations && Array.isArray(store.automations)) {
    console.log(`Migrando ${store.automations.length} automações...`);
    for (const auto of store.automations) {
      await prisma.automation.upsert({
        where: { id: auto.id },
        update: {
          status: auto.status,
          lastRunAt: auto.lastRunAt,
        },
        create: {
          id: auto.id,
          label: auto.label,
          description: auto.description,
          status: auto.status,
          cadence: auto.cadence,
          lastRunAt: auto.lastRunAt,
        },
      });
    }
  }

  console.log('Migração concluída com sucesso!');
}

main()
  .catch((e) => {
    console.error(e);
    process.exit(1);
  })
  .finally(async () => {
    await prisma.$disconnect();
  });
