# Etapa 08 — Segurança, testes e qualidade de código

**Disciplina:** Tecnologia e Construção de Software 2
**Etapa:** 08 — Segurança, testes e qualidade de código
**Autor:** Victor Hugo Resende Marinho
**Repositório:** https://github.com/vector2357/Aplicativo-Cozinhei
**Tag desta entrega:** `etapa-08`

---

Nesta etapa o objetivo foi deixar o Cozinhei mais confiável sem mudar o que ele
faz para o usuário. Boa parte do que a etapa pede já existia desde as etapas
anteriores (variáveis de ambiente, RLS no banco, uma suíte grande de testes), e
o trabalho foi fechar o que faltava: o token de sessão saiu do armazenamento em
texto puro, as conexões passaram a recusar `http://`, o projeto ganhou ESLint
configurado de verdade, a cobertura mínima virou regra do Jest e entrou uma
suíte nova só de segurança.

## 1. Informações sensíveis e como são protegidas

| Informação | Onde aparece | Como é protegida |
| --- | --- | --- |
| **Senha do usuário** | telas de entrar e criar conta | Fica só em memória, numa referência interna do `AuthContext` (não em estado de tela), até a autenticação terminar, e é apagada logo depois. Nunca é gravada em disco nem escrita em log. Só sai do aparelho para o Supabase Auth, por https. |
| **Token de sessão** (acesso e renovação) | cliente do Supabase | Guardado no armazenamento cifrado do sistema (Keychain no iOS, Keystore no Android). Ver seção 3. |
| **URL e chave `anon` do Supabase** | `.env` | O `.env` está no `.gitignore`; no repositório só existe o `.env.example`, sem valores. A chave `anon` é pública por projeto (ela vai no pacote do app), e quem protege os dados é o RLS do Postgres, não o segredo dela. A chave `service_role`, que ignora o RLS, nunca entra no aplicativo. |
| **Chave do leitor de páginas (Jina)** | `.env`, opcional | Mesmo tratamento do `.env`. É enviada no cabeçalho `Authorization`, nunca na URL, porque endereço vai parar em log de proxy e em histórico. É uma chave gratuita, só de leitura: o app funciona igual sem ela. |
| **Execuções e fotos do usuário** | Postgres (modo conectado) / SQLite e pasta de documentos (modo local) | No servidor, as políticas de RLS de [`supabase/migrations/0001_execucoes.sql`](../supabase/migrations/0001_execucoes.sql) só deixam cada conta ler e alterar as próprias linhas (`auth.uid() = usuario_id`). No aparelho, banco e fotos ficam na área privada do aplicativo. |
| **Nome e e-mail do perfil** | AsyncStorage, no modo local | Não são credencial: servem só para abrir o app já na conta. Não há senha nem token guardado junto. |

Três regras deixam isso verificável no código, e não só nesta tabela:

- **Nada de segredo escrito no código.** As variáveis de ambiente são lidas em
  dois arquivos apenas, [`services/supabase.ts`](../src/services/supabase.ts) e
  [`services/leitorDePagina.ts`](../src/services/leitorDePagina.ts), sempre por
  `process.env`. Um teste falha se outro arquivo passar a ler o ambiente.
- **Varredura de segredos.** A suíte [`seguranca.test.ts`](../src/__tests__/seguranca.test.ts)
  lê todos os arquivos versionados de `src/`, `supabase/` e `docs/` e falha se
  achar algo com cara de token JWT, chave secreta do Supabase, chave da Jina ou
  chave privada. Também confere que `.env` está no `.gitignore` e que o
  `.env.example` não tem nenhum valor preenchido.
- **Nada de log.** O ESLint trata `console.*` como erro (seção 7). Log é por
  onde token, e-mail e resposta do servidor costumam vazar.

## 2. Estratégia de comunicação segura

O aplicativo conversa com dois serviços de fora: o **Supabase** (autenticação e
banco) e as **páginas de receita** que o usuário importa, lidas direto ou pelo
leitor da Jina. Todos por **HTTPS**, e isso é garantido em três camadas:

