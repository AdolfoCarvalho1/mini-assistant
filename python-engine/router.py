"""
Router de Modelos — Orquestrador Multi-Especialista
====================================================
Analisa a intenção do usuário e direciona para o modelo mais apto.

Fluxo:
  1. functiongemma  → Decide se precisa chamar tools (save_note, create_task, etc.)
  2. Router          → Classifica a categoria do pedido
  3. Modelo Especialista → Gera a resposta final

Extensível: basta adicionar um novo ModelSpec no REGISTRY.
"""

import ollama
import json
import logging
from dataclasses import dataclass, field
from typing import List, Optional, Dict, Any

# ---------------------------------------------------------------------------
# Registro de Modelos
# ---------------------------------------------------------------------------

@dataclass
class ModelSpec:
    """Define um modelo especialista disponível no sistema."""
    id: str                          # Identificador único (ex: "code")
    ollama_tag: str                  # Tag do modelo no Ollama (ex: "codegemma")
    name: str                        # Nome amigável
    description: str                 # Descrição curta do que ele faz
    keywords: List[str]              # Palavras-chave para roteamento
    system_prompt: str = ""          # System prompt personalizado (opcional)
    is_active: bool = True           # Se está ativo no sistema

# Registro central — adicione novos modelos aqui
REGISTRY: List[ModelSpec] = [
    ModelSpec(
        id="general",
        ollama_tag="gemma3:4b",
        name="Jarvis General",
        description="Conversa geral, criatividade, planejamento e respostas do dia a dia.",
        keywords=["conversa", "ideias", "planejamento", "opnião", "sugira", "explica",
                  "ajuda", "recomende", "geral", "bom dia", "boa noite", "oi", "ola",
                  "como vai", "tudo bem"],
        system_prompt="",  # Usa o system prompt padrão do Jarvis
    ),
    ModelSpec(
        id="code",
        ollama_tag="codegemma",
        name="Jarvis Code",
        description="Geração de código, debugging, implementação técnica e arquitetura de software.",
        keywords=["código", "codigo", "programa", "função", "funcao", "bug", "erro",
                  "debug", "python", "javascript", "typescript", "react", "html", "css",
                  "api", "sql", "git", "deploy", "docker", "script", "algoritmo",
                  "implementa", "cria um", "escreve um", "refatora", "otimiza",
                  "import", "class", "def ", "function", "const ", "let ", "var "],
    ),
    ModelSpec(
        id="shield",
        ollama_tag="shieldgemma",
        name="Jarvis Shield",
        description="Análise de segurança, moderação de conteúdo e verificação de riscos.",
        keywords=["segurança", "seguranca", "vulnerabilidade", "risco", "ataque",
                  "injeção", "injecao", "xss", "csrf", "sql injection", "pentest",
                  "firewall", "criptografia", "hash", "token", "senha", "password",
                  "autenticação", "autenticacao", "autorização", "autorizacao",
                  "malware", "phishing", "scan", "auditoria", "compliance",
                  "é seguro", "e seguro", "protege", "moderação", "moderacao"],
    ),
]

# Modelo fixo para decisão de tools
TOOL_MODEL = "functiongemma"

# ---------------------------------------------------------------------------
# Motor de Roteamento
# ---------------------------------------------------------------------------

def get_registry() -> List[ModelSpec]:
    """Retorna todos os modelos ativos no registro."""
    return [m for m in REGISTRY if m.is_active]

def get_model_by_id(model_id: str) -> Optional[ModelSpec]:
    """Busca um modelo pelo ID."""
    for m in REGISTRY:
        if m.id == model_id:
            return m
    return None

def route_by_keywords(message: str) -> ModelSpec:
    """
    Roteamento por palavras-chave.
    Retorna o modelo com mais keywords presentes na mensagem.
    Fallback: modelo 'general'.
    """
    message_lower = message.lower()
    
    best_match: Optional[ModelSpec] = None
    best_score = 0
    
    for spec in get_registry():
        if spec.id == "general":
            continue  # general é o fallback
            
        score = sum(1 for kw in spec.keywords if kw in message_lower)
        if score > best_score:
            best_score = score
            best_match = spec
    
    # Se nenhum especialista marcou pontos, usa o general
    if best_score == 0 or best_match is None:
        return get_model_by_id("general") or REGISTRY[0]
    
    return best_match

def route_by_llm(message: str) -> ModelSpec:
    """
    Roteamento inteligente usando o próprio LLM (functiongemma).
    Pede ao modelo para classificar a intenção do pedido.
    Fallback para keywords se o LLM não responder direito.
    """
    available = get_registry()
    options = "\n".join([f"- {m.id}: {m.description}" for m in available])
    
    classification_prompt = f"""Você é um roteador de mensagens. Classifique a mensagem do usuário em UMA das categorias abaixo.
Responda APENAS com o id da categoria, nada mais.

Categorias:
{options}

Mensagem do usuário: "{message}"

Categoria:"""

    try:
        response = ollama.chat(
            model=TOOL_MODEL,
            messages=[{"role": "user", "content": classification_prompt}],
            stream=False,
        )
        
        raw_answer = response.get("message", {}).get("content", "").strip().lower()
        
        # Tenta encontrar o ID da categoria na resposta
        for spec in available:
            if spec.id in raw_answer:
                logging.info(f"Router LLM classificou como: {spec.id} ({spec.name})")
                return spec
        
        # Fallback para keywords
        logging.info("Router LLM não retornou categoria válida, usando keywords.")
        return route_by_keywords(message)
        
    except Exception as e:
        logging.warning(f"Router LLM falhou ({e}), usando keywords.")
        return route_by_keywords(message)

def route_message(message: str, use_llm_router: bool = False) -> ModelSpec:
    """
    Ponto de entrada principal do roteamento.
    
    Args:
        message: A mensagem do usuário
        use_llm_router: Se True, usa o LLM para classificar (mais lento, mais preciso).
                        Se False, usa keywords (mais rápido, bom o suficiente na maioria dos casos).
    """
    if use_llm_router:
        return route_by_llm(message)
    return route_by_keywords(message)
