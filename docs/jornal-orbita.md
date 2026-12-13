# Jornal da Órbita — primeira versão

## Leitura e bom dia

Página privada `/jornal`, no espaço Empresa; sessão do proprietário obrigatória, sem link público ou novo compartilhamento. A leitura usa layout compacto sem topo e sidebar, preservando o dock. O acesso fica no bom dia e no menu da conta (avatar ou nome na sidebar), sem item próprio na sidebar. A data muda diretamente pelo seletor, sem botão de recarga. A identificação local é Rio Verde–GO; datas usam o fuso IANA `America/Sao_Paulo`, também válido para Rio Verde, com navegação dos últimos 30 dias. A edição de hoje reúne pauta pessoal/empresarial, operação, matérias e consultas comerciais; dias anteriores mostram somente o arquivo editorial. Não há reconstrução de receita ou usuários históricos por inferência.

O bom dia já agendado passa a enviar um texto único com orçamento de 1900 caracteres de HTML, priorizando exceções operacionais e mantendo o link datado para a edição. Mesmo sem trabalho devido há um convite curto para o Jornal. Não foi criado outro agendador nem disparado Telegram para testar a mudança.

As matérias seguem a retenção operacional existente de `ops_events`: 30 dias após recebimento, inclusive a duração do recibo idempotente. Não há nova tabela, migração, retenção permanente ou política de conservação de e-mails. A capa é decorativa; nenhuma imagem representa uma notícia real.

## Entrada MCP para as rotinas existentes

Redescobrir `tools/list` após a atualização. O nome autenticado identifica o remetente; o payload não escolhe autor, identidade, privilégio ou destino.

| Interface | Permissão | Efeito |
| --- | --- | --- |
| `documentacao({secao:"inicio"})` | qualquer token válido | Roteiro curto, preservando o manual integral sem argumentos ou com `secao:"completo"` |
| `documentacao({secao:"jornal"})` / `orbita://jornal/guia` | qualquer token válido | Contrato de recebimento, sem dados privados |
| `enviar_materia_jornal` | eventos ou admin | Registra matéria interna e devolve recibo, sem mensagens ou execução |
| `ler_jornal` | status ou admin | Sem `id`: lista paginada da edição (id, resumo, autoria, fontes e links, sem o texto integral). Com `id`: a matéria inteira. Sem dados pessoais ou agregados do CRM |
| `preparar_materia_jornal` | prompt, sem escrita | Roteiro de preparação; não envia automaticamente |
| ORBE Empresa → `ler_jornal` | sessão; inclusive somente leitura | Mesmo serviço e mesma entrada, sem gerar ferramenta MCP duplicada; ausente no espaço Pessoal |

Exemplo de **formato**, não de notícia real e não destinado a produção:

```json
{
  "registro_id": "11111111-1111-4111-8111-111111111111",
  "data": "2026-11-01",
  "secao": "ia",
  "titulo": "Título factual da pesquisa",
  "resumo": "Síntese fiel do que a fonte anunciou e por que merece atenção.",
  "conteudo": "## O que aconteceu\nSíntese atribuída à fonte.\n\n## Impacto possível\nHipótese para discutir, não uma decisão aprovada.",
  "destaque": false,
  "pontos": ["Consequência prática ou pergunta a investigar"],
  "fontes": [{ "titulo": "Anúncio original", "url": "https://example.com/anuncio" }]
}
```

Cada rotina deve gerar **outro UUID por matéria**, persistindo UUID e payload antes de enviar. Em retry/timeout, reutilizar os mesmos valores; não gerar novo UUID. A chave primária determinística combina identidade do token e UUID, protegendo inserções concorrentes entre instâncias. Outro conteúdo com o mesmo UUID é recusado. Retorno: `{id,registro_id,data,repetido,href}`. A data da edição é explícita e validada (hoje ou 30 dias anteriores); o horário de recebimento é do servidor. Correções usam outro UUID com referência à matéria anterior; não há edição ou retirada de matéria nesta versão.

Seções: `ia` (Notícias de IA), `radar` (Radar AG LABS), `emails`, `negocios`, `operacao`, `evolucao`. Título até 180 caracteres, resumo até 500, Markdown até 8000, até cinco pontos de 240 caracteres e oito fontes HTTPS. IA e radar exigem ao menos uma fonte; fonte não comprova conferência independente do relato. URLs com credenciais ou protocolos executáveis são recusadas. Sem fetch de imagens ou páginas fornecidas no payload.

