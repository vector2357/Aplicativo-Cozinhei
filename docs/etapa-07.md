# Etapa 07 — Gerenciamento de estado global e recursos do dispositivo

**Disciplina:** Tecnologia e Construção de Software 2
**Etapa:** 07 — Gerenciamento de estado global e recursos do dispositivo
**Autor:** Victor Hugo Resende Marinho
**Repositório:** https://github.com/vector2357/Aplicativo-Cozinhei
**Tag desta entrega:** `etapa-07`

---

## 1. Mecanismo de gerenciamento de estado utilizado

**React Context sobre um store próprio**, construído com o `useSyncExternalStore`
do React. Nenhuma biblioteca de estado foi adicionada ao projeto.

São quatro arquivos, em `src/features/execucoes/`:

| Arquivo | Papel |
| --- | --- |
| [`avisoDeMudanca.ts`](../src/features/execucoes/avisoDeMudanca.ts) | o canal "os dados mudaram": `notificarMudanca()` e `assinarMudancas()` |
| [`derivacoes.ts`](../src/features/execucoes/derivacoes.ts) | funções **puras** que transformam a lista de execuções no que cada tela mostra |
| [`estadoDasExecucoes.ts`](../src/features/execucoes/estadoDasExecucoes.ts) | o store: o instantâneo, os assinantes e a carga |
| [`ExecucoesContext.tsx`](../src/features/execucoes/ExecucoesContext.tsx) | o Provider e os seletores que as telas consomem |

O `ExecucoesProvider` é montado na raiz da aplicação,
[`src/app/_layout.tsx`](../src/app/_layout.tsx), dentro do `AuthProvider` — de
onde vem a identidade do dono dos dados — e em volta do `AvisoProvider`:

```
GestureHandlerRootView > SafeAreaProvider > AuthProvider
  > ExecucoesProvider > AvisoProvider > Stack de rotas
```

### 1.1 Como o mecanismo funciona

O store guarda **um objeto só**, o instantâneo:

```ts
type InstantaneoDasExecucoes = {
  dono: DonoDosDados | null;
  estado: 'carregando' | 'erro' | 'pronto';
  execucoes: Execucao[];
  contexto: ContextoDoDono;
};
```

Quando o dono muda, o Provider chama `carregar(dono)`, que publica
`carregando`, lê o repositório e publica `pronto` com as execuções — ou `erro`.
Cada carga leva um número de geração e só a mais recente pode publicar: sem
isso, uma leitura lenta do dono anterior sobrescreveria a do dono atual.

As telas não leem o instantâneo diretamente. Elas pedem **seletores**:

| Seletor | Entrega | Quem usa |
| --- | --- | --- |
| `useExecucoes()` | a lista crua e o dono | quem precisa dela inteira |
| `usePratos()` | os pratos, com a tira de evolução | `/pratos`, `/evolucao` |
| `useHistoricoPorMes()` | as execuções agrupadas por mês | `/historico` |
| `useEstatisticas()` | execuções, pratos, nota média, custo total | `/perfil`, `/evolucao` |
| `useResumoDoMes()` | o cartão do mês e o insight | `/inicio` |
| `useExecucoesRecentes()` | as duas últimas | `/inicio` |
| `useReceitasGuia()` | as receitas-guia do dono | `/inicio` |
| `useExecucao(id)` | uma execução | `/execucao/[id]`, `/execucao/ficha` |
| `usePrato(id)` | um prato | `/prato/[id]` |
| `useExecucoesDoPrato(id)` | as tentativas de um prato | `/prato/[id]` |
| `useMutacoes()` | criar, atualizar e remover, já com o dono amarrado | `/execucao/ficha`, `/execucao/[id]` |

Todo seletor devolve a mesma forma — `estado`, `dados`, `recarregar` —, e isso é
deliberado: é a forma que o `useCarregamento` da etapa 04 já devolvia, o que
permitiu migrar as oito telas **sem mexer no JSX dos três estados
obrigatórios**. Vazio, carregando e erro continuam escritos onde estavam.

### 1.2 O cálculo é compartilhado, não repetido

A memorização dos derivados é por **identidade da lista**, num `WeakMap`, e não
por consumidor:

```ts
export function derivar<T>(execucoes: Execucao[], chave: string, calcular: (lista: Execucao[]) => T): T
```

Duas telas montadas que pedem a mesma chave recebem **o mesmo objeto**,
calculado uma vez. O `WeakMap` solta o cache junto com a lista, então não há o
que limpar.

