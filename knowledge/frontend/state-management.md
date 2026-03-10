# State management

Title: State management
Problem it solves: mantem a UI coerente enquanto dados locais e remotos mudam.
Core idea: separar estado de interface, estado do servidor e estado derivado.
When to use: chats com streaming, paineis laterais, tarefas e memorias.
Common pitfalls: duplicar fontes de verdade, rerenderizar toda a arvore por token, esconder estados de carregamento.
Small example: manter o stream atual em estado local e sincronizar a sessao completa no fim da resposta.
