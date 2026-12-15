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
