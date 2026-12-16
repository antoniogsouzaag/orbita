# Cobertura das consultas n8n

A tela Automações, o contexto operacional e o MCP `automacoes_operacionais` consultam a mesma função em `src/server/ops.ts`. São leituras; não executam workflows, enviam mensagens ou resolvem ocorrências.

## Fontes independentes

Cada instância consulta inventário e execuções em paralelo. Uma resposta inválida ou indisponível não elimina a resposta válida da outra consulta. Se uma página posterior do inventário falhar, as páginas válidas permanecem como amostra parcial. IDs repetidos entre páginas não aumentam a contagem.

- `ok`: ambas as consultas responderam com o contrato esperado; não comprova execução saudável dos workflows.
- `workflowsAvailable`: todas as páginas tentadas foram recebidas e validadas. `workflowsPartial` ainda indica cursor repetido ou limite de dez páginas; também indica páginas preservadas antes de falha posterior.
- `executionsAvailable`: a página de execuções respondeu com contrato válido. Falha não equivale a zero execuções.
- `errorsPartial`: a API informou outra página. A leitura traz até 25 falhas; a lista não representa todo o histórico.
- `error` e `executionsError`: mensagens controladas da aplicação; não propagam payloads, credenciais ou detalhes do transporte.

O gráfico soma apenas os registros presentes nos seus 14 dias de calendário. A lista pode incluir ocorrências antigas ainda abertas e execuções antigas da API; seu total é separado do gráfico. Com cobertura indisponível e sem registros, o indicador exibe ausência de dado em vez de zero confirmado.

## Documentação do vault

Uma linha de `Automações Ativas` pode conter vários IDs separados por vírgula, ponto e vírgula ou quebra HTML. `ids` preserva todos; `id` mantém o primeiro por compatibilidade. A comparação exige vínculo de instância pelo hostname documentado, pelo nome exato do ambiente ou pelo identificador VPS. IDs de outro runtime não comprovam documentação do workflow n8n.

Documentado, configurado, consultado, executado e resultado verificado continuam sendo estados distintos. As consultas não criam recibos de execução nem demonstram que o alerta global recebeu todas as falhas.

## Falhas retidas e alertas vinculados

A amostra de `status_ao_vivo` vem dos registros da Órbita. A consulta `automacoes_operacionais` lê uma página de até 25 erros por instância. Só quando há erros, uma única leitura adicional procura o endereço exato de cada execução entre os eventos `workflow_error` disponíveis, inclusive fora da janela do painel. URLs de instâncias diferentes não se confundem. Sem endereço ou com endereço divergente, não há prova de vínculo. A retenção da origem e a da Órbita podem ser diferentes.

O resumo considera a página inteira depois de deduplicar as execuções. Mostra até dez linhas por instância, mais recentes primeiro. O recorte de 24 horas considera o início da execução e separa o modo manual conhecido. Um modo ausente ou inesperado fica sem classificação. A ausência de ocorrência correspondente não prova que um aviso falhou, nem que alguém o recebeu ou leu.

Um registro criado na resolução direta (`n8n-api:`) permite reconhecer a resolução, mas sozinho não comprova recebimento pelo coletor. Se a comparação estiver indisponível, as falhas da origem permanecem visíveis sem contagem de vínculos. Não se lê o conteúdo dos alertas ou das execuções para a comparação. A consulta não grava incidentes, não emite alertas e não reexecuta fluxos.

## Destino de erro por fluxo ativo

A tela Automações, o contexto ao vivo e a consulta `automacoes_operacionais` usam as mesmas páginas do inventário. A contagem considera apenas os ativos visíveis. A leitura pede `excludePinnedData=true`, projeta campos explícitos e descarta as configurações, o corpo dos nós e os identificadores de destino antes de devolver o resultado. A tela indica a situação por linha. O resumo usa apenas contagens por instância.

| Informação disponível | Leitura |
| --- | --- |
| Referência direta na configuração, destino ativo na mesma instância e Error Trigger habilitado na versão publicada | Destino ativo com gatilho |
| Sem referência externa e com gatilho próprio habilitado na publicação | Tratamento no próprio fluxo |
| Configuração conhecida sem referência nem gatilho próprio na publicação | Sem destino direto. Pode existir controle alternativo |
| Destino inativo, arquivado, sem gatilho, com gatilho desativado ou fora do inventário visível completo | Revisar. Um destino fora do escopo pode existir sem estar acessível |
| Referência dinâmica ou inválida, dados insuficientes, versão incoerente, ID repetido ou destino ausente de uma página parcial | Sem confirmação |

O índice é isolado por instância e vale só para a consulta em curso. A classificação consulta `settings.errorWorkflow` do inventário e o gatilho em `activeVersion.nodes`. Se a API omitir a versão publicada, os nós do editor só são considerados quando a revisão informada coincide com a ativa. Uma revisão sem confirmação na origem ou no destino impede a classificação como rota ativa. Um valor nulo explícito em `activeVersion`, um marcador de arquivamento que não seja booleano ou um tipo de nó vazio preserva a incerteza. Uma referência sem destino configurado ou com o marcador padrão permite verificar o gatilho interno. Uma referência estática ao próprio ID exige um gatilho.

A leitura considera o primeiro destino e o tipo padrão `n8n-nodes-base.errorTrigger`. O gatilho pode ter um tipo personalizado em outras instalações. A análise não verifica credenciais, entrega, condições posteriores, caminhos alternativos ou recibos do coletor. Compare a ocorrência automática com o registro correspondente. A [documentação do gatilho de erro](https://docs.n8n.io/integrations/builtin/core-nodes/n8n-nodes-base.errortrigger/) explica por que uma execução manual não comprova o percurso de uma falha automática. Para as versões, consulte [salvamento e publicação](https://docs.n8n.io/workflows/publish/).

## Alertas e resoluções na tela de Automações

O resumo confere as falhas que o n8n devolveu, incluindo as resolvidas. Usa as mesmas ocorrências e a mesma consulta de histórico que a lista já carregava. Não faz nova leitura nem grava eventos. Quando não há execuções para comparar, o resumo não aparece. Os avisos de página parcial e de fonte indisponível continuam independentes.

- **Alerta vinculado** indica um evento de erro recebido com o mesmo endereço completo de execução. Contam também os eventos antigos já carregados para conferir resoluções.
- **Sem alerta vinculado** indica uma execução na consulta sem esse vínculo. O aviso pode ter chegado por outra via. Não repetir um envio ou uma cobrança para verificar.
- **Só no histórico consultado** identifica ocorrências que a consulta ao n8n não trouxe. Não entram nos dois totais.

Os registros de origem `n8n-api:` criados pela resolução direta não provam recebimento de alerta. Uma resolução anterior e um aviso posterior da mesma execução contam uma vez, mantêm a resolução e exibem o vínculo. O gráfico dos últimos 14 dias e o total de pendências têm bases diferentes do resumo de alertas.
