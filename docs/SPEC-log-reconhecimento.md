# Log de reconhecimento facial

> Pedido de 30/11/2026: todo reconhecimento facial precisa ficar numa tabela, com velocidade, notas e duração de cada etapa, e o `super_admin` precisa ver tudo.

## 1. O que é registrado

Uma linha em `rh.reconhecimentos_faciais` (banco `app`, migrations 0026 e 0027) para **cada batida que passa pelo reconhecimento**, pela rota de serviço (`/coletor/batidas`) ou do totem (`/coletor/totem/batidas`), dando certo ou não.

| `resultado` | Quando |
|---|---|
| `identificado` | A engine reconheceu um colaborador |
| `nao_reconhecido` | Nenhum candidato passou do limiar |
| `vivacidade_reprovada` | Prova de vivacidade reprovada |
| `sem_rosto` / `varios_rostos` | A imagem não tinha exatamente um rosto |
| `sem_candidatos` | Ninguém no estabelecimento tem rosto cadastrado (a engine não é chamada) |
| `candidatos_demais` | Acima do teto da engine (a engine não é chamada) |
| `engine_indisponivel` / `engine_degradada` | Engine fora, lenta, com erro ou sem um modelo |
| `erro_integridade` | `InvalidTag` ou chave que não decifra |
| `erro` | Qualquer outra falha antes de haver um resultado |

Se a falha vier **depois** de identificar (por exemplo, o banco recusa a batida), `resultado` continua `identificado`, com `eh_batida_registrada = false` e `nome_erro`.

**Fora do log:** reenvio da mesma sequência respondido pelo recibo (não houve reconhecimento), requisição recusada na validação (imagem inválida, chave errada), cadastro facial e calibração do totem (não são reconhecimento de batida) **[A CONFIRMAR]** se a calibração também deve entrar.

## 2. Tempos

Todos em milissegundos. Da api do coletor: `total`, `validacao`, `candidatos` (busca no banco), `fila_engine`, `ida_volta_engine`, `gravacao`. Da engine (`timings_ms`, repetido inteiro em `etapas_engine`): `engine` (`processing_ms`), `dek`, `leitura_candidatos`, `decodificacao_imagem`, `deteccao`, `vivacidade`, `hsv`, `embedding`, `consulta_cache`, `descriptografia`, `comparacao`.

Como ler:

- `total` é medido no servidor, desde a chegada da requisição até a decisão. **Não inclui** o upload pela rede móvel nem a gravação do próprio log.
- `deteccao` inclui a geração do vetor: o InsightFace faz as duas na mesma chamada. `embedding` é só a normalização.
- `descriptografia` só custa quando há `quantidade_cache_faltas`; o painel calcula os µs por candidato apenas nessas linhas.
- Etapa não executada (por exemplo, `descriptografia` numa vivacidade reprovada) fica `NULL`.

## 3. Quem grava e quem lê

- **Coletor:** papel `genus_coletor_leitura`, que ganhou `INSERT` **só nesta tabela** (sem `SELECT`, `UPDATE` ou `DELETE`). A transação somente leitura é o padrão do papel; o pool do log a desliga, e o limite real é o `GRANT`. Não há senha nem variável nova. `APP_READONLY_DATABASE_URL` passou a ser obrigatória fora de dev.
- **Gravar nunca bloqueia a marcação:** a escrita acontece antes da resposta, com prazo de 1 s. Se falhar, a linha inteira vai para o log do processo (`recognition_log_failed`). Não há reenvio automático.
- **RH:** `rh_api` só lê. O painel é `/admin/reconhecimento` (`GET /portal/super-admin/recognition/performance` e `/attempts`).

## 4. Limites

- O histórico começa quando esta versão entra no ar. Antes dela, `arp.entradas` guarda só as notas das batidas aceitas, e os tempos existem apenas no log do processo (`punch_recognition`), enquanto a rotação não os apagar.
- Sem prazo de expurgo **[A CONFIRMAR]**. As agregações varrem a janela inteira (cache de 60 s); com volume grande, avaliar tabela de resumo por dia.
