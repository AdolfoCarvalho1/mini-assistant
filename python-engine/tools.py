import os
import uuid
from datetime import datetime
import json
import logging
import aiosqlite

# Web Scraping
from scraper import search_product_price, browse_url

DB_PATH = "../data/store.db"

# Format to ISO 8601 string, similar to node's Date().toISOString()
def get_iso_stamp():
    return datetime.utcnow().isoformat() + "Z"

def make_id(prefix: str) -> str:
    return f"{prefix}_{uuid.uuid4().hex[:8]}"

async def save_note(content: str, kind: str = "memory") -> str:
    """
    Saves a short note, memory, preference, or idea to the user's permanent context.
    Use this when the user explicitly asks you to remember something or save an idea.
    """
    note_id = make_id("note")
    created_at = get_iso_stamp()
    
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "INSERT INTO Note (id, content, kind, createdAt) VALUES (?, ?, ?, ?)",
            (note_id, content, kind, created_at)
        )
        
        # Opcional: Acionar a "automação" atualizando o lastRunAt
        await db.execute(
            "UPDATE Automation SET lastRunAt = ? WHERE id = 'memory-capture'",
            (created_at,)
        )
        
        await db.commit()
    
    logging.info(f"Nota salva: {content}")
    return json.dumps({"status": "success", "message": "Nota salva com sucesso.", "note_id": note_id})

async def create_task(title: str, due_at: str = None) -> str:
    """
    Creates a new pending task or reminder in the user's open task list.
    Use this when the user asks you to remind them of something or create a task.
    due_at can be an ISO date string or None.
    """
    task_id = make_id("task")
    now = get_iso_stamp()
    status = "open"
    source = "chat"
    
    async with aiosqlite.connect(DB_PATH) as db:
        await db.execute(
            "INSERT INTO Task (id, title, status, dueAt, source, createdAt, updatedAt) VALUES (?, ?, ?, ?, ?, ?, ?)",
            (task_id, title, status, due_at, source, now, now)
        )
        
        # Opcional: Acionar a "automação" atualizando o lastRunAt
        await db.execute(
            "UPDATE Automation SET lastRunAt = ? WHERE id = 'task-radar'",
            (now,)
        )
        
        await db.commit()
    
    logging.info(f"Tarefa criada: {title}")
    return json.dumps({"status": "success", "message": f"Tarefa '{title}' criada com sucesso.", "task_id": task_id})

# Definições das tools para o formato da API (Ollama / OpenAI)
tools_schema = [
    {
        "type": "function",
        "function": {
            "name": "save_note",
            "description": "Salva uma nota, ideia ou preferência permanente na memória do assistente. Sempre use para registrar fatos que não devem ser esquecidos.",
            "parameters": {
                "type": "object",
                "properties": {
                    "content": {
                        "type": "string",
                        "description": "O conteúdo da nota, fato ou detalhe a ser salvo."
                    },
                    "kind": {
                        "type": "string",
                        "description": "Tipo da nota. Pode ser apenas 'memory' ou 'idea'. O padrão é 'memory'."
                    }
                },
                "required": ["content"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "create_task",
            "description": "Cria uma nova tarefa pendente ou lembrete.",
            "parameters": {
                "type": "object",
                "properties": {
                    "title": {
                        "type": "string",
                        "description": "O título ou descrição curta da tarefa."
                    },
                    "due_at": {
                        "type": "string",
                        "description": "Data e hora ISO 8601 (opcional) de quando a tarefa vence."
                    }
                },
                "required": ["title"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "search_product_price",
            "description": "Pesquisa o preço real de um produto. Use APENAS quando o usuário perguntar explicitamente sobre PREÇOS, VALORES ou onde COMPRAR um produto físico.",
            "parameters": {
                "type": "object",
                "properties": {
                    "query": {
                        "type": "string",
                        "description": "Nome exato do produto (ex: 'PlayStation 5', 'Monitor 4k LG')"
                    },
                    "site": {
                        "type": "string",
                        "description": "Site preferencial: 'google', 'mercadolivre' ou 'amazon'."
                    }
                },
                "required": ["query"]
            }
        }
    },
    {
        "type": "function",
        "function": {
            "name": "browse_url",
            "description": "Acessa uma URL específica fornecida pelo usuário. Use APENAS se houver um link no prompt ou pedido direto para ler uma página externa.",
            "parameters": {
                "type": "object",
                "properties": {
                    "url": {
                        "type": "string",
                        "description": "URL completa (ex: https://portal.com/noticia)"
                    }
                },
                "required": ["url"]
            }
        }
    }
]

async def execute_tool(tool_call) -> str:
    """
    Mapeia e executa a função baseada no nome da tool.
    Espera receber o objeto tool_call gerado pelo Ollama.
    """
    name = tool_call.function.name
    
    # As vezes as libs lidam com os agumentos de tool_calls de forma divergente, 
    # aqui usaremos hasattr porque python dictionaries ou models parseiam dependendo da lib.
    if hasattr(tool_call.function, 'arguments'):
        args = tool_call.function.arguments
        if isinstance(args, str):
            args = json.loads(args)
    else:
        args = {}
        
    try:
        if name == "save_note":
            content = args.get("content")
            kind = args.get("kind", "memory")
            return await save_note(content, kind)
            
        elif name == "create_task":
            title = args.get("title")
            due_at = args.get("due_at")
            return await create_task(title, due_at)
            
        elif name == "search_product_price":
            query = args.get("query")
            site = args.get("site", "google")
            return await search_product_price(query, site)
            
        elif name == "browse_url":
            url = args.get("url")
            return await browse_url(url)
            
        else:
            return json.dumps({"error": f"Tool desconhecida: {name}"})
            
    except Exception as e:
        return json.dumps({"error": str(e)})
