# Etapa 06 — Integração com API ou serviço externo

**Disciplina:** Tecnologia e Construção de Software 2
**Etapa:** 06 — Integração com API ou serviço externo
**Autor:** Victor Hugo Resende Marinho
**Repositório:** https://github.com/vector2357/Aplicativo-Cozinhei
**Tag desta entrega:** `etapa-06`

---

## 1. Serviço utilizado e base URL

A aplicação passou a **importar receitas-guia a partir de um link**. O usuário
cola o endereço de uma página de receita, o aplicativo lê essa página pela rede
e mostra a receita já organizada em nome, tempo, porções, ingredientes e passos.

A comunicação acontece com **dois serviços externos por HTTP**, em cascata:

| # | Serviço | Papel | Base URL | Credencial |
| --- | --- | --- | --- | --- |
| 1 | **O próprio site da receita** | leitura direta da página | o endereço que o usuário colar | nenhuma |
| 2 | **Jina Reader** | leitor de páginas, usado quando o site não responde ao aplicativo | `https://r.jina.ai/` | opcional |

O dado buscado nas duas pontas é o mesmo: o bloco **`schema.org/Recipe` em
JSON-LD** que a própria página publica dentro do HTML, no elemento
`<script type="application/ld+json">`.

### Por que este serviço, e não uma API de catálogo de receitas

O Cozinhei não é um catálogo: a receita-guia é uma referência de fora que o
usuário escolhe, não um acervo que o app oferece. Uma API de catálogo cumpriria
a etapa, mas contrariaria a proposta do produto.

Além disso, o caminho escolhido não exige chave — o que mantém a integração
simples e dispensa intermediário — e devolve o dado em um formato público e
documentado (schema.org). É isso que permite dizer com precisão o que foi
recebido e, com a mesma precisão, quando a página **não** traz receita alguma.

---

## 2. Endpoints utilizados e métodos HTTP

Só há leitura. Nenhuma das duas pontas recebe dado do aplicativo além do
endereço pedido.

| Operação | Método | Endpoint | Quando é usada |
| --- | --- | --- | --- |
| **Consulta de dados** (leitura direta) | `GET` | `{endereco-da-receita}` | sempre, no Android e no iOS |
| **Consulta de dados** (pelo leitor) | `GET` | `https://r.jina.ai/{endereco-da-receita}` | quando a leitura direta falha, e sempre na web |

### Cabeçalhos enviados

Leitura direta:

```http
GET /receita/114-brigadeiro.html HTTP/1.1
Host: www.tudogostoso.com.br
Accept: text/html,application/xhtml+xml
```

Pelo leitor:

```http
GET /https://www.tudogostoso.com.br/receita/114-brigadeiro.html HTTP/1.1
Host: r.jina.ai
Accept: text/html,application/xhtml+xml
x-respond-with: html
Authorization: Bearer {chave}      ← só quando há chave configurada
```

- **`x-respond-with: html`** é obrigatório aqui. O leitor devolve *markdown* por
  padrão, e o markdown descarta justamente o bloco JSON-LD que carrega os
  ingredientes e os passos já separados.
- **`Authorization`** é opcional (ver §9) e **nunca viaja na URL** — endereço
  entra em log de proxy, em histórico e em mensagem de erro; cabeçalho, não. Há
  teste automatizado verificando exatamente isso.

---

## 3. Estrutura dos dados trocados

### 3.1 O que o aplicativo envia

Apenas o endereço, na própria linha da requisição. **Nenhum corpo, nenhum dado
do usuário, nenhuma identificação de conta.** O serviço externo não recebe nada
sobre execuções, histórico ou e-mail de quem está usando o app.

### 3.2 O que o aplicativo recebe

O corpo da resposta é o **HTML da página** (`text/html`). Dentro dele, o que
interessa é o JSON-LD. Exemplo real, abreviado, de uma página do TudoGostoso:

```html
<script type="application/ld+json">
{
  "@context": "http://schema.org/",
  "@type": "Recipe",
  "name": "Brigadeiro",
  "prepTime": "PT15M",
  "totalTime": "PT25M",
  "recipeYield": "30 por&amp;ccedil;&amp;otilde;es",
  "recipeIngredient": [
    "1 caixa de leite condensado",
    "7 colheres (sopa) de achocolatado"
  ],
  "recipeInstructions": [
    { "@type": "HowToStep", "text": "Em uma panela funda, acrescente o leite condensado." },
    { "@type": "HowToStep", "text": "Cozinhe em fogo m&amp;eacute;dio at&amp;eacute; desgrudar." }
  ]
}
</script>
```

### 3.3 Como esse dado vira o modelo do aplicativo

O tipo de destino é `ReceitaImportada`, em `src/types/dominio.ts`:

| Campo recebido | Campo no app | Transformação aplicada |
| --- | --- | --- |
| `name` | `nome` | saneamento de texto (§6.2) |
| `recipeIngredient` | `ingredientes[]` | aceita string ou lista; vazios descartados; teto de 60 itens |
| `recipeInstructions` | `passos[]` | aceita `HowToStep`, `HowToSection` aninhada ou string única com quebras de linha; teto de 60 |
| `totalTime`, ou `prepTime` + `cookTime` | `tempo` | duração ISO-8601 (`PT1H30M`) → minutos → `formatarTempo` → `"1h30"` |
| `recipeYield` | `porcoes` | primeiro item quando vem em lista |
| — | `fonte` | domínio do endereço, sem `www.` |
| — | `endereco` | o endereço já validado e remontado |

O resultado, para a página do exemplo:

```json
{
  "nome": "Brigadeiro",
  "tempo": "25 min",
  "porcoes": "30 porções",
  "ingredientes": ["1 caixa de leite condensado", "7 colheres (sopa) de achocolatado"],
  "passos": ["Em uma panela funda, acrescente o leite condensado.", "Cozinhe em fogo médio até desgrudar."],
  "fonte": "tudogostoso.com.br",
  "endereco": "https://www.tudogostoso.com.br/receita/114-brigadeiro.html"
}
```

### 3.4 Variações do formato que a implementação cobre

O vocabulário é frouxo e cada site o escreve de um jeito. Todas estas formas
estão cobertas por teste:

- `@type` como string (`"Recipe"`) ou como lista (`["NewsArticle","Recipe"]`);
- a receita solta, dentro de `@graph`, ou em um entre vários blocos JSON-LD da
  mesma página (um bloco quebrado não derruba os outros);
- `recipeInstructions` em três formatos diferentes;
- entidades HTML escapadas **duas vezes** (`&amp;oacute;`), que é como o
  TudoGostoso publica;
- marcação (`<b>`, `<img>`) dentro dos campos de texto.

---

## 4. Fluxo de comunicação

```
     tela /importar
          │  usuário cola o link e toca "importar do link"
          ▼
  validarEndereco()            ← portão de entrada: forma, protocolo, host
          │                       (não passou → erro no campo, sem rede)
          ▼
  importarDoLink()             ← orquestra, com AbortSignal
          │
          ▼
  lerPagina()  ──GET──►  o site da receita
          │                   │
          │              falhou (CORS na web, 403, fora do ar)
          │                   ▼
          └──────────GET──►  https://r.jina.ai/{endereco}   (x-respond-with: html)
                              │
                              ▼
                        HTML da página
                              │
                              ▼
                    extrairReceita()        ← acha o JSON-LD, normaliza e saneia
                         ╱        ╲
                 ReceitaImportada   null
                        │             │
                   "pronto"      "sem-receita"
```

Quatro arquivos, com uma responsabilidade cada:

| Arquivo | Papel |
| --- | --- |
| `src/features/receitas/endereco.ts` | o portão: valida e remonta o endereço |
| `src/services/leitorDePagina.ts` | o transporte: as duas tentativas HTTP, o teto de tempo, o teto de tamanho e a chave |
| `src/features/receitas/jsonLd.ts` | o conteúdo: acha, normaliza e saneia a receita |
| `src/features/receitas/importacao.ts` | o fluxo: junta os três e devolve um dos três resultados |

Mais a tela `src/app/importar.tsx` e o componente de prévia
`src/components/execucao/PreviaDaReceita.tsx`.

### Por que duas tentativas, e não só o leitor

