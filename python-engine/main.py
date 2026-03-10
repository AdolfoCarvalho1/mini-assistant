import os
import json
import logging
from fastapi import FastAPI, HTTPException
from pydantic import BaseModel
from typing import List, Optional
import ollama
from dotenv import load_dotenv

# Módulos internos
from tools import tools_schema, execute_tool
from router import route_message, get_registry, TOOL_MODEL, ModelSpec

load_dotenv(dotenv_path="../.env")

logging.basicConfig(level=logging.INFO, format="%(asctime)s [%(levelname)s] %(message)s")

app = FastAPI(title="Mini-Assistant Python Engine")

# ---------------------------------------------------------------------------
# Schemas
# ---------------------------------------------------------------------------

class ChatMessage(BaseModel):
    role: str
    content: str

class ChatRequest(BaseModel):
    model: str = "gemma3:4b"       # Fallback — o router pode sobrescrever
    messages: List[ChatMessage]
    stream: bool = True

# ---------------------------------------------------------------------------
# Endpoints
# ---------------------------------------------------------------------------

@app.get("/")
async def root():
    return {"status": "online", "engine": "Python (FastAPI)", "router": "multi-model"}

@app.get("/api/models")
async def list_models():
    """Retorna os modelos disponíveis no registro."""
    registry = get_registry()
    return {
        "tool_model": TOOL_MODEL,
        "specialists": [
            {"id": m.id, "name": m.name, "ollama_tag": m.ollama_tag, "description": m.description}
            for m in registry
        ]
    }

@app.post("/api/chat")
async def chat_endpoint(request: ChatRequest):
    try:
        messages_dict = [m.model_dump() for m in request.messages]
        
        # Extrair a última mensagem do usuário para roteamento
        user_message = ""
        for msg in reversed(messages_dict):
            if msg["role"] == "user":
                user_message = msg["content"]
                break
        
        # ---------------------------------------------------------------
        # ETAPA 1: Tool Calling (analisador decide se precisa de tools)
        # ---------------------------------------------------------------
        logging.info(f"[ROUTER] Etapa 1 — Analisando necessidade de tools...")
        
        # Inserimos uma instrução de sistema rigorosa para evitar falsos positivos
        router_instruction = {
            "role": "system", 
            "content": "Você é um analisador de ferramentas. Chame 'search_product_price' EXCLUSIVAMENTE se o usuário quiser saber PREÇOS, VALORES ou onde COMPRAR um item físico. Para perguntas gerais, dúvidas técnicas, código ou saudações, NÃO use ferramentas. Seja extremamente conservador."
        }
        
        tool_response = ollama.chat(
            model=TOOL_MODEL,
            messages=[router_instruction] + messages_dict,
            tools=tools_schema,
            stream=False
        )
        
        events_log = []
        has_tools = False
        
        if tool_response.get("message", {}).get("tool_calls"):
            has_tools = True
            tool_calls = tool_response["message"]["tool_calls"]
            messages_dict.append(tool_response["message"])
            
            for tool_call in tool_calls:
                # Montar objeto compatível com execute_tool
                class ToolObj: pass
                tc = ToolObj()
                tc.function = ToolObj()
                tc.function.name = tool_call.function.name
                tc.function.arguments = tool_call.function.arguments
                
                tool_result = await execute_tool(tc)
                events_log.append(f"Executou {tool_call.function.name}")
                logging.info(f"[TOOLS] {tool_call.function.name} → OK")
                
                messages_dict.append({
                    "role": "tool",
                    "content": tool_result
                })
        
        # ---------------------------------------------------------------
        # ETAPA 2: Roteamento — qual especialista responde?
        # ---------------------------------------------------------------
        chosen: ModelSpec = route_message(user_message, use_llm_router=False)
        logging.info(f"[ROUTER] Etapa 2 — Modelo escolhido: {chosen.name} ({chosen.ollama_tag})")
        
        # Injetar system prompt do especialista se existir
        if chosen.system_prompt:
            messages_dict.insert(0, {"role": "system", "content": chosen.system_prompt})
        
        # ---------------------------------------------------------------
        # ETAPA 3: Gerar resposta final com o especialista
        # ---------------------------------------------------------------
        logging.info(f"[ROUTER] Etapa 3 — Gerando resposta com {chosen.ollama_tag}...")
        
        if has_tools:
            final_response = ollama.chat(
                model=chosen.ollama_tag,
                messages=messages_dict,
                stream=request.stream
            )
        else:
            final_response = ollama.chat(
                model=chosen.ollama_tag,
                messages=messages_dict,
                stream=request.stream
            )
        
        if request.stream:
            from fastapi.responses import StreamingResponse
            
            async def generate():
                # Meta: informar ao frontend qual modelo foi usado e quais tools foram executadas
                meta_payload = {
                    "type": "meta",
                    "automationEvents": events_log,
                    "routedTo": chosen.id,
                    "routedToName": chosen.name,
                    "routedToModel": chosen.ollama_tag
                }
                yield json.dumps(meta_payload) + "\n"
                
                for chunk in final_response:
                    content = chunk.get("message", {}).get("content", "")
                    yield json.dumps({
                        "message": {"content": content},
                        "done": False,
                        "type": "token",
                        "value": content
                    }) + "\n"
                
                yield json.dumps({"type": "done", "done": True}) + "\n"
                
            return StreamingResponse(generate(), media_type="application/x-ndjson")
        else:
            return {
                "message": {"content": final_response['message']['content']},
                "routedTo": chosen.id,
            }
            
    except Exception as e:
        logging.error(f"[ERROR] {str(e)}")
        raise HTTPException(status_code=500, detail=str(e))

if __name__ == "__main__":
    import uvicorn
    uvicorn.run(app, host="127.0.0.1", port=8000)