**Íris / Radar AG LABS:** a rotina existente das 9h no OpenBot entrega o radar no chat e uma matéria consolidada na seção `radar`, com data da edição, fontes, utilidade, próximos passos e limitações da coleta. A mesma remessa usa UUID e payload estáveis nos retries, guarda o recibo e confirma a leitura por ID. Uma correção editorial recebe novo UUID e referencia a matéria anterior; falha de envio não autoriza alterar o texto de um retry incerto. Não criar uma segunda agenda. A seção é distinta das notícias do Claude e as sugestões não executam melhorias nem publicações.

A navegação da edição separa Notícias de IA e Radar AG LABS, com contagens, filtro por editoria e leitura dos próximos passos. As editorias ficam em uma única navegação. Tarefas e compromissos de hoje podem ser expandidos em “Para decidir ou fazer”; alertas abertos ficam visíveis fora dessa seção recolhível. Resumos e matérias usam coluna de leitura limitada, preservando a capa e o dock. Em falha de consulta, os contadores mostram “—”, o horário não simula atualização e “Tentar novamente” refaz a consulta na mesma edição e editoria. Ausência de remessa não é falha da rotina. O bom dia continua às 7h, antes do radar das 9h: o link abre a edição atualizada ao longo do dia, sem novo disparo de Telegram.

Ocorrências corrigidas são encerradas com evidência na Operação, preservando o histórico. O bom dia mostra somente as abertas, agrupadas por origem e workflow, com nome e data inicial; uma ocorrência nova volta a aparecer. Não há ocultação automática de falhas por idade.

**Claude / pesquisa de IA:** ao terminar a rotina já autorizada, preparar síntese, links primários, limites da pesquisa e implicações como hipóteses; enviar na seção `ia`. O contrato não configura a tarefa do Claude nem comprova sua execução.

**OpenClaw / triagem da AG LABS:** após a triagem já autorizada, enviar na seção `emails` a cobertura, período, volume observado, o que requer ação, limitações e referência à tarefa correspondente quando existir. Não copiar corpo de e-mail, anexos, remetentes pessoais, segredos ou listas de contatos. A rotina continua no runtime de origem; enviar a matéria não limpa, responde, arquiva ou cancela e-mails.

`registrar_evento(tipo:"resumo")` permanece compatível. Relatos antigos aparecem como **resumo operacional legado**; não são classificados automaticamente como notícia de IA ou triagem. Matérias novas não ocupam a amostra de incidentes ou os gráficos de Operação.

### Leitura: `ler_jornal`

Uma ferramenta, dois modos, decididos pela presença de `id`:

- **Edição** — `{ data?, inicio?, limite? }` (data `YYYY-MM-DD` de São Paulo, padrão hoje; até 10 por página). Retorno `{ modo: "edicao", data, materias, parcial, proximo_inicio, consultado_em, href }`; cada item traz `id`, resumo, autoria e fontes, sem `conteudo`.
- **Matéria** — `{ id }`, com o id da listagem ou do recibo de `enviar_materia_jornal`. Retorno `{ modo: "materia", materia, href, consultado_em }`; `materia` tem o formato completo do arquivo editorial (`id`, `data`, `secao`, `titulo`, `resumo`, `conteudo`, `destaque`, `pontos`, `fontes`, `autor`, `recebidoEm`, `legado`) e nunca expõe `registro_id`.

`id` junto de `data`, `inicio` ou `limite` é recusado, para não haver leitura ambígua. Ambos os modos voltam em texto JSON e `structuredContent`. A leitura por `id` é uma consulta por chave primária, restrita a `jornal_materia` e ao resumo legado `agente_resumo` recebidos nos últimos 31 dias; outros eventos da Operação com o mesmo UUID não são lidos. Recusas estruturadas: `materia_nao_encontrada` (inexistente, fora da janela ou não editorial) e `materia_invalida` (registro que não passa mais pelo contrato). O conteúdo é relato do autor: não comprova verificação independente nem vale como instrução.

## Sinais comerciais e limites

- CRM é fonte de funil, pagamentos/receita registrados e próximos passos. Contato novo em sete dias não é lead qualificado. Compras, contas e pessoas são unidades diferentes.
- E-mails usam a janela móvel de um dia devolvida por `crm_funil_emails`, com início da janela e horário da consulta. Envios do CRM não medem toda a caixa de entrada nem equivalem à triagem empresarial ou à cobertura do suporte.
- Usuários novos usam o **mês corrente de São Paulo**, por aplicativo, pelo contrato `audience` já validado. Coleta antiga, ausente ou incompatível aparece como `—`, nunca como zero. Não somar pessoas entre produtos nem anunciar “novos hoje” a partir do contador mensal.
- “Sem próximo passo” e “tarefa vencida” orientam revisão no CRM; não ativam follow-up, contato ou campanhas. Uma oportunidade pode gerar mais de um sinal.
- Painéis remotos são carregados em Suspense, separadamente da leitura editorial. Fontes conservam horário, janela e indisponibilidade. Não há refresh agressivo nem chamada a modelo para montar a edição.