A leitura direta é gratuita, mais rápida e não depende de terceiro. O leitor
cobre os dois casos em que ela não funciona: a **web**, onde o navegador barra a
leitura de outro domínio por CORS, e os **sites que recusam** um cliente que não
é navegador. Como o leitor consome cota, ele é o plano B, nunca o plano A. Na
web a tentativa direta é pulada, porque ali ela falharia sempre.

---

## 5. Tratamento dos estados

Os quatro estados são do fluxo, não da tela: cada um corresponde a um fim
possível da comunicação.

| Estado | Quando acontece | O que o usuário vê |
| --- | --- | --- |
| **Carregando** | enquanto as requisições correm | "lendo a página…", esqueleto de conteúdo e **botão cancelar** |
| **Sucesso** | a página trouxe uma receita | a prévia: nome, tempo, porções, fonte, ingredientes e passos numerados |
| **Erro** | as duas tentativas falharam, ou o servidor respondeu fora da faixa 2xx | "não consegui ler essa página", com a causa provável e três saídas: conferir a conexão, tentar de novo, usar outro link |
| **Ausência de dados** | a página respondeu, mas não declara receita | "não encontrei uma receita nesta página", explicando que páginas de receita única costumam publicar e listas nem sempre, com "tentar outro link" |

Duas decisões que valem registro:

- **Erro e ausência de dados são estados diferentes, de propósito.** Tratar "a
  página não respondeu" e "a página respondeu sem receita" como a mesma coisa
  esconderia do usuário qual das duas aconteceu, e as saídas não são as mesmas:
  numa vale tentar de novo, na outra não.
- **O carregando deixa cancelar.** Uma leitura que demora sem oferecer saída
  parece um app travado. O cancelamento aborta a requisição de verdade
  (`AbortController`), e uma resposta que chegue depois é descartada em vez de
  acender uma prévia que ninguém mais espera. Sair da tela aborta a leitura em
  curso pelo mesmo motivo.

Há ainda um quinto caminho, anterior à rede: **entrada inválida**. O endereço é
conferido antes de qualquer requisição, e o problema aparece como erro no
próprio campo — sem gastar rede nem cota.

---

## 6. Validação da entrada e cuidados com o conteúdo recebido

### 6.1 O portão do endereço

`validarEndereco()` é a única porta por onde texto digitado chega à rede. Ele
**remonta** o endereço a partir das partes conferidas, em vez de repassar o que
foi digitado.

| Entrada | Resultado |
| --- | --- |
| `https://site.com.br/receita` | aceito |
| `site.com.br/receita` | aceito — o `https://` é assumido quando falta |
| `http://site.com.br/x` | aceito, **promovido a https** |
| `https://site.com.br/x#ingredientes` | aceito, âncora descartada |
| `javascript:…`, `data:…`, `file:…`, `content:…`, `ftp:…` | **recusado** |
| `https://192.168.0.1/admin`, `https://127.0.0.1/x` | **recusado** (endereço numérico) |
| `https://localhost/x`, `https://roteador.local/x` | **recusado** (rede local) |
| `https://usuario:senha@site.com.br/x` | **recusado** (credencial embutida) |
| `https://site.com.br:8080/x` | **recusado** (porta explícita) |
| endereço com espaço, quebra de linha ou caractere de controle | **recusado** |
| texto vazio, ou acima de 2000 caracteres | **recusado** |

É isso que impede que o campo de link vire um canal para endereços de outro
contexto: o aparelho, a rede de casa, ou um esquema que não é a web.

### 6.2 O conteúdo que volta é tratado como dado de estranho

O texto da página foi escrito por alguém de fora do projeto. Antes de virar nome
de prato, ingrediente ou passo na tela, ele passa por um saneamento:

- marcação removida (`<b>`, `<img>`) **antes** de decodificar entidades — na
  ordem inversa, um `&lt;b&gt;` escapado viraria tag e o texto se perderia;
- caracteres de controle, espaços de largura zero e **marcas de direção**
  removidos: a `U+202E` inverte visualmente o que vem depois dela, e num nome de
  prato isso é um texto que aparenta uma coisa e é outra;