1. **Na entrada do usuário.** O portão de endereço da importação
   ([`features/receitas/endereco.ts`](../src/features/receitas/endereco.ts))
   remonta o link colado e sempre devolve `https://`, mesmo quando o usuário
   cola `http://`. Ele também recusa usuário e senha embutidos, porta,
   endereço numérico, rede local e protocolos como `javascript:` e `file:`.
2. **No serviço, antes de abrir conexão.** Os dois módulos que fazem
   requisição verificam o protocolo com `ehHttps`
   ([`utils/https.ts`](../src/utils/https.ts)):
   - `lerPagina` recusa qualquer endereço que não seja https antes do primeiro
     `fetch` — e não cai para o leitor da Jina nesse caso, que buscaria a
     página em texto puro do mesmo jeito;
   - `supabase()` não cria o cliente se `EXPO_PUBLIC_SUPABASE_URL` não começar
     com `https://`. Um `.env` mal preenchido vira erro na hora, e não tráfego
     de senha sem criptografia.
3. **Na plataforma.** iOS (App Transport Security) e Android (a partir da API
   28) já bloqueiam tráfego sem TLS por padrão em builds de produção, e o
   projeto não abre nenhuma exceção para isso.

Além do protocolo, o conteúdo que volta de fora é tratado como dado não
confiável: cada requisição tem teto de 20 s e de 3 MB, pode ser cancelada pelo
usuário, e o texto da receita é saneado antes de aparecer na tela.

## 3. Armazenamento e uso de tokens e credenciais

**Senha:** não é armazenada. Vive em memória entre o toque em "entrar" e a
resposta do servidor (seção 1), e é enviada ao Supabase Auth **uma única vez
por tentativa**: depois do sucesso, o contexto só registra o usuário que
voltou, sem recriar a função de autenticação, então a tela de espera não
dispara uma segunda chamada enquanto sai de cena. Um teste confere isso nos
dois caminhos, entrar e criar conta.

**Token de sessão:** o Supabase devolve um token de acesso (curto) e um token de
renovação (que vale por semanas). Quem guarda e renova os dois é a própria
biblioteca do Supabase, com `persistSession` e `autoRefreshToken` ligados — o
que a etapa mudou foi **onde** ela guarda:

- Até a etapa 07 a sessão ia para o AsyncStorage, que é um arquivo em texto
  puro. Agora o cliente recebe um adaptador próprio,
  [`services/armazenamentoSeguro.ts`](../src/services/armazenamentoSeguro.ts),
  que grava no **`expo-secure-store`** (Keychain / Keystore).
- O Keystore do Android avisa acima de 2048 bytes por valor, e a sessão passa
  disso. Por isso o adaptador **fatia** o valor em pedaços de 1800 caracteres
  e guarda a contagem numa chave à parte. Se faltar um pedaço, a leitura
  devolve "sem sessão" em vez de um token pela metade, e o usuário só precisa
  entrar de novo.
- **Migração:** quem já tinha sessão salva no AsyncStorage continua logado. Na
  primeira leitura o adaptador move o valor para o armazenamento seguro e
  **apaga a cópia em texto puro**.
- **Sair** apaga todos os pedaços e encerra a sessão no servidor.
- **Na web** não existe Keychain nem Keystore; ali o adaptador usa o
  armazenamento do navegador, que é o que a biblioteca usaria sozinha.

**Uso do token:** ele nunca é lido pelas telas. Só o cliente do Supabase o envia,
no cabeçalho `Authorization`, e o servidor confere o dono de cada linha pelo
RLS. Na abertura do app, a leitura da sessão tem um teto de 2 s: se o
armazenamento não responder, o app abre pedindo login em vez de travar na
splash.

## 4. Testes automatizados desenvolvidos

A suíte usa **Jest** (preset `jest-expo`) com **React Native Testing Library**, e
tem os dois tipos que a etapa pede:

- **Testes unitários** — funções puras e serviços, sem tela: formatação
  brasileira, validações, derivações do histórico, repositório, importação de
  receita, câmera, autenticação remota, armazenamento seguro, verificação de
  https.
