# Fluxo de redes sociais

## Conferência do WhatsApp nas entregas

Na auditoria, a conferência automática de disponibilidade usa somente o caminho da página de conteúdo da AG LABS com HTTPS, sem parâmetros, fragmentos ou credenciais. Links para WhatsApp ou para outros domínios não são visitados. Redirecionamentos são sinalizados para conferência em separado. A checagem do endereço antigo considera o destino direto, inclusive entre asteriscos ou antes de reticências. Não busca o número dentro do texto de outro link.

Quando houver palavra-chave da AG LABS e mensagem de entrega, compare o link com o WhatsApp oficial no manual de Políticas Comerciais. O checklist reconhece o link curto antigo sem o nono dígito. Permite guardar o rascunho e a revisão, mas pede correção antes da aprovação e do agendamento. A regra não obriga a incluir WhatsApp. Ela não valida o titular, a disponibilidade da linha nem todos os formatos de telefone.

Na auditoria de entregas, confira separadamente a origem na Órbita, as linhas por post e a resposta geral por palavra-chave. Alterar uma tabela não corrige a outra. A posição em uma leitura serve para distinguir linhas com o mesmo código. Localize a publicação pelo identificador da mídia antes de editar. A conferência do WhatsApp é local, não abre o link, não altera registros e não envia respostas.

O Órbita é a central de controle: fila, aprovação, checklist, entregas, calendário e métricas.
A produção continua onde já está: AG LABS no repo `marketing`; Members, MeCard e Barberias com o Fred (OpenClaw).
O Órbita registra o post, mas não renderiza nada.

## Etapas

| Etapa | Quem move | O que precisa ter |
|---|---|---|
| Ideia | rotina de pesquisa, Fred, Claude, Antonio | título e referência |
| Briefing → Rascunho | quem produz | gancho, formato, CTA |
| Revisão | quem produz, com a mídia anexada | link da mídia (http) |
| **Aprovado** | **só o Antonio, na tela** | checklist obrigatório completo |
| Agendado | Claude (Postiz) | data e entregas do CTA concluídas |
| Publicado | fechamento diário | link publicado e `media_id` do Instagram |

Os agentes usam as ferramentas MCP `redes_listar_posts`, `redes_criar_post` e `redes_atualizar_post`.
Pelo MCP, um agente cria posts no máximo até a etapa Revisão. A ferramenta recusa o pedido de aprovar.

## Entregas por palavra-chave (AG LABS)

Quando o CTA pede para comentar uma palavra, a palavra vai em **Entregas do CTA**, no post. Enquanto as entregas abaixo não estiverem marcadas, o post não pode ser agendado:

1. **Página do conteúdo gratuito** publicada em `conteudo.aglabs.ia.br/conteudos/<slug>`. O processo está no README do repo `conteudos-gratuito`.
2. **Linha na tabela do n8n `MSG POR POST AGLABS`** com:
   - `codigo`: a mesma palavra da legenda (ex.: `PROMPT`);
   - `media_id`: o id do post no Instagram, que fica no `POSTIZ-AGENDAMENTO.json` em `channels.instagram.releaseId`;
   - `mensagem`: o texto com o link da página **deste** post.
   - Sem `media_id`, o n8n usa a `MSG INSTAGRAM AGLABS` (busca pelo código) e entrega a mensagem genérica. Com `PROMPT`, isso significa mandar a biblioteca inteira em vez da página do post.
3. **Biblioteca do app AG LABS**: quando o conteúdo é de imagem ou motion, um exemplo é adicionado à biblioteca.

### Erros que já aconteceram, e como são pegos agora

| Erro | Como é pego |
|---|---|
| Post sem `media_id` na tabela, entregando o link genérico | auditoria: `so_fallback` |
| Palavra-chave da legenda diferente da tabela | auditoria: `keyword_errada` / `keyword_ausente` |
| Página misturada (mesma página em posts diferentes) | auditoria: `pagina_repetida` |
| Link de conteúdo fora do ar | auditoria: `link_quebrado` |

A auditoria é a ferramenta MCP `redes_auditar_entregas`, que só lê dados. Ela deve rodar todo dia depois do fechamento dos publicados.

## Conciliação de 30/10/2026