- espaços colapsados, normalização Unicode NFC, teto de 400 caracteres por
  campo;
- tetos de quantidade: 60 ingredientes e 60 passos;
- coerência de domínio: tempo acima de 24 h é descartado, pela mesma régua que
  `features/execucoes/validacao.ts` aplica ao tempo digitado na ficha.

Vale declarar o que **não** é risco neste caminho, porque muda o tamanho do
problema: o texto importado não chega ao banco, e as duas camadas de dados do
projeto usam parâmetros (`?` no `expo-sqlite`) ou o SDK do Supabase — nenhuma
concatena SQL. O destino do texto é o `<Text>` do React Native, que não
interpreta HTML nem executa nada, e o projeto não tem `WebView`.

---

## 7. Decisões técnicas

**O portão de "isto é uma receita?" é determinístico.** Ou a página declara
`@type: Recipe` com ingredientes dentro, ou o app diz que não encontrou. Não há
heurística sobre texto solto, nem limiar, nem pontuação de probabilidade. Assim
a resposta é verificável e o estado de ausência de dados é honesto: significa
exatamente "esta página não publica a receita em formato legível". O preço é
conhecido e aceito — uma página que tem receita mas não a declara é lida como
"sem receita", o que é melhor do que inventar ingredientes a partir de um
parágrafo.

**A chave é opcional e vive num lugar só.** `src/services/leitorDePagina.ts` é o
único arquivo que lê `EXPO_PUBLIC_JINA_API_KEY`, e o faz de dentro de uma função
— nenhuma constante no topo do módulo, mesmo padrão de `services/supabase.ts`.
Sem chave, a importação funciona igual, com limite de uso menor (§9).

**A importação consulta, mas não grava.** A etapa pede pelo menos uma operação
de consulta, envio ou atualização; a consulta está implementada inteira, com os
quatro estados. Guardar a receita-guia é outro assunto: exigiria tabela nova nos
dois bancos do projeto (`bancoLocal.ts` e `bancoRemoto.ts`), migração SQL com
política de RLS e operações novas em `FonteDeDados` — escopo que esta etapa não
pede e que entra junto com a tela da receita-guia.

**A tela segue a hierarquia de navegação do projeto.** `/importar` é alcançada
por `push` a partir do botão "+ importar" da tela de início e usa
`CabecalhoTela`, portanto tem os três caminhos de retorno: a seta, o gesto da
borda e o botão do sistema.

---

## 8. Como executar e testar a integração

### 8.1 Executar

```bash
npm install
npm start
```

A importação funciona **sem configurar nada** (§9). Entre com qualquer e-mail e
senha válidos e, na tela de início, toque em **"+ importar"**, ao lado de "suas
receitas-guia".

### 8.2 Roteiro manual

| # | O que fazer | O que deve acontecer |
| --- | --- | --- |
| 1 | tocar "+ importar" | abre `/importar`, com o campo de link e o botão âmbar |
| 2 | tocar "importar do link" com o campo vazio | erro no campo: "cole o endereço da receita"; **nada vai à rede** |
| 3 | colar `javascript:alert(1)` e importar | erro no campo: "use o endereço de um site, começando com https://" |
| 4 | colar `https://192.168.0.1/x` e importar | erro no campo: "endereços numéricos não são aceitos" |
| 5 | colar `https://www.tudogostoso.com.br/receita/114-brigadeiro.html` e importar | "lendo a página…" com cancelar, e depois a prévia: **Brigadeiro**, `25 min · 30 porções · tudogostoso.com.br`, 4 ingredientes e 3 passos numerados |
| 6 | tocar "importar outra", colar `https://www.receiteria.com.br/receita/bolo-de-cenoura-simples/` | prévia: **Bolo de cenoura simples**, `1h10 · 7 porções`, 6 ingredientes e 6 passos |
| 7 | colar `https://pt.wikipedia.org/wiki/Culinária` e importar | estado de ausência de dados: "não encontrei uma receita nesta página" |
| 8 | ativar o modo avião e importar qualquer link | estado de erro: "não consegui ler essa página", com "tentar de novo" |
| 9 | importar um link e tocar "cancelar" durante a leitura | volta ao campo, com o link preservado; nenhuma prévia aparece depois |
| 10 | importar, e durante a leitura tocar a seta de voltar | volta ao início sem travar; a requisição é abortada |

