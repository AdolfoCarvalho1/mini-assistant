# API design

Title: API design
Problem it solves: cria contratos claros entre frontend e backend.
Core idea: endpoints previsiveis, validacao explicita e respostas consistentes.
When to use: quando voce estiver montando rotas do assistente ou explicando comunicacao cliente-servidor.
Common pitfalls: misturar regra de negocio com transporte, respostas sem padrao, erros vagos.
Small example: usar `POST /_core/nova/chat` para streaming e `GET /_core/nova/bootstrap` para hidratar a interface.