### 1.3 Por que este mecanismo, e não uma biblioteca

Zustand resolveria o mesmo problema com menos encanamento. Foi descartado por
duas razões:

1. **o projeto não usa nenhuma biblioteca de estado em lugar nenhum.** A sessão
   (`AuthContext`) e o aviso de rodapé (`AvisoContext`) já são React Context, e
   introduzir um segundo padrão criaria duas formas de fazer a mesma coisa;
2. **o mecanismo é o que esta etapa precisa demonstrar.** Atrás de uma
   biblioteca, o que se vê no código-fonte é a configuração dela, não a
   decisão. Aqui o store tem 127 linhas e está todo visível.

O `useSyncExternalStore` já estava no projeto desde a etapa 04, usado por um
contador de invalidação. Esta etapa aproveitou o mecanismo e trocou o conteúdo.

---

## 2. Estados tratados globalmente

### 2.1 As execuções do dono — o que esta etapa promoveu

A **lista de execuções do usuário autenticado**, mais os derivados dela: pratos,
histórico por mês, estatísticas, resumo do mês, insight, execuções recentes e as
receitas-guia.

O estado é consumido por **oito telas**, e nenhuma delas guarda cópia:

| Tela | Rota |
| --- | --- |
| Início | `/inicio` |
| Histórico | `/historico` |
| Pratos | `/pratos` |
| Perfil | `/perfil` |
| Evolução | `/evolucao` |
| Prato | `/prato/[id]` |
| Execução | `/execucao/[id]` |
| Ficha de execução | `/execucao/ficha` |

### 2.2 O que o estado global **não** guarda

Nenhum derivado é guardado — todos são calculados a partir da lista crua. É a
mesma decisão da etapa 04: guardar a contagem de tentativas ao lado das
execuções deixaria as duas descolarem.

Também ficam fora, por natureza: o que o usuário está digitando num formulário,
a abertura de um bottom sheet e o foco de acessibilidade. São estados de uma
tela só, e promovê-los não resolveria problema nenhum.

### 2.3 Os dois estados globais que já existiam

| Estado | Onde | Desde |
| --- | --- | --- |
| Sessão e usuário autenticado | `features/auth/AuthContext.tsx` | etapa 03 |
| Aviso de rodapé e reserva de espaço | `features/aviso/AvisoContext.tsx` | etapa 03 |

Os dois continuam valendo e não foram alterados. O estado desta etapa é o
**dado de domínio**, que até aqui era o único que não era global.

---

## 3. Justificativa para tratar esses estados como globais

### 3.1 É a única fonte de todas as telas de dados

Pratos, histórico, estatísticas e resumo não são quatro conjuntos de dados: são
quatro leituras **do mesmo** conjunto. Antes desta etapa, cada tela chamava o
repositório por conta própria e relia a tabela inteira para derivar a sua parte.

O efeito era mensurável no código:

- `listarPratos` era executada por **três caminhos** independentes —
  `/pratos`, `/evolucao`, e `/prato/[id]` por dentro de `buscarPrato`;
- `obterEstatisticas` era executada por **duas telas**, `/perfil` e
  `/evolucao`, que renderizam **os mesmos quatro números**;
- `/inicio` disparava **três varreduras completas** da tabela num único
  carregamento, porque chamava três funções do repositório.

Depois da etapa, há **uma leitura por carga**, e os derivados são compartilhados
entre as telas que os pedem.

### 3.2 Mutação numa tela tem de aparecer em outra

Salvar uma execução na ficha muda o histórico, a contagem de tentativas do
prato, a nota média do perfil e o insight do início. O aplicativo já reconhecia
isso desde a etapa 04, com um contador global de invalidação — mas a solução era
fazer **todas** as telas montadas relerem o banco.

Agora a mutação recarrega o estado uma vez, e as telas montadas recebem o
instantâneo novo. O efeito é visível numa situação que antes não funcionava: uma
execução removida em outra tela chega à ficha aberta **na hora**, sem o usuário
precisar tentar salvar para receber a notícia.

### 3.3 O dono faz parte do estado

As linhas do banco são por dono. Trocar de conta troca o conjunto inteiro, e
isso tem de acontecer **num lugar só** — antes dependia de oito telas lembrarem
de refazer a conta de quem é o dono a cada render.

### 3.4 É o dado que o aplicativo existe para acumular

Um diário de cozinha **é** a lista de execuções. Todo o resto do aplicativo é
leitura dela. Se algum estado neste projeto merece ser global, é esse.

