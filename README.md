# Cozinhei

## Descrição

Cozinhei é um diário pessoal de cozinha para celular. O usuário registra os pratos que ele mesmo preparou — ingredientes, custo, tempo, fotos e avaliação — e o aplicativo usa esse histórico para mostrar sua evolução ao longo do tempo, comparar tentativas de um mesmo prato e diagnosticar os erros que ele mais repete.

O foco não é ensinar receitas, e sim guardar de forma estruturada a prática de quem está aprendendo a cozinhar, transformando esse registro em informação útil sobre o próprio progresso.

## Tecnologias

- **Mobile:** React Native com Expo (TypeScript)
- **Navegação:** Expo Router
- **Backend:** Supabase (PostgreSQL + Auth), com Edge Functions previstas para o módulo de IA
- **Banco de dados:** PostgreSQL (Supabase), com pgvector para busca semântica
- **Autenticação:** Supabase Auth
- **Recursos do dispositivo:** câmera (`expo-image-picker`) e sistema de arquivos (`expo-file-system`)
- **Gerenciamento de estado:** React Context sobre um store com `useSyncExternalStore`, sem biblioteca externa
- **Armazenamento de mídia:** Supabase Storage previsto; nesta etapa a foto fica no diretório de documentos do aparelho
- **Armazenamento local:** SQLite (expo-sqlite) e AsyncStorage; o token de sessão fica no armazenamento cifrado do sistema (`expo-secure-store`)
- **Qualidade:** Jest + React Native Testing Library (cobertura mínima de 70%), ESLint (`eslint-config-expo`) e TypeScript em modo estrito
- **APIs externas:** leitura de páginas de receita por HTTP (JSON-LD do schema.org, com o Jina Reader como leitor de apoio); API de LLM e de transcrição de áudio previstas para o módulo de IA

> O **armazenamento local** está implementado desde a etapa 04, e o **backend**
> desde a etapa 05: a conta é verificada pelo Supabase Auth e as execuções vivem
> numa tabela PostgreSQL, com isolamento por conta garantido por políticas de
> RLS. Sem credenciais configuradas, a aplicação executa em **modo local**,
> contra o SQLite do aparelho. Desde a etapa 06 há **integração com serviço
> externo**: a importação de receita-guia lê a página de um link por HTTP. O
> armazenamento de mídia na nuvem, a busca semântica e as Edge Functions do
> módulo de IA seguem previstos para as próximas etapas. Desde a etapa 07 há
> **estado global** — as execuções do dono vivem num store só, consumido por oito
> telas — e **uso de recurso nativo**: a câmera, para fotografar o prato na ficha
> de execução. A etapa 08 tratou de **segurança e qualidade**: token no
> armazenamento cifrado, comunicação só por https, ESLint e piso de cobertura.

## Estado do projeto

| Etapa | Situação | Documento |
| --- | --- | --- |
| 01 — Proposta e planejamento | concluída | [`docs/proposta.md`](docs/proposta.md) |
| 02 — Protótipo de interface | concluída | [`docs/etapa-02.md`](docs/etapa-02.md) |
| 03 — Navegação, UX e acessibilidade | concluída | [`docs/etapa-03.md`](docs/etapa-03.md) |
| 04 — Persistência local de dados | concluída | [`docs/etapa-04.md`](docs/etapa-04.md) |
| 05 — Primeira versão funcional com backend | concluída | [`docs/etapa-05.md`](docs/etapa-05.md) |
| 06 — Integração com API ou serviço externo | concluída | [`docs/etapa-06.md`](docs/etapa-06.md) |
| 07 — Estado global e recursos do dispositivo | concluída | [`docs/etapa-07.md`](docs/etapa-07.md) |
| 08 — Segurança, testes e qualidade de código | concluída | [`docs/etapa-08.md`](docs/etapa-08.md) |

### Telas implementadas