- **Testes de componente** — cada componente ou tela é renderizado e
  verificado pelo que o usuário vê e pelo que o leitor de tela anuncia:
  rótulos, papéis, estados (vazio, carregando, erro), navegação e contraste.

As suítes que montam o roteador inteiro (`renderRouter`) cobrem os fluxos de
ponta a ponta: entrar, navegar entre abas, abrir um detalhe e voltar, criar,
editar e remover uma execução. Serviços externos não são chamados de verdade:
o Supabase tem um dublê em memória (`services/__mocks__/supabase.ts`), o
SQLite tem dublê na camada de acesso (`features/execucoes/__mocks__/bancoLocal.ts`),
e `fetch`, câmera e Secure Store são substituídos dentro de cada teste.

**O que entrou nesta etapa:**

- **`seguranca.test.ts`** (27 testes), uma suíte nova com quatro grupos:
  1. `ehHttps` aceita só https e recusa `http`, `ftp`, credencial embutida,
     espaço, `javascript:` e vazio;
  2. o leitor de páginas não chega a chamar `fetch` com um endereço http, e o
     cliente do Supabase não é criado com URL http;
  3. o armazenamento seguro guarda e devolve uma sessão maior que o limite em
     pedaços, não deixa nada no AsyncStorage, limpa pedaços velhos, trata
     pedaço faltando como "sem sessão", migra a sessão antiga e usa o
     navegador na web;
  4. a varredura de segredos descrita na seção 1.
- **`esquema-remoto.test.ts`** (5 testes), o contrato entre o código e o banco
  remoto. O dublê do Supabase passou a registrar cada coluna que o app cita
  (lista do `select`, `order`, `eq` e chaves do que é gravado); a suíte executa
  as quatro operações e confere que todas essas colunas existem no esquema que
  resulta das migrações de `supabase/migrations/`, aplicadas em ordem. Um dos
  casos mostra que um banco só com a primeira migração seria reprovado por
  causa da coluna `foto`.
- **`fluxo-backend.test.tsx`** ganhou três casos pelas telas: "tentar de novo"
  limpa o erro e pergunta ao servidor outra vez; entrar e criar conta vão ao
  Supabase Auth **exatamente uma vez**, com a senha digitada (o dublê passou a
  registrar cada chamada de autenticação).
- **Piso de cobertura no Jest** (`coverageThreshold`): 70% em linhas,
  instruções, funções e ramos. Abaixo disso, `npm run test:cobertura` falha.

**Exemplo** — um dos testes do armazenamento seguro:

```ts
it('migra a sessão antiga do AsyncStorage e apaga a cópia em texto puro', async () => {
  await AsyncStorage.setItem(CHAVE, SESSAO_LONGA);

  expect(await armazenamentoSeguro.getItem(CHAVE)).toBe(SESSAO_LONGA);
  expect(await AsyncStorage.getItem(CHAVE)).toBeNull();
  expect(mockCofre.has(`${CHAVE}.n`)).toBe(true);
});
```

## 5. Arquivos e módulos testados

Os testes ficam em [`src/__tests__/`](../src/__tests__/). São **30 suítes e
624 testes**:

| Suíte | Testes | Tipo | O que testa |
| --- | ---: | --- | --- |
| `seguranca.test.ts` | 27 | unitário | `services/armazenamentoSeguro`, `services/leitorDePagina`, `services/supabase`, `utils/https`, varredura do repositório |
| `esquema-remoto.test.ts` | 5 | unitário (contrato) | `features/execucoes/bancoRemoto` contra `supabase/migrations/*.sql` |
| `repositorio.test.ts` | 53 | unitário | `features/execucoes/repositorio` (as cinco operações de dados, semente, dono) |
| `importacao-de-receita.test.ts` | 42 | unitário | `features/receitas/endereco`, `jsonLd`, `importacao` e a comunicação de `leitorDePagina` |
| `backend.test.ts` | 30 | unitário | `features/auth/autenticacaoRemota`, `bancoRemoto`, `fonteDeDados` |
| `camera.test.ts` | 15 | unitário | `services/camera` (permissão, cancelamento, falha de cópia) |
| `formato.test.ts` | 14 | unitário | `utils/formato` (nota, dinheiro, data, tempo, tentativa) |
| `validacao.test.ts` | 7 | unitário | `features/auth/validacao`, `utils/validacao` |
| `contraste.test.ts` | 41 | unitário | os pares de cor de `theme/tokens` contra o piso WCAG |
| `estado-global.test.tsx` | 16 | unitário + componente | `estadoDasExecucoes`, `derivacoes`, `ExecucoesContext` |
| `hooks.test.tsx` | 9 | unitário | `hooks/useEmConstrucao`, `hooks/useErrosFormulario` |
| `aviso-contexto.test.tsx` | 8 | componente | `features/aviso/AvisoContext` |
| `componentes.test.tsx`, `componentes-onda2.test.tsx` | 38 | componente | `components/ui` e `components/execucao` |
| `icones-aba.test.tsx`, `tema.test.tsx` | 22 | componente | `components/navegacao` e as regras de tema |
| `acessibilidade-onda4.test.tsx`, `varredura-acessibilidade.test.tsx` | 63 | componente | rótulos, papéis e alvos de toque de todas as telas |
| `telas.test.tsx`, `telas-onda3.test.tsx` | 52 | componente | as telas de `src/app` nos três estados |
| `ficha-de-execucao.test.tsx`, `foto-da-execucao.test.tsx` | 39 | componente | `app/execucao/ficha`, `app/execucao/[id]`, `FotoDaExecucao` |
| `tela-importar.test.tsx` | 11 | componente | `app/importar` |
| `navegacao-segundo-nivel.test.tsx`, `em-construcao.test.tsx`, `ajustes-de-uso.test.tsx` | 44 | componente | voltar, controles sem destino, ajustes de uso |
| `sessao.test.tsx` | 10 | integração | `AuthContext` e `sessaoArmazenada` (restauração na abertura) |
| `abas.test.tsx`, `fluxos.test.tsx`, `fluxo-backend.test.tsx` | 78 | integração | o app montado com as rotas reais, nos modos local e conectado |

## 6. Resultado da execução dos testes

Execução completa com cobertura (`npm run test:cobertura`, aqui só com o
resumo da cobertura para caber na tela): **30 suítes e 624 testes passando**.

![Execução da suíte completa com cobertura](etapa-08/testes-e-cobertura.png)

| Métrica | Cobertura | Piso |
| --- | ---: | ---: |
| Linhas | 95,16% (1220/1282) | 70% |
| Instruções | 93,59% (1358/1451) | 70% |
| Funções | 91,41% (426/466) | 70% |
| Ramos | 84,14% (817/971) | 70% |

Os módulos tocados nesta etapa ficaram assim: `utils/https.ts` e
`FotoDaExecucao.tsx` com 100% de linhas, `armazenamentoSeguro.ts` com 100%
de linhas e 95% de ramos, `leitorDePagina.ts`, `bancoRemoto.ts` e
`entrando.tsx` com 100% de linhas, e `AuthContext.tsx` com 97%.

Exemplo de execução de uma suíte em modo detalhado — a de segurança:

![Execução detalhada da suíte de segurança](etapa-08/exemplo-seguranca.png)

E a análise estática, sem nenhum erro ou aviso:

![Lint e verificação de tipos](etapa-08/lint-e-typecheck.png)

## 7. Lint e análise estática

São duas ferramentas, e as duas rodam sem nenhum problema apontado:

**ESLint 9**, com a configuração oficial do Expo (`eslint-config-expo`), em
[`eslint.config.js`](../eslint.config.js). Ela já traz as regras de TypeScript,
de React, de hooks e de importação. Por cima dela entraram regras escolhidas
para este projeto:

| Regra | Por quê |
| --- | --- |
| `no-console` | log é canal de vazamento de dado sensível (seção 1) |
| `no-eval`, `no-implied-eval`, `no-new-func` | o app lê texto de páginas de terceiros; nada disso pode virar código |
| `eqeqeq` | comparação sem coerção de tipo |
| `@typescript-eslint/no-unused-vars` | variável sobrando costuma ser resto de refatoração |