- 34 das 35 pastas da `fila/` foram publicadas. `site6x1` estava agendado para 01/11 às 20h.
- Falhas só em canais secundários: Facebook (argon24, santoro) e LinkedIn (dicionario-motion, nano21, reuniao-agentes).
- Faltavam linhas por post para bolsa, potes, splash e vigia (todos com `PROMPT`). As 4 linhas foram adicionadas com o `media_id` do Instagram.
- `motion2` pede `MOTION` e recebe a página `/conteudos/motion` (6 prompts), mas o post fala em 5. É preciso confirmar se essa é a página certa.

## Produção: do briefing à capa (AG LABS)

1. **Briefing aprovado** (vem da rotina das 6h ou do Antonio) → quem produz move o post para Rascunho.
2. **Foto da capa:** gerada pelo `gerar-imagem.mjs` do repo `marketing`.
   - Rosto do Antonio: `gpt25` com as 4 referências de `_sistema/marca/avatar Antonio`, passadas como caminho local (viram data URI; não dependem de bucket).
   - Produto ou cena: `nano`.
   - O prompt pede o assunto nos 2/3 de cima e o terço de baixo mais calmo, para o texto.
3. **Capa:** `producao/<slug>/build/slides.html` no padrão das capas recentes (foto sangrada, degradê escuro embaixo, título condensado em caixa alta, linha laranja em itálico e o selo @ag_labs). Render com `render.mjs`.
4. **Envio para a Órbita:** botão **Enviar** no campo "Mídia principal" do post. Agentes usam `redes_anexar_midia` (por link) ou `POST /api/redes/midia` (multipart, token de agente com escopo tarefas/admin). O arquivo fica guardado na própria Órbita (tabela `social_media`) e o card mostra a prévia.
5. **Revisão:** Antonio vê a capa no card. Aprovada a capa, seguem os slides internos, a página gratuita e a linha no n8n.

### Editor de layout (06/11/2026)
- **Anexar o layout:** depois do render, rode na pasta do marketing `node ../orbita/scripts/enviar-layout.mjs producao/<slug>/build/slides.html <postId>` (com `ORBITA_MCP_TOKEN`). As imagens locais entram embutidas; o limite é 8 MB. Também vale arrastar o `.html` em **Enviar slides** ou mandar por `redes_anexar_midia`.
- **Editar:** no post aparece **Editar layout**. Clique seleciona, arrastar move, duplo clique edita o texto na própria arte; o dock embaixo troca cor, fundo, fonte, tamanho, peso, esconde e sobe para o bloco de fora. Ctrl+Z desfaz.
- **Gerar imagens:** o navegador desenha cada slide como o `render.mjs` (janela de 1080 px, só aquele slide, animações no fim) e envia os JPGs com os mesmos nomes dos slides atuais, então o agendamento usa a versão nova. Serve para carrossel (`id="s1".."sN"`) e para peça única (a página inteira).
- **Custo:** o VPS só guarda o HTML e os JPGs. Nada roda no servidor. O layout nunca vira capa nem entra no carrossel; scripts e eventos do HTML são removidos.

### Armazenamento e limpeza
- **Neon Object Storage (preferido):** projeto Neon `orbita-midia` (org ag labs, us-east-1, porque o storage ainda não existe em São Paulo), bucket `redes` com leitura pública. Na Vercel: `MEDIA_S3_ENDPOINT`, `MEDIA_S3_REGION`, `MEDIA_S3_BUCKET` e, como Sensitive, `MEDIA_S3_ACCESS_KEY_ID` (token_id) e `MEDIA_S3_SECRET_ACCESS_KEY`, de uma credencial com escopo storage:read/write. O post recebe o link público (`endpoint/redes/<arquivo>`), que o Postiz e o OpenClaw abrem direto. Grátis até 5 GB.
- **Sem essas variáveis:** o arquivo fica na própria Órbita (tabela `social_media`) e só abre com sessão ou token de agente.
- **Limpeza diária** (`/api/cron/midia`, 07h30 UTC): apaga a mídia de post **publicado há mais de 7 dias** e o arquivo **avulso com mais de 3 dias**. Apagar o post apaga as mídias dele. O link continua no post como registro.
- O bucket `carrosseis` do Supabase antigo não existe mais (o DNS não resolve desde 30/10).

## Quem faz o quê (automação)