### 8.3 Verificação automatizada

```bash
npm run typecheck
npm test
npx expo export --platform android
```

A etapa acrescentou **53 testes** em duas suítes:

- `src/__tests__/importacao-de-receita.test.ts` (42) — o portão do endereço, a
  leitura do JSON-LD em todas as variações de formato, o saneamento do texto, a
  cascata das duas tentativas HTTP, a chave no cabeçalho e os três resultados
  possíveis;
- `src/__tests__/tela-importar.test.tsx` (11) — os quatro estados da tela, a
  entrada inválida que não chega à rede e o cancelamento.

Total do projeto: **538 testes em 25 suítes**, todos passando.

---

## 9. Configuração do serviço

### 9.1 A importação funciona sem configurar nada

O caminho padrão — leitura direta do site — não usa credencial. O leitor da Jina
também responde sem chave, com limite de **20 requisições por minuto** por
endereço de rede, o que basta para o uso real do aplicativo (uma importação por
toque do usuário).

### 9.2 Com chave, o que muda

| | Sem chave | Com chave gratuita |
| --- | --- | --- |
| Limite | 20 req/min | 500 req/min |
| Cota | ilimitada em volume | 10 milhões de tokens gratuitos |
| Custo | R$ 0 | R$ 0 dentro da cota |

### 9.3 Onde colocar a chave

1. copie `.env.example` para `.env` (o `.env` é ignorado pelo git — ver
   `.gitignore`);
2. preencha a variável:

```bash
EXPO_PUBLIC_JINA_API_KEY=cole-sua-chave-aqui
```

3. reinicie o servidor de desenvolvimento — variáveis `EXPO_PUBLIC_` são
   substituídas em tempo de build, então trocar o `.env` com o Metro rodando não
   tem efeito.

### 9.4 A outra integração do projeto segue o mesmo padrão

Esta não é a única comunicação externa da aplicação: o projeto já conta com a
integração com o **Supabase**, usada como banco de dados remoto e como serviço
de autenticação. A URL do projeto e a chave de API
(`EXPO_PUBLIC_SUPABASE_URL` e `EXPO_PUBLIC_SUPABASE_ANON_KEY`) ficam no mesmo
`.env` fora do versionamento e aparecem no `.env.example` apenas como nome, sem
valor — o mesmo cuidado aplicado agora à chave do leitor de páginas. Sem elas o
aplicativo roda em modo local, contra o SQLite do aparelho.

> **Nenhuma credencial está versionada neste repositório.** O `.env.example`
> traz apenas os nomes das variáveis, com o valor em branco.

> **Atenção ao que `EXPO_PUBLIC_` significa:** a variável vai para o pacote do
> aplicativo. Por isso aqui só entram chaves públicas por projeto, de leitura e
> descartáveis — a `anon` no caso do Supabase, uma chave de conta gratuita no
> caso do leitor. Credencial com custo real, ou com poder de ignorar as
> políticas de segurança do banco, não entra no aplicativo.

---

## 10. Limitações e escopo

1. **A receita importada não é guardada.** A prévia serve para ler a receita
   dentro do app; fechar a tela a descarta (§7).
2. **Páginas que não publicam JSON-LD não são lidas**, mesmo quando contêm
   receita. É consequência direta do portão determinístico (§7).
3. **Receita atrás de login, de muro de assinatura ou renderizada só por
   JavaScript** depende do leitor da Jina, e nem sempre funciona.
4. **O leitor é um terceiro.** Se `r.jina.ai` estiver fora do ar, o aplicativo
   fica só com a leitura direta — que cobre a maior parte dos casos no celular,
   mas nenhum na web.
5. **Sem cache:** importar o mesmo link duas vezes faz duas leituras. Reimportar
   o mesmo endereço é raro no uso real, e a economia não pagaria a camada.
6. **Importar de PDF ou de foto** não entra nesta etapa: os dois caminhos
   dependem de seletor de arquivo, de câmera e de uma etapa de extração que não
   é comunicação HTTP.