---

## 4. Recurso nativo utilizado

**A câmera do dispositivo**, por meio do `expo-image-picker`, para fotografar o
prato ao registrar uma execução.

| Item | Valor |
| --- | --- |
| Biblioteca | `expo-image-picker` (`~57.0.21`) |
| Função usada | `launchCameraAsync` |
| Apoio | `expo-file-system` (`~57.0.7`), para guardar o arquivo |
| Serviço do projeto | [`src/services/camera.ts`](../src/services/camera.ts) |
| Componente | [`src/components/execucao/FotoDaExecucao.tsx`](../src/components/execucao/FotoDaExecucao.tsx) |

A foto é opcional e vive em três lugares da interface:

1. **a ficha de execução** (`/execucao/ficha`) — onde se tira, troca e remove;
2. **o detalhe da execução** (`/execucao/[id]`) — em 180 pontos de altura;
3. **a miniatura** nas listas do histórico e do início — em 52 e 56 pontos.

O campo `foto` entrou no tipo `Execucao` e nas duas pontas de dados: a coluna
`foto TEXT` no SQLite e a coluna `foto text` no PostgreSQL, pela migração
[`supabase/migrations/0002_foto_da_execucao.sql`](../supabase/migrations/0002_foto_da_execucao.sql).

---

## 5. Justificativa da escolha do recurso

### 5.1 Por que a câmera, entre os recursos possíveis

Porque **os lugares da foto já estavam desenhados e construídos**, e vazios: as
três posições acima mostravam um marcador listrado desde a etapa 02. O
aplicativo é um diário de pratos feitos, e um registro de prato sem foto do
prato era o caso de uso incompleto que mais aparecia na interface.

Localização, sensores e notificações cumpririam a etapa, mas nenhum deles
responde a uma das três perguntas que o produto existe para responder — o que eu
já cozinhei, estou melhorando, por que isso deu errado.

### 5.2 Por que `expo-image-picker`, e não `expo-camera`

Esta é a decisão que define o tamanho da entrega.

| | `expo-image-picker` | `expo-camera` |
| --- | --- | --- |
| Interface de captura | **do sistema operacional** | embutida no aplicativo |
| O que é preciso construir | uma chamada de função | rota, layout, controles, foco, orientação |
| Resultado de domínio | o mesmo | o mesmo |

Com o `expo-image-picker`, não existe tela de câmera neste aplicativo: abre-se a
do sistema, e volta um endereço de arquivo. O ganho em código não é cosmético —
é a diferença entre um serviço de 158 linhas e uma tela nova inteira, para
exatamente o mesmo resultado.

### 5.3 A foto é secundária, por decisão de design

O elemento-assinatura do aplicativo é a ficha numerada: o número da tentativa em
monoespaçada, na calha à esquerda. A foto entra em **miniatura de 52 a 56
pontos** nas listas, e nunca como herói. Uma grade de fotos grandes seria o
padrão de qualquer aplicativo de comida e destruiria a leitura de progresso, que
é o que este projeto tem de próprio.

---

## 6. Permissões necessárias

### 6.1 Declaração

A permissão é declarada pelo plugin do `expo-image-picker`, em
[`app.json`](../app.json):

```json
[
  "expo-image-picker",
  {
    "cameraPermission": "o cozinhei usa a câmera para você fotografar o prato que acabou de fazer.",
    "microphonePermission": false,
    "photosPermission": false
  }
]
```

| Plataforma | O que é declarado |
| --- | --- |
| Android | `android.permission.CAMERA` |
| iOS | `NSCameraUsageDescription`, com a frase acima |

### 6.2 As duas permissões desligadas de propósito

O plugin declara, por padrão, mais duas que **este aplicativo não usa**:

- `android.permission.RECORD_AUDIO` e `NSMicrophoneUsageDescription` — só fazem
  sentido ao capturar vídeo, que não existe nesta etapa;
- `NSPhotoLibraryUsageDescription` — a galeria nunca é aberta; a única entrada é
  a câmera.

Passar `false` nas duas não apenas deixa de declará-las: **bloqueia** que outro
pacote as acrescente ao manifesto. Pedir permissão que não se usa é o tipo de
coisa que uma revisão de loja reprova, e com razão.

### 6.3 Quando a permissão é pedida

**No momento do uso**, quando o usuário toca o controle de foto — nunca na
abertura do aplicativo. Pedir antes de a pessoa entender para quê é a forma mais
eficiente de ser negado, e em muitos aparelhos a negação é definitiva.

