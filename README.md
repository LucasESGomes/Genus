<p align="center">
  <picture>
    <source media="(prefers-color-scheme: dark)" srcset="docs/brand/genus-logo-escuro.svg">
    <img src="docs/brand/genus-logo.svg" alt="Genus" width="320">
  </picture>
</p>

<p align="center">
  <strong>RH com ponto eletrônico REP-P (Portaria MTP 671/2021) e reconhecimento facial.</strong>
</p>

<p align="center">
  <a href="https://github.com/tavinv/genus/actions/workflows/ci-cd.yml"><img src="https://github.com/tavinv/genus/actions/workflows/ci-cd.yml/badge.svg" alt="CI/CD"></a>
</p>

O Genus é um SaaS multi-empresa: um celular, tablet ou computador com câmera vira totem de ponto, o rosto identifica o colaborador e o RH trabalha sobre essas marcações em um portal web, com escalas, apuração, banco de horas, atestados, férias e fechamento do mês.

> [!NOTE]
> **Projeto em desenvolvimento.** O que ainda falta está em [O que ainda não existe](#o-que-ainda-não-existe).

## Sumário

- [O que já existe](#o-que-já-existe)
- [O que ainda não existe](#o-que-ainda-não-existe)
- [Arquitetura](#arquitetura)
- [Stack](#stack)
- [Como rodar](#como-rodar)
- [Estrutura do repositório](#estrutura-do-repositório)
- [Regras do projeto](#regras-do-projeto)
- [Documentação](#documentação)

## O que já existe

| Área | O que faz |
|---|---|
| **Ponto** | Reconhecimento facial com prova de vida, totem web (`/totem`), NSR e hash encadeado por estabelecimento, verificação da cadeia e reenvio de batidas pendentes |
| **Cadastros** | Estabelecimentos, setores, cargos, centros de custo, colaboradores, convites de acesso e cadastro do rosto no totem (CPF e PIN) |
| **Jornada** | Escalas, feriados, apuração do dia, banco de horas, ajustes e abonos |
| **Ausências** | Atestados (análise por regras e IA, que só sugere; quem decide é o RH), afastamentos e férias |
| **Fechamento** | Fechar e reabrir a competência, espelho de ponto e ciência do colaborador |
| **Gestão** | Visão geral com indicadores e alertas, totens e calibração, revisão de tentativas reprovadas |
| **Colaborador** | Portal no celular (`/me`): espelho, férias e atestados |
| **Plataforma** | Painel do super admin (`/admin`): empresas, acessos, auditoria, reconhecimento e saúde do sistema |

## O que ainda não existe

- App do coletor (React Native/Expo) com registro **sem internet**.
- Comprovante em PDF com QR, **AFD**, **AEJ** e assinatura digital ICP-Brasil (serviço `signer`).
- Consumidores da fila `post-punch`, que vão gerar o que vem depois da batida.
- Armazenamento em S3 e PDF assinado do espelho.
- No portal: calendário de férias por setor, usuários e configurações da empresa mostram "Em breve" quando ligados à api real; a tela de relatórios é uma prévia.

Regras trabalhistas e decisões ainda não validadas aparecem na documentação como **[A CONFIRMAR]**.

## Arquitetura

```mermaid
flowchart LR
  totem["Totem web"] --> coletor["collector-api<br/>:3001"]
  portal["Portal web<br/>Next.js :3000"] --> api["api do RH<br/>:3002"]
  portal -. serve a página .-> totem

  coletor --> engine["face-engine<br/>:8001"]
  coletor --> arp[("Postgres · arp<br/>fiscal")]
  coletor -- fila punches --> valkey[["Valkey"]]
  valkey --> core["rep-core<br/>NSR e hash"]
  core --> arp
  jobs["jobs<br/>resgate"] --> valkey
  arp -. pendentes .-> jobs

  api --> app[("Postgres · app<br/>operacional")]
  api -. somente leitura .-> arp
  api --> engine
  coletor -. somente leitura .-> app
```

1. A **collector-api** identifica o rosto no `face-engine`, grava a batida em `entradas` e, depois do COMMIT, publica na fila `punches`.
2. O **rep-core** atribui NSR e hash em uma transação com trava por estabelecimento. É o único que escreve nos registros fiscais.
3. Os **jobs** republicam o que ficou pendente: o Postgres é a fonte da verdade, a fila só transporta.
4. A **api do RH** lê as batidas com papel somente leitura e guarda tudo o que é tratamento no banco `app`. A marcação original não muda.

Detalhes em [`docs/architecture/02-arquitetura.md`](docs/architecture/02-arquitetura.md).

## Stack

| Camada | Tecnologia |
|---|---|
| APIs e workers | Node.js 24, TypeScript, Fastify 5, Zod |
| Banco | PostgreSQL com dois bancos lógicos (`arp` e `app`); Drizzle no `app`, SQL puro no `rep-core` |
| Fila | BullMQ sobre Valkey, com outbox no Postgres |
| Portal | Next.js 15, React 19, Tailwind 4, shadcn/ui, Better Auth |
| Motor facial | Python 3.11, FastAPI, InsightFace (SCRFD + ArcFace) e MiniFASNet via ONNX Runtime |
| Testes | Vitest, Testcontainers, pytest, Postman CLI |
| Entrega | Docker Compose, GitHub Actions, GHCR e Easypanel |

## Como rodar

### Só o portal, com dados fictícios

Não precisa de Docker nem de banco.

```bash
pnpm install
cp apps/portal/.env.example apps/portal/.env.local   # deixe NEXT_PUBLIC_USE_MOCKS=true
pnpm --filter @genus/portal dev                      # http://localhost:3000
```

Entre com `rh@exemplo.test` e qualquer senha. Os outros perfis estão em [`apps/portal/README.md`](apps/portal/README.md).

### Projeto inteiro

Requisitos: **Node.js 24** (`.nvmrc`), **pnpm 10** e **Docker** com Compose v2.

```bash
pnpm install
pnpm setup:dev                  # só na primeira vez: gera os arquivos .env com senhas locais
docker compose up -d --build
docker compose ps               # espere tudo ficar "healthy"
```

A primeira subida baixa os modelos do motor facial e leva alguns minutos.

| Serviço | Endereço |
|---|---|
| Portal | http://localhost:3000 |
| API do coletor | http://localhost:3001 |
| API do RH | http://localhost:3002 |
| Motor facial | http://localhost:8001 |

No Docker, o portal sobe em modo de demonstração. Para ligá-lo à api, defina `NEXT_PUBLIC_USE_MOCKS=false` no `.env` da raiz e rode o `up --build` de novo. Usuários, dados de exemplo, primeira batida, Swagger e Postman estão no guia [`docs/desenvolvimento.md`](docs/desenvolvimento.md).

### Verificações

```bash
pnpm -r typecheck
pnpm -r lint
pnpm -r test                    # exige Docker (Testcontainers)
pnpm postman:test               # exige o Postman CLI
```

## Estrutura do repositório

```
apps/
  portal/          Portal web: RH, colaborador, totem e super admin
  api/             API do RH (banco app)
  collector-api/   API do coletor: reconhece o rosto e recebe a batida
  rep-core/        NSR, hash encadeado e outbox (banco arp)
  jobs/            Republica o que ficou pendente
packages/
  shared/          Contratos Zod, relógio, logger e criptografia
  queue/           Filas BullMQ
services/
  face-engine/     Motor facial em Python
db/                Papéis, bancos e migrations do arp
bench/             Benchmark de capacidade do motor facial
tests/e2e/         Testes ponta a ponta
postman/           Coleções e environments
docs/              Contexto legal, arquitetura, convenções e guias
```

## Regras do projeto

- **Portaria 671:** o sistema nunca bloqueia uma marcação e nenhuma tela edita ou apaga uma. O RH acrescenta justificativas e abonos em registros separados.
- **Multi-empresa:** toda consulta filtra pela conta, que vem da sessão ou da credencial do aparelho.
- **LGPD:** biometria e saúde são dados sensíveis. Os dados faciais são cifrados, nada disso vai para o log e o CID é restrito ao RH.
- **Idioma:** banco, documentação e mensagens em português; código, rotas e eventos em inglês.

## Documentação

| Documento | Assunto |
|---|---|
| [`docs/README.md`](docs/README.md) | Índice e ordem de leitura |
| [`docs/desenvolvimento.md`](docs/desenvolvimento.md) | Ambiente local, testes, Postman, CI/CD e deploy |
| [`docs/architecture/`](docs/architecture/) | Portaria 671, arquitetura e funcionalidades |
| [`docs/conventions/`](docs/conventions/) | Banco, back-end, segurança/LGPD e testes de API |
| [`docs/face-engine.md`](docs/face-engine.md) | Contrato e configuração do motor facial |
| [`docs/benchmark.md`](docs/benchmark.md) | Capacidade medida do reconhecimento |
| [`CLAUDE.md`](CLAUDE.md) | Resumo do projeto e convenções para trabalhar com o Claude Code |

## Autor

Lucas do Espírito Santo Gomes: backend e arquitetura do sistema, além de apoio na elaboração do pitch.

Igor Delfino Braga: front-end e apoio na elaboração do pitch.

Otávio Vinícius Flauzino de Souza (Flauzino): motor facial. O motor vem da Visage, produto irmão, e aqui é empacotado como serviço.
