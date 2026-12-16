# Conferência do Bom dia

O painel e a consulta de estado mostram a última falha de uma rotina mesmo se houve sucesso nas 26 horas anteriores. A janela de 26 horas continua valendo para dizer se o último sucesso está desatualizado.

O recibo do Bom dia admite um motivo opcional de uma lista fechada. A etapa de preparo ocorre antes do envio. O diagnóstico do envio separa configuração, resolução de endereço, tempo esgotado, conexão, recusa, limite de requisições, indisponibilidade do provedor e resposta sem confirmação. Registros anteriores podem não ter motivo. O recibo não deve guardar o resumo, o destino, o corpo da resposta, o identificador da mensagem ou o texto da exceção.

O [contrato de sendMessage](https://core.telegram.org/bots/api#sendmessage) exige uma mensagem no resultado de uma chamada bem-sucedida. O servidor exige um identificador inteiro positivo em todas as partes e descarta seu conteúdo. O [identificador zero](https://core.telegram.org/bots/api#message) pode indicar envio pendente. A tentativa fica sem confirmação e conserva a reserva. Um sucesso com `result=accepted` indica o aceite pelo serviço. Com `result=nothing_actionable`, a rotina terminou sem conteúdo para enviar. Recibos antigos sem esse detalhe só informam o estado da execução. O aceite pelo serviço não comprova leitura.

Em caso de resultado incerto, conferir o destino antes de uma ação manual. A consulta seguinte do agendador pode responder 200 por haver uma reserva anterior. Isso não substitui o resultado da tentativa. Os horários, a reserva e os critérios de repetição continuam os mesmos.