O script roda com `--max-warnings 0`: aviso também reprova. Nos testes, duas
regras ficam desligadas de propósito (imports depois de `jest.mock` e
variáveis de sonda fora do componente), porque é o jeito que o Jest exige.
No app, uma regra de hooks foi desligada em uma linha só (o preenchimento da
ficha com a execução carregada), e o comentário ali diz o motivo.

**TypeScript em modo estrito** (`tsc --noEmit`), que já fazia parte do projeto e
funciona como a principal análise estática: tipos do domínio, rotas tipadas do
Expo Router e checagem de `null`.

## 8. Melhorias de organização e separação de responsabilidades

O código já era organizado **por funcionalidade** desde as etapas anteriores:
`features/auth`, `features/execucoes` e `features/receitas` guardam as regras de
negócio; `services/` fala com o que é de fora (Supabase, páginas, câmera); as
telas em `app/` só consomem contextos e seletores; `components/ui` não conhece
o domínio. Nesta etapa:

- **Armazenamento de credencial virou responsabilidade de um módulo só.**
  `services/armazenamentoSeguro.ts` sabe onde e como a sessão é guardada; o
  `services/supabase.ts` só o recebe. Trocar a estratégia não mexe no cliente.
- **A regra "só https" tem um lugar.** `utils/https.ts` é uma função pura,
  usada pelos dois serviços que fazem requisição e testada sozinha.
- **Leitura de ambiente concentrada nos serviços**, e isso agora é cobrado por
  teste (seção 1).
- **Código morto removido.** O hook `useCarregamento` deixou de ser usado
  quando as telas passaram para o estado global, na etapa 07; só o tipo dele
  ainda era importado. O tipo `EstadoDoCarregamento` foi para o store
  (`features/execucoes/estadoDasExecucoes.ts`), onde ele de fato pertence, e o
  hook foi apagado.
- **Ajustes apontados pelo lint:** um import sem uso no `Divisor`, e dois
  efeitos que só existiam para zerar estado. Em `FotoDaExecucao` o componente
  passou a guardar *qual* foto falhou, em vez de um booleano zerado por efeito;
  em `entrando.tsx` o erro é limpo no próprio toque de "tentar de novo".
- **Autenticação com uma ida ao servidor por tentativa.** A senha pendente saiu
  do estado do `AuthContext` para uma referência interna: nenhuma tela a
  desenha, e em estado ela fazia a função `autenticar` mudar a cada login bem
  sucedido. A tela de espera depende dessa função, então continua estável até
  sair de cena.
- **O esquema do banco remoto virou contrato verificado.** As colunas que
  `bancoRemoto.ts` usa e as que as migrações criam ficavam em lugares
  separados, sem nada ligando os dois; agora a suíte `esquema-remoto.test.ts`
  os confronta a cada execução. O README passou a listar as migrações e a
  dizer que elas são cumulativas e rodam em ordem.
- **Suíte estável em paralelo.** O Jest roda com metade dos núcleos
  (`maxWorkers: '50%'`) e as três suítes que montam o roteador inteiro têm
  teto de tempo próprio, porque a primeira montagem carrega todas as rotas.

## 9. Como executar os testes e as ferramentas de qualidade

Depois de `npm install` (o `.npmrc` da raiz já resolve o conflito de peer
dependency do Expo), sem precisar de `.env`:

```bash
npm test                 # todos os testes
npm run test:cobertura   # testes + relatório de cobertura (falha abaixo de 70%)
npm run lint             # ESLint, sem aceitar avisos
npm run typecheck        # TypeScript em modo estrito
npm run qualidade        # os três acima, em sequência
```

Para rodar uma suíte só, em modo detalhado:

```bash
npx jest src/__tests__/seguranca.test.ts --verbose
```

O relatório de cobertura sai no terminal e também em `coverage/lcov-report/index.html`,
que pode ser aberto no navegador para ver linha a linha o que foi executado.

Para conferir também a resolução de módulos do pacote do app (que nem o
TypeScript nem o Jest pegam):

```bash
npx expo export --platform android
```

Os testes não dependem de rede nem de credencial: rodam no modo local, com o
Supabase, o SQLite, a câmera e o Secure Store substituídos por dublês.