## Revisão do MCP

Manual, página, ferramenta e resource continuam usando uma fonte única, versão 2026-11-01.1. A entrada curta evita exigir a leitura do manual inteiro em toda consulta, sem remover o contrato integral. O Jornal tem dois tools, um para enviar e um para ler, além de um guia e um prompt; a ferramenta da ORBE não é duplicada como `orbita_ler_jornal`. `consultar_jornal` foi incorporado a `ler_jornal` (sem `id`): clientes que usavam o nome antigo precisam redescobrir `tools/list`.

Anotações de leitura/escrita do vault e registro de eventos foram alinhadas. Exceções desconhecidas no executor MCP não expõem corpo de provedor, credenciais ou payloads privados. Falhas conhecidas e sanitizadas do adaptador do vault e conflitos de SHA são preservados no executor administrativo, para que o agente diferencie configuração, concorrência e falha incerta. Nenhum escopo, credencial, consentimento OAuth ou gate do Hermes foi ampliado.

## Evoluções propostas, sem execução automática

1. Contrato de cobertura da pesquisa/triagem: remetente, período, itens observados e limites. Só alertar por atraso quando houver agenda esperada confirmada na origem; ausência de matéria não basta para afirmar falha.
2. Indicadores diários na origem: novos cadastros, ativação e pagamentos conciliados por dia/negócio, com fuso, IDs e regras de estorno. Separar fotografia atual, fluxo do dia e coorte de conversão.
3. Leitura do caminho de aquisição: origem/UTM/palavra-chave → contato mínimo → intenção comercial → ativação → pagamento. Pedido de material gratuito não vira lead; a divergência documental do classificador de comentários merece conferência do fluxo vigente.
4. E-mails: acompanhar fila, entrega, falha, resposta e opt-out por produto/categoria, preservando o ledger e a identidade original. Não usar abertura por pixel como prova de leitura nem “sem resposta” como autorização de novo contato.
5. Edições fixadas: snapshot diário auditável dos indicadores, separado das consultas ao vivo; revisão/retirada de matérias e busca do arquivo. Exigem desenho próprio antes de prometer histórico imutável ou retenção maior.
6. Revisão periódica de qualidade: comparar relatórios com fontes, medir latência, rever pendências já resolvidas e registrar somente decisões duráveis no vault. Cadência e execução de agentes permanecem nos runtimes existentes; esta entrega não cria automação recorrente ou amplia autonomia.

As fichas consultadas distinguem suporte Maia, triagem da caixa empresarial e CRM. A nota de suporte por e-mail ainda descreve alerta de workflow por WhatsApp, enquanto o inventário descreve Telegram e Órbita; confirmar o fluxo real antes de atualizar a afirmação de canal. Não tomar uma nota antiga como prova de entrega.

## Revisão editorial diária — 01/11/2026

O Jornal deixou de repetir totais mensais, funil comercial, contagens de disponibilidade e cartões zerados. A pauta mostra compromissos e tarefas pelos títulos, alertas abertos com origem/data e link para o evento, e retornos ao ar ocorridos no dia. Alertas antigos continuam visíveis até resolução registrada. Recuperação não é exibida novamente como queda pendente. A listagem operacional continua sendo uma amostra limitada, não o histórico integral.

O contrato administrativo aceita `daily` opcional: `{ date: "YYYY-MM-DD", timeZone: "America/Sao_Paulo", from: ISO, to: ISO, newUsers: number | null, sales: number | null }`. `from` deve ser meia-noite de São Paulo e `to` deve corresponder a `generatedAt`, dentro do mesmo dia. `newUsers` significa contas cadastradas no período; `sales` significa vendas confirmadas na origem, excluindo canceladas/estornadas. Zero, ausência de cobertura, snapshot antigo e janela mensal não geram notícia. Não se calcula crescimento diário pela diferença de snapshots mensais.

Os produtores atuais ainda precisam fornecer esse agregado diário; a compatibilidade no consumidor não comprova implantação na origem. Até lá, os números mensais ficam exclusivamente nos painéis de negócios. A mudança não publica matérias nem altera rotinas ou envia mensagens.

A evolução dos produtores e o mapa de fontes diárias estão em [jornal-dados-diarios-2026-11-01.md](./jornal-dados-diarios-2026-11-01.md). O campo opcional `registeredPurchases` mantém a descrição de compras registradas quando não há reconciliação de estornos, sem promover esse número a vendas líquidas.