| Tela | Rota | Como se chega |
| --- | --- | --- |
| Entrar (tela inicial) | `/` | abertura do app |
| Criar conta | `/criar-conta` | seletor no topo da tela de entrar |
| Entrando | `/entrando` | ao enviar o login |
| Início | `/inicio` | aba "início" |
| Histórico | `/historico` | aba "histórico" |
| Pratos | `/pratos` | aba "pratos" |
| Perfil | `/perfil` | aba "perfil" |
| Prato | `/prato/[id]` | tocar um prato na lista de pratos |
| Execução | `/execucao/[id]` | tocar uma ficha no histórico, no início ou num prato |
| Evolução | `/evolucao` | botão "ver sua evolução", no cartão do mês |
| Ficha de execução | `/execucao/ficha` | `+` → "preencher à mão", ou "editar" numa execução |
| Importar receita | `/importar` | botão "+ importar", ao lado de "suas receitas-guia" |

Mais os bottom sheets de escolha de conta Google e de "como registrar", e a
barra de abas flutuante com botão de ação central. As capturas estão em
[`docs/telas/`](docs/telas/).

Os dados são **persistidos no aparelho**: as execuções ficam numa tabela SQLite
(`expo-sqlite`) e a sessão em AsyncStorage, de modo que tudo continua lá depois
de encerrar e reabrir o aplicativo. As 21 execuções de exemplo passaram a ser a
semente do banco — entram na primeira entrada e dali em diante são criadas,
alteradas e removidas pelo próprio usuário. Uma conta nova começa vazia.

Desde a etapa 05 há **backend**: a conta é criada e verificada pelo Supabase
Auth, e as execuções são gravadas numa tabela PostgreSQL, onde políticas de RLS
impedem que uma conta alcance os dados de outra. O fluxo completo de negócio
entregue é o ciclo `criar → visualizar → alterar → excluir` de uma execução.

Desde a etapa 06 a aplicação **conversa com um serviço externo**: na tela
`/importar`, o usuário cola o link de uma receita e o aplicativo lê a página por
HTTP, extrai o bloco `schema.org/Recipe` que ela publica em JSON-LD e mostra
ingredientes, passos, tempo e rendimento para conferência. A comunicação trata
os quatro estados — carregando, sucesso, erro e ausência de dados — e o endereço
colado passa por um portão que recusa o que não é página pública da web. Os
detalhes, incluindo o formato dos dados trocados, estão em
[`docs/etapa-06.md`](docs/etapa-06.md).

Desde a etapa 07 o dado de domínio é **estado global**: as execuções do dono
vivem num store único, e as oito telas que dependem delas passaram a consumir
seletores em vez de cada uma reler a tabela por conta própria — o que faz uma
execução salva na ficha aparecer no histórico, nos pratos, no perfil e no cartão
do mês sem recarregar o aplicativo. A mesma etapa integrou o primeiro **recurso
nativo**: a câmera. A foto do prato é tirada na ficha, aparece no detalhe da
execução e como miniatura nas listas, e nunca impede o registro — permissão
negada, câmera ausente ou captura cancelada seguem com a execução salvável. Os
detalhes, incluindo as permissões e os seis caminhos de falha, estão em
[`docs/etapa-07.md`](docs/etapa-07.md).

Na etapa 08 o foco foi **segurança e qualidade de código**. O token de sessão
do Supabase saiu do AsyncStorage (texto puro) e passou para o Keychain/Keystore
do aparelho, via `expo-secure-store`; o cliente do backend e o leitor de páginas
recusam qualquer endereço que não seja https; nenhum segredo fica no código ou
no repositório, o que é conferido por uma suíte de testes própria. O projeto
ganhou ESLint configurado e o Jest passou a exigir 70% de cobertura — hoje ela
está acima de 90%. Os detalhes estão em [`docs/etapa-08.md`](docs/etapa-08.md).

A aplicação funciona nos dois modos, por decisão de projeto: **conectado**
quando há credenciais em `.env`, e **local** quando não há — e aí tudo responde
contra o SQLite, como na etapa 04. Ver
[`docs/etapa-04.md`](docs/etapa-04.md) para o esquema local e
[`docs/etapa-05.md`](docs/etapa-05.md) para o backend, o fluxo e o roteiro de
verificação.

## Como executar

### Pré-requisitos

- Node.js 20 ou superior
- npm 10 ou superior
- Expo Go no celular, ou um emulador Android / simulador iOS

### Passos

```bash
git clone https://github.com/vector2357/Aplicativo-Cozinhei.git
cd Aplicativo-Cozinhei
npm install
npm start
```