| Etapa | Quem | Quando | Gatilho |
|---|---|---|---|
| Pesquisa e 3 briefings | Rotina na nuvem "Redes AG LABS: pesquisa e briefings" | seg–sáb, 6h | horário |
| Aprovar a ideia | Antonio, no Órbita | quando quiser | move de Briefing para Rascunho (ou exclui) |
| Produção (capa, miolo, legenda, página gratuita) | Claude Code: AG LABS com o Claude; Members, MeCard e Barberias com o Fred | ao aprovar a ideia | card em Rascunho |
| Revisão da arte | Antonio, no Órbita | quando quiser | Aprovado (ou volta com comentário nas notas) |
| Agendamento no Postiz | **o próprio Órbita** | no clique em Aprovar | ver abaixo |
| Fechamento e métricas | rotina diária | 7h30 | publicados do dia anterior |

### Por que a produção não é uma segunda rotina (ainda)
A produção roda na máquina: render em Chrome, Remotion, Replicate e as fontes da marca. Numa rotina na nuvem, cada execução teria que instalar tudo isso e receber as chaves. O plano:
1. **Agora:** produção sob demanda, comigo, seguindo `marketing/_sistema/pipeline/PRODUCAO-PADRAO.md`.
2. **Depois de cerca de 10 posts** passando pelos portões sem retrabalho: rotina de produção na nuvem às 8h, que pega os cards em Rascunho, produz e entrega em Revisão.

### Aprovar = agendar (desenho)
Ao mover para **Aprovado** no Órbita:
1. Valida o checklist e as entregas do CTA (já existe).
2. Envia as mídias do post para o Postiz (upload por URL) e cria o post no canal certo, na data marcada, com a legenda.
3. Guarda o id do Postiz no post e muda para **Agendado**. Se o Postiz falhar, o post volta para Aprovado com o erro nas notas.
4. O fechamento diário marca como **Publicado**, preenche o link e o `media_id` (vem do `releaseId` do Postiz) e roda a auditoria de entregas.
Sem data marcada, o Órbita sugere o próximo horário livre da grade. Nada é publicado sem o seu clique em Aprovar.

### Implementado (aprovar = agendar)
- **Aprovar** no Órbita agenda no Postiz:
  1. valida o checklist, a data e as entregas;
  2. sobe as mídias do post na ordem do carrossel (`…-01`, `…-02`…). Reel e vídeo levam só o MP4; imagem leva só imagens; **carrossel aceita imagens e vídeos juntos** (carrossel misto, como o F11 Astra de 07/09). Carrossel com vídeo sai **só no Instagram**, o único canal validado: Facebook e LinkedIn não aceitam vídeo dentro de carrossel e o Threads ainda não foi testado pelo Postiz. Essas redes ficam de fora (aviso no post, não conta como falha) em vez de receber um pedaço do carrossel. Carrossel só com imagens continua indo para todas;
  3. cria o post no canal da marca e guarda o id em `checks.postiz`;
  4. muda a etapa para **Agendado**.
- **Se faltar algo**, o post fica em Aprovado com o motivo na notificação. O botão **Agendar no Postiz** tenta de novo.
- **Fechamento** (`/api/cron/redes`, todo dia às 00h15 de Brasília): post publicado vira **Publicado**, com link e `media_id` (o `releaseId`); erro vira **Falhou**, com o motivo nas notas.
- **Post que saiu direto pelo Postiz** (ou foi apagado e refeito por lá, com outro id): o fechamento também encerra o cartão em Agendado cuja data já passou e que está sem vínculo, ou com vínculo para um post que não existe mais. Com link no cartão, só vale o post com o mesmo link, na mesma marca e rede. Sem link, vale a legenda, desde que um único post sirva e tenha saído a até um dia da data marcada. Na dúvida, o cartão fica como está.
- **Trava contra repetição:** cartão com link publicado e sem vínculo com o Postiz, ou vinculado pelo fechamento, não pode ser aprovado nem agendado de novo, nem nas outras redes. Vale para a tela, para os agentes e para a nova tentativa automática. Se o link foi colado por engano, apague o link do cartão.
- **Avisos na tela:** o cartão em Agendado sem vínculo e com a data vencida mostra "passou da data, falta conferir" (ou "já publicado, falta conferir", se tem o link) no lugar de "Sai …", e a janela do post oferece **Conferir no Postiz**. Post que a trava acima barra mostra o motivo, com o campo do link para corrigir, e não oferece Aprovar nem Agendar.
- **Mudanças depois de agendado** não vão para o Postiz. Para trocar algo, edite no Postiz ou cancele e reaprove.
- **Agentes** não marcam Agendado nem Publicado: esses estados vêm só do Postiz.