O serviço consulta `getCameraPermissionsAsync()` antes de pedir, e só chama
`requestCameraPermissionsAsync()` quando ainda há como perguntar.

---

## 7. Fluxo de utilização do recurso

### 7.1 Tirar a foto

```
usuário toca "+" na seção "foto" da ficha
  │
  ├─ a plataforma tem câmera?  ─── não ──▶ o controle não é exibido
  │
  ├─ consulta a permissão já concedida
  │    ├─ concedida ─────────────────────▶ segue
  │    ├─ ainda cabe perguntar ──▶ pede ──▶ concedida? segue : negada
  │    └─ não cabe mais perguntar ───────▶ negada, sem perguntar
  │
  ├─ abre a câmera do sistema (launchCameraAsync)
  │    ├─ usuário cancela ───────────────▶ nada acontece
  │    └─ usuário confirma a foto
  │
  ├─ copia o arquivo do cache para o diretório de documentos
  │
  └─ devolve o novo endereço ────────────▶ a ficha o mostra em 88 pontos
```

O resultado chega à tela como uma **união discriminada** de cinco casos, e não
como exceção:

```ts
type ResultadoDaFoto =
  | { tipo: 'ok'; uri: string }
  | { tipo: 'cancelada' }
  | { tipo: 'negada'; podeTentarDeNovo: boolean }
  | { tipo: 'indisponivel' }
  | { tipo: 'falhou' };
```

Três desses casos não são erro nenhum: desistir, não ter permissão e não ter
câmera são respostas legítimas do aparelho. Com exceção, a tela precisaria ler
mensagem de erro para decidir o que dizer.

### 7.2 A cópia para o diretório de documentos

Este passo é o que faz a foto existir amanhã, e não é opcional.

O endereço que o seletor de imagem devolve aponta para o **cache** do
aplicativo, que o sistema apaga quando o aparelho fica sem espaço. Sem a cópia,
o endereço gravado no banco passaria a apontar para nada — e a falha apareceria
dias depois, parecendo perda de dados.

O arquivo vai para `Paths.document/fotos/`, com nome único e **a extensão de
origem preservada**: é por ela que o componente de imagem decide o que
decodificar, e o seletor devolve `heic` em iOS e `jpg` em Android.

### 7.3 Salvar, trocar e remover

A foto só é gravada quando a ficha é salva. Até ali, o usuário ainda pode
desistir da edição inteira.

Ao salvar, o repositório cuida do arquivo no disco:

| Ação | O que acontece com o arquivo |
| --- | --- |
| Tirar a primeira foto e salvar | o endereço entra na execução |
| Trocar a foto e salvar | a anterior é apagada do disco |
| Remover a foto e salvar | a anterior é apagada do disco |
| Editar **sem** mexer na foto | nada é apagado |
| Remover a execução | a foto dela é apagada do disco |

A distinção da quarta linha é o que protege a edição comum: a ficha é semeada
com o endereço que já estava guardado, e o repositório só apaga quando o
endereço mudou de fato.

---

## 8. Tratamento de falhas e indisponibilidade do recurso

### 8.1 O princípio

**A foto nunca bloqueia salvar a execução.** Nenhum caminho de falha da câmera
impede o registro do prato — é o que mantém as etapas 04 e 05 funcionando num
aparelho sem câmera, ou com a permissão negada.

### 8.2 Os seis casos

| Situação | Como é detectada | O que o aplicativo faz |
| --- | --- | --- |
| Plataforma sem módulo de câmera | `Platform.OS === 'web'` | **o controle não é exibido**: controle sem destino não existe |
| Permissão negada, com nova chance | `granted` falso e `canAskAgain` verdadeiro | aviso "preciso da câmera para tirar a foto"; a ficha continua salvável |
| Permissão negada de vez | `canAskAgain` falso | aviso "a câmera está bloqueada para o cozinhei", com a ação **abrir ajustes** |
| Usuário cancelou a captura | `result.canceled` | **nada**. Silêncio é a resposta certa para uma desistência |
| Câmera que não abre | `launchCameraAsync` lança | aviso "não consegui abrir a câmera deste aparelho" |
| Falha ao guardar o arquivo | exceção na cópia | aviso "tirei a foto e não consegui guardá-la. tente de novo." |

A ação **abrir ajustes** existe porque, quando o sistema deixa de aceitar a
pergunta, insistir não abriria nada: só os ajustes do aparelho resolvem.

### 8.3 A foto que desaparece depois