Isso basta para executar em **modo local**. Para o **modo conectado**:

1. Copie `.env.example` para `.env` e preencha `EXPO_PUBLIC_SUPABASE_URL` (com
   `https://`) e `EXPO_PUBLIC_SUPABASE_ANON_KEY` do seu projeto no Supabase.
2. No painel do Supabase, abra o **SQL Editor** e rode **todas** as migrações
   de [`supabase/migrations/`](supabase/migrations/), **uma de cada vez e na
   ordem do número**:

   | Migração | O que faz |
   | --- | --- |
   | `0001_execucoes.sql` | cria a tabela `execucoes`, o índice e as políticas de RLS |
   | `0002_foto_da_execucao.sql` | acrescenta a coluna `foto` |

   As migrações são **cumulativas**: o aplicativo usa o esquema que resulta da
   soma de todas. Um banco que recebeu só a primeira abre o app com erro em
   todas as telas de dados (`column execucoes.foto does not exist` no log do
   Supabase). Todas usam `if not exists`, então rodar de novo uma que já foi
   aplicada não estraga nada.
3. Para conferir, rode no SQL Editor:

   ```sql
   select column_name from information_schema.columns
   where table_schema = 'public' and table_name = 'execucoes';
   ```

   A lista precisa ter `foto`. A suíte `esquema-remoto.test.ts` confere, a cada
   `npm test`, que toda coluna usada pelo código existe nas migrações.
4. Reinicie o servidor de desenvolvimento (`npm start`): as variáveis do `.env`
   são lidas na hora do build.

O passo a passo detalhado do backend, com a criação do projeto e a configuração
do Auth, está em [`docs/etapa-05.md`](docs/etapa-05.md) seção 7.

O terminal mostra um QR Code: leia com o Expo Go (Android) ou com a câmera
(iOS). Para abrir direto num destino:

```bash
npm run android   # emulador ou aparelho Android
npm run ios       # simulador iOS (requer macOS)
npm run web       # navegador
```

### Testes e qualidade

```bash
npm test                            # 624 testes automatizados, em 30 suítes
npm run test:cobertura              # testes + cobertura (falha abaixo de 70%)
npm run lint                        # ESLint, sem aceitar avisos
npm run typecheck                   # TypeScript, modo estrito
npm run qualidade                   # typecheck + lint + testes com cobertura
npx expo export --platform android  # pega erro de resolução de módulo
```

Nenhum desses comandos precisa de `.env` ou de rede. O relatório de cobertura
fica em `coverage/lcov-report/index.html`.

> O `.npmrc` na raiz fixa `legacy-peer-deps=true`, para resolver um conflito de
> peer dependency entre a versão de `react` fixada pelo Expo SDK 57 e a
> exigida por `react-dom`. Sem ele, `npm install` falha.

## Estrutura

```
src/
├── app/            # rotas (Expo Router)
├── components/     # ui/ · execucao/ · navegacao/ · auth/
├── features/       # regras de negócio: auth/ · execucoes/ · receitas/ · aviso/ · navegacao/
├── services/       # o cliente do backend, o armazenamento seguro, o leitor de páginas e a câmera
├── hooks/          # teclado, foco, erros de formulário, movimento, layout
├── theme/          # cor, tipografia, espaçamento
├── types/          # tipos do domínio
├── utils/          # formatação brasileira, validação e verificação de https
└── __tests__/      # testes

supabase/
└── migrations/     # o esquema do banco remoto, para rodar no painel
```

## Documentação

- Proposta completa do projeto: [`docs/proposta.md`](docs/proposta.md)
- Relatório da etapa 02: [`docs/etapa-02.md`](docs/etapa-02.md)
- Relatório da etapa 03: [`docs/etapa-03.md`](docs/etapa-03.md)
- Relatório da etapa 04: [`docs/etapa-04.md`](docs/etapa-04.md)
- Relatório da etapa 05: [`docs/etapa-05.md`](docs/etapa-05.md)
- Relatório da etapa 06: [`docs/etapa-06.md`](docs/etapa-06.md)
- Relatório da etapa 07: [`docs/etapa-07.md`](docs/etapa-07.md)
- Relatório da etapa 08: [`docs/etapa-08.md`](docs/etapa-08.md)