## Piloto automático (31/10/2026)
- **Sem checklist manual.** A aprovação do Antonio é o único ponto humano. O sistema confere sozinho: gancho, legenda, CTA e mídia; com palavra-chave, também se a legenda pede a palavra, se há página e se a mensagem da DM tem o link.
- **1 post por dia por marca, às 20h.** A data entra sozinha na criação (próximo dia livre). Ao aprovar, se a data já passou, estiver a menos de 2 h ou o dia estiver ocupado, vai para o próximo dia livre.
- **Ao aprovar:** o sistema confere se a página gratuita está no ar (precisa responder 200), agenda no Postiz e muda para Agendado.
- **n8n:** o workflow "Órbita → entregas AG LABS" consulta `GET /api/redes/entregas` (Bearer `OPS_TOKEN`) a cada 30 min. Grava a linha do código em MSG INSTAGRAM (ao agendar; PROMPT não entra, porque é sempre por post) e a linha com `media_id` em MSG POR POST (ao publicar), e confirma com `POST /api/redes/entregas`.

## Rotina única: pesquisa + produção (proposta)
Com 1 post por dia, uma rotina na nuvem, às 6h, faz o ciclo inteiro e entrega **1 post pronto em Revisão**:
1. **Pesquisa** (como hoje): repertório, sinal do momento, filtro e mix do ciclo de 6.
2. **Produção:** foto ou arte pela regra do protagonista, slides no padrão do formato e, no reel, voz no ElevenLabs e render no Remotion. Tudo passa pelos portões do `PRODUCAO-PADRAO.md`.
3. **Entrega:** página em `conteudos-gratuito` (push na `main`), legenda, CTA, palavra-chave, `pageUrl` e `deliveryMessage`.
4. **Órbita:** cria o post em Revisão (com a data do próximo dia livre às 20h) e envia a capa e os slides para o storage.
5. **Antonio aprova** → agenda no Postiz → o n8n grava as linhas → o fechamento marca Publicado.

O que a rotina precisa no ambiente da nuvem (claude.ai → ambiente "padrao" → variáveis):
- `REPLICATE_API_TOKEN` (gerar imagem), `MEDIA_S3_ACCESS_KEY_ID` e `MEDIA_S3_SECRET_ACCESS_KEY` (enviar as mídias para o storage do Neon);
- acesso de escrita aos repos `aglabs-core/marketing` e `conteudos-gratuito` (o push da página publica o site);
- conectores: Órbita, Postiz, n8na e ElevenLabs.

Até isso estar pronto, a produção roda aqui, comigo, a partir dos briefings das 6h.

## Rotina na nuvem só com conectores (31/10/2026)

A rotina "Redes AG LABS: pesquisa e produção (1 post/dia)" roda de segunda a sábado às 6h (BRT). Ela não usa chave de API no ambiente, só conectores:

- **orbita**: cria o post, anexa a mídia (`orbita_redes_anexar_midia`) e leva o post para Revisão;
- **postiz**: consulta o que já saiu e gera imagens (`generateImageTool`);
- **neon**: `presign_storage_object` gera um link de envio para o bucket `redes`, e a rotina sobe o arquivo com `curl -X PUT`;
- **n8na**: consulta as palavras-chave já usadas.

Repositórios: marketing (a arte vai numa branch `rotina/<slug>`), orbita (leitura) e aglabs-conteudos (a página gratuita vai na main).

**Layout editável (desde 07/11/2026):** em carrossel e imagem, depois do render a rotina roda `scripts/enviar-layout.mjs … --saida layout-orbita.html` (do repo orbita), sobe o arquivo no bucket como `text/html` e anexa por último, sem capa. Se a Órbita recusar (versão antiga no ar), o post segue só com os JPGs e o relatório diz "layout editável anexado: não". O `layout-orbita.html` não vai para o git.

## Storage: por que travava

O upload pela Vercel estourava o tempo em arquivos acima de cerca de 0,5 MB. O `aws4fetch` monta um `Request`, o corpo vira stream e é enviado sem `Content-Length` (chunked), e o storage do Neon fica esperando o fim. Agora o Órbita só assina (`client.sign`) e envia com `fetch` e o corpo inteiro. O fallback para o banco continua existindo.