O arquivo vive no aparelho e pode ser apagado por fora do aplicativo. O
componente `FotoDaExecucao` trata o erro de carga da imagem e **volta ao
marcador listrado**, em vez de deixar um quadro vazio — que pareceria defeito da
tela, quando o fato é que ali não há mais foto para mostrar.

### 8.4 Falha na leitura dos dados

O estado global também tem o seu caminho de erro: uma falha ao ler as execuções
publica `erro`, e as oito telas mostram a mensagem com o botão **tentar de
novo**, que chama `recarregar()`. Meia lista seria pior que lista nenhuma —
pareceria perda de dados.

---

## 9. Como executar e testar

### 9.1 Executar

```bash
npm install
npm start
```

Isso basta para o **modo local**. Para o modo conectado, além do `.env` descrito
em [`etapa-05.md`](etapa-05.md) seção 7, rode a migração desta etapa no SQL
Editor do painel do Supabase:

```
supabase/migrations/0002_foto_da_execucao.sql
```

### 9.2 A câmera exige aparelho físico

> **A câmera não funciona no navegador nem no simulador iOS.** Use um aparelho
> físico com o Expo Go, ou um emulador Android com câmera configurada.
>
> No navegador, o controle de foto **não aparece** — é o comportamento correto, e
> não uma falha.

### 9.3 Roteiro manual — o estado global

1. Abra o aplicativo e entre com qualquer e-mail e senha.
2. Toque o `+` da barra de abas e escolha "preencher à mão".
3. Preencha prato, tempo e custo, escolha uma nota e salve.
4. **Sem recarregar o aplicativo**, confira que a execução nova aparece em
   `/historico`, que a contagem de `/pratos` subiu, que os números de `/perfil`
   mudaram e que o cartão do mês em `/inicio` foi atualizado.
5. Abra `/perfil` e depois `/evolucao`: os quatro números são os mesmos nas duas
   telas.
6. Abra uma execução, toque "editar", e com a ficha aberta remova essa mesma
   execução em outra tela: a ficha anuncia que não a encontrou mais, sem esperar
   uma tentativa de salvar.
7. Saia da conta e entre com outro e-mail: o conjunto de dados troca inteiro.

### 9.4 Roteiro manual — a câmera

1. Na ficha de execução, toque o `+` da seção **foto** e permita o acesso.
2. Tire uma foto e confirme: ela aparece na ficha em 88 pontos, e o controle
   passa a oferecer **trocar a foto**.
3. Salve a execução. A foto aparece no detalhe em 180 pontos e como miniatura no
   histórico e no início.
4. **Encerre e reabra o aplicativo.** A foto continua lá — é a prova de que a
   cópia para o diretório de documentos funcionou.
5. Edite a ficha, troque a foto e salve: a nova aparece nos três lugares.
6. Edite a ficha, toque **remover a foto** e salve: os três lugares voltam ao
   marcador listrado.

Para exercitar as falhas:

7. Negue a permissão quando o sistema pedir: o aviso aparece e a execução
   **continua podendo ser salva**.
8. Negue a permissão nos ajustes do aparelho e tente de novo: o aviso passa a
   oferecer **abrir ajustes**.
9. Abra a câmera e cancele sem tirar foto: nada é anunciado.
10. Abra o aplicativo no navegador (`npm run web`): a seção de foto não aparece.

### 9.5 Verificação automatizada

```bash
npm run typecheck                   # TypeScript, modo estrito
npm test                            # 589 testes automatizados, em 28 suítes
npx expo export --platform android  # pega erro de resolução de módulo
```

Três suítes nasceram nesta etapa:

| Suíte | O que cobre |
| --- | --- |
| `src/__tests__/estado-global.test.tsx` | as derivações puras, a memorização por identidade da lista, o compartilhamento entre dois consumidores, a propagação de uma mutação e o caminho de erro |
| `src/__tests__/camera.test.ts` | os seis resultados do serviço, a cópia para o diretório de documentos e a preservação da extensão |
| `src/__tests__/foto-da-execucao.test.tsx` | o componente nos dois estados e a foto na ficha, de ponta a ponta |

A memorização é verificada por **contagem de chamadas**, e não por valor: um
teste de valor passaria mesmo se o cálculo se repetisse a cada pedido.

> O SQL não roda em ambiente Node — o dublê dos testes é da camada de acesso, e
> não do `expo-sqlite`. A coluna `foto` e a migração do banco local precisam ser
> verificadas no aparelho, pelo roteiro de 9.4.

---