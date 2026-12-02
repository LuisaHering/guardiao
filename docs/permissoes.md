# Permissões por papel

Este documento registra quem vê e quem edita o quê no Guardião, e **onde cada regra
é garantida**: no banco (vale mesmo se alguém contornar a tela) ou só na interface.
Essa distinção importa para o hardening.

## Papéis

- **Idoso (titular):** a pessoa a quem os dados pertencem.
- **Familiar:** quem acompanha. Pode ser **administrador** (cria o perfil, convida e
  remove pessoas, gerencia acessos) ou não.
- **Cuidador:** quem registra o dia a dia.

Papel e administração são eixos separados: um familiar administrador não é um papel
à parte, é um familiar com a marca de admin.

## O que cada papel enxerga no menu

| Área | Idoso | Familiar | Cuidador |
|------|:-----:|:--------:|:--------:|
| Painel, alertas, perfil | sim | sim | sim |
| Medicação, diário, sintomas, timeline | não | sim | sim |
| Consultas, pauta médica, receitas | não | sim | sim |
| Exames: valores e laudos | não (menu) | sim | sim; pode conferir um resultado (seção abaixo) |
| Pedidos de exame | não (menu) | sim | sim |
| Tendências | não | sim | sim |
| Observações | não | sim | **não** |
| Visão 360 | não | sim | **não** |
| Preferências e história, folha de cuidado | sim (preferências) | sim | sim |
| Diretivas | sim | sim | **não** |
| Documentos | sim | sim | só os marcados "levar nas consultas" e o que enviou |
| Emergência | não | sim | sim |
| Rede e acessos | não | só admin | não |

Quem cuida vê os exames, os valores, os laudos e as tendências (decisão de 25/11/2026, que
substitui a restrição anterior). Continuam com a família a leitura feita pela IA (observações e
visão 360) e as diretivas. As **notificações** seguem a regra da modelagem (seção 3.12): quem
cuida recebe o operacional, e não os alertas clínicos.

## Quem pode escrever, e onde a regra é garantida

| Ação | Quem pode | Garantido no |
|------|-----------|--------------|
| Gerar uma diretiva | titular ou administrador | **banco** (função `gerar_diretiva`) |
| Alterar uma diretiva já gerada | ninguém | **banco** (gatilho de imutabilidade) |
| Criar um alerta | só o sistema | **banco** (sem INSERT para usuários) |
| Alterar o texto de um alerta | ninguém; cada pessoa só marca o seu como lido | **banco** |
| Editar o perfil do idoso | administrador | **banco** (RLS) |
| Convidar ou gerenciar vínculos | administrador | **banco** (RLS) |
| Registrar medicação, diário, sintomas, consultas, exames, preferências | qualquer membro | **banco** (RLS por vínculo) |
| Adicionar alergia, condição ou contato de emergência | qualquer membro | **banco** (RLS por vínculo) |
| Alterar ou remover alergia, condição ou contato de emergência | só o administrador | **banco** (gatilho `guarda_so_admin`) |
| Alterar ou remover diário, humor, sintoma, preferência ou memória (inclui confirmar e descartar) | quem escreveu ou o administrador | **banco** (gatilho `guarda_autor_ou_admin`) |
| Marcar um sintoma como resolvido, ou reabrir | qualquer membro | **banco** (mesmo gatilho, só para os campos da resolução) |
| Ver ou mexer nos dados de outro idoso | ninguém | **banco** (RLS por vínculo) |
| Cuidador ler observações, visão 360 e diretivas | não | **banco** (leitura só para familiar e titular) |
| Gravar uma visão 360 ou observações (e mandar os registros à IA para isso) | família e titular | **banco** (gravação só por quem lê) e **rota** |
| Marcar uma divergência como conferida, ou voltar a mostrá-la | quem é da família | **banco** (RLS; quem cuida não lê nem grava, e a conferência não é reescrita) |
| Criar pasta e enviar documento | só o administrador | **banco** |
| Quem cuida ver pasta, ou documento não marcado que não enviou | não | **banco** (inclui o arquivo no Storage) |
| Cuidador ler alertas clínicos ou o texto de alerta de outra pessoa | não | **banco** |

Remover pede confirmação na tela, e o botão só aparece para quem pode. As três primeiras
informações têm regra mais apertada porque alimentam a ficha e o QR de emergência. Testado em
`20261129140000_quem_pode_alterar.sql`.

## Verificação no banco

A migração `20261124090000_hardening_leitura_por_papel.sql` leva um teste embutido: cria
um idoso e três pessoas (familiar, cuidador e alguém de fora), simula cada uma chamando
como usuário logado e confere o que o banco devolve. O esperado é que o familiar leia
tudo, o cuidador veja só o alerta operacional e só o próprio texto, e quem é de fora não
leia nada. A leitura de exames por quem cuida foi aberta depois, e é conferida (junto com o
bloqueio a quem é de fora) em `20261125140000_exames_visiveis_e_remedios_esperando.sql`. Tudo é desfeito no fim, e se alguma conferência
falhar a migração inteira é recusada.

A migração `20261124100000_testes_regras_do_banco.sql` repete o método para as demais
regras do banco: o alerta de alergia e o de medicação chegam à cuidadora, usuário logado
não cria nem reescreve alerta (só marca o próprio como lido), uma diretiva gerada não se
altera e não é inserida por usuário, mensagem de chat não se edita nem se escreve em nome
de outra pessoa, e quem é de fora não lê nem escreve no cuidado de um idoso alheio.

## Documentos

O administrador guarda certidões, carteirinha do plano e outros arquivos em pastas. A permissão
de quem cuida é **por documento**: ela não vê pastas, só o que estiver marcado como "levar nas
consultas" e o que ela mesma enviou. Os arquivos ficam em um bucket privado, abertos por link
temporário. Não há exclusão física: "remover" esconde. As pastas automáticas (exames, receitas,
consultas, diretivas e folha de cuidado) são montadas a partir do que já existe, sem copiar
arquivo.

**Envio de um papel.** Quem cuida (ou qualquer membro) envia a foto de uma receita, pedido de
exame, atestado ou outro papel. Ela aparece na mesma lista dos outros documentos, com "enviado
por", e o administrador recebe um aviso com o link para Documentos. Para apagar um papel desses,
a tela mostra antes o que sai junto. Guardar em pasta ou marcar para consultas conta como a
família ter aceitado o envio. Quem
enviou não consegue marcar o próprio envio para consultas nem colocá-lo em uma pasta. Um
registro nunca pode apontar para o arquivo de outro (caminho único e imutável): sem isso, criar
um registro apontando para um arquivo escondido daria acesso a ele. Os documentos não são
enviados à IA, com duas exceções: a foto de receita ou de pedido de exame enviada por esse
caminho (seção abaixo) e o "Ler como receita", quando a família escolhe.

**Há uma leitura de receita só** (`/api/ia/papel` e `lib/leituras.ts`), usada pelo envio por foto e
pela tela Receitas, com as mesmas regras de interpretação (`classificarRemedio`): semanal, mensal,
dose única, duração, "parar" e remédio que já está na lista. Mudam as telas: quem cuida confere uma
pergunta por vez; na tela Receitas a família corrige os campos, e o que não entraria sozinho vem
desmarcado e com o motivo. Nos dois caminhos vão à IA a imagem e os nomes e doses dos remédios em
uso, para ela apontar o que já está na lista.

Regras testadas nas migrações `20261124130000_documentos.sql` e
`20261125100000_consulta_e_documentos.sql`.

### Apagar o que foi enviado errado

Vale para receita, pedido de exame, resultado e qualquer outro papel enviado. Cada pessoa apaga só
o que ela mesma enviou; o administrador, qualquer envio.

| Momento | O que acontece |
|---------|----------------|
| Antes de a família aceitar | apaga na hora, e a família não recebe aviso novo (os avisos daquele envio saem dos não lidos) |
| Depois do aceite | vira um pedido: o administrador é avisado, vê no pop-up o arquivo e o que sairia, e confirma ou não. Até a resposta, nada muda; quem pediu pode desistir |

Conta como aceite: o administrador marcar a foto como certa ou corrigi-la, aprovar um remédio
dela, cadastrar o que tinha ficado esperando, concluir o exame a partir dela, guardar o arquivo em
uma pasta ou marcar "levar nas consultas".

**Apagar desfaz o que veio daquele arquivo**, e a tela lista isso antes. A lista não é um texto
fixo: o banco executa a exclusão, anota o que fez e desfaz tudo.

- Remédio que a foto colocou sai da lista. Se já havia dose marcada ou já tinha sido revisado, ele
  é encerrado e o histórico fica.
- Mudança de dose ou horário que veio da foto volta ao que era, a não ser que o remédio tenha sido
  mudado de novo depois.
- O que estava "Esperando a família" sai.
- O pedido de exame da foto sai, com a tarefa e o lembrete. Se ele já tem resultado ou foi
  concluído, continua na lista e sai só a foto.
- Num resultado, os valores conferidos a partir dele saem de Resultados e das tendências, o pedido
  para alguém conferir é cancelado, e o exame volta ao estado de antes (um resultado sem pedido sai
  da lista). Valores digitados antes de 25/11/2026 não têm essa ligação, e a tela avisa.

Quem cuida é avisado quando a confirmação muda algo, quando o administrador apaga um envio de
outra pessoa e quando a lista de remédios muda por uma exclusão feita por outra pessoa.

Não há exclusão física: registros e arquivos ficam escondidos. O aplicativo não consegue apagar
direto na tabela um envio que já tem algo ligado a ele; só pelas funções. Regras testadas em
`20261125230000_apagar_o_que_foi_enviado.sql`.

## Ida ao médico (quem cuida)

Dois botões principais: **Gravar a consulta** (começa na hora) e **Contar sobre a consulta**
(texto, que a pessoa pode ditar pelo teclado). Gravar e contar no mesmo dia ficam no mesmo
registro; uma segunda gravação vira outro registro, para nada ser sobrescrito. O áudio **não é
transformado em texto** e não é enviado à IA. Se a volta for marcada, o banco cria a tarefa
"Consulta de volta" e avisa o administrador (quem cuida não cria tarefas diretamente).

O aplicativo **não pede nem registra autorização para gravar** (decisão de produto): essa
responsabilidade fica com quem grava.

Entre os apoios da tela, "Mostrar ao médico" reúne alergias, doenças, remédios em uso e as
queixas dos últimos 60 dias, "O que perguntar" mostra a pauta em aberto com os detalhes (é também a
tela do menu de quem cuida, com o mesmo nome) e fica em vermelho enquanto houver pergunta em
aberto.

Proteções da gravação: a tela é mantida acesa quando o navegador permite; há o aviso "Não
feche nem bloqueie o celular"; o áudio é guardado em pedaços; interrupções (microfone
desligado, tela bloqueada, erro) são anunciadas e o que foi gravado até ali é salvo; se o envio
falhar, dá para tentar de novo ou salvar no celular. A gravação continua ao trocar de tela
dentro do aplicativo. **Limite:** nenhuma dessas proteções impede o navegador do celular de
parar de gravar; elas reduzem o risco e avisam. Recarregar ou fechar a página perde o áudio que
ainda não foi guardado.

**Há um gravador só** (`components/gravacao.tsx`), para quem cuida e para a família: mantém a tela
acesa quando o navegador permite, avisa se a gravação for interrompida e continua ao trocar de tela.
Muda o destino: o áudio de quem cuida vai direto para a consulta de hoje; o da família espera o
formulário "Registrar consulta que já foi" ser salvo, e uma faixa no alto leva de volta a ele ou
permite descartar. Recarregar ou fechar a página pede confirmação enquanto houver áudio não salvo.

**A ficha de saúde é montada num lugar só** (`lib/ficha-saude.ts`): alergias (com a reação),
doenças e remédios **em uso no dia** (ativos, já começados e não encerrados). Usam a mesma função a
emergência de quem cuida, "Mostrar ao médico", a folha de cuidado, a Visão 360 e a conversa com a
IA. Se a leitura falhar, nenhuma delas trata isso como "não há alergia". A página pública do QR é
uma função do banco e repete a regra de remédio em uso, testada em
`20261129170000_qr_so_remedio_em_uso.sql` com os mesmos casos do teste do aplicativo.

## Remédios: agenda e confirmação

Cada remédio tem frequência (todo dia, dias da semana, a cada tantos dias, todo mês ou a cada
tantos meses, uma dose só ou só quando precisar), momento do dia (por período: manhã, tarde, noite; ou em horário específico) e
duração (sem data para acabar, por alguns dias ou até uma data). Cada dose é um registro
próprio. A dose por período aparece como atrasada quando o período acaba (manhã às 12:00,
tarde às 18:00, noite às 23:00); a de horário específico, 30 minutos depois da hora.

| Ação | Administrador | Demais membros | Garantido no |
|------|---------------|----------------|--------------|
| Adicionar remédio | vale na hora | vale na hora e vai para revisão | **banco** |
| Mudar dose, horário ou suspender | direto | vale na hora e vai para revisão | **banco** (função que guarda o estado anterior) |
| Aprovar ou negar uma revisão | sim | não | **banco** |
| Registrar dose | sim | sim | **banco** |

**Tudo o que quem não administra faz vale na hora**, e o administrador revisa: um pop-up
aparece ao abrir o aplicativo (e é conferido a cada 30 segundos enquanto ele está aberto),
além do aviso no sino. Aprovar não muda nada. Negar desfaz: um remédio novo sai da lista,
uma mudança volta ao estado anterior e um remédio suspenso volta; quem cuida é avisado.

- Há no máximo uma revisão aberta por remédio. Mudanças seguidas se somam, e negar volta ao
  último estado que o administrador conhecia.
- Se o administrador editar o remédio com revisão aberta, a revisão se encerra, para que um
  "negar" posterior não desfaça a edição dele.
- Quem não administra não escreve direto em um remédio já revisado nem cria revisão: as duas
  coisas passam pela função do banco, que guarda o estado anterior de verdade.

Esta foi uma escolha de produto: o cuidado não pode esperar a revisão. O custo é que um erro
de nome, dose ou suspensão fica em uso até alguém revisar. O aplicativo não envia
notificação para o celular fechado, então a revisão depende de o administrador abrir o
aplicativo.

Na lista de hoje, "Dei todos" marca apenas as doses cuja hora já chegou, depois de a pessoa
conferir a lista, e não altera o que outra pessoa tenha marcado.

No mensal, a dose cai no mesmo dia do mês do primeiro dia (ou no último dia, nos meses mais
curtos). A dose única continua pendente até ser marcada como dada; "não dei" a mantém na lista,
e desmarcar a reabre.

Duas proteções contra erro de dose:

- Se o horário de um remédio muda depois de uma dose registrada, o registro continua valendo
  para a dose mais próxima. Sem isso, uma dose já dada voltaria a aparecer como pendente.
- Uma dose registrada a partir de uma conversa nunca sobrescreve um registro existente.

O alerta de silêncio conta só os dias em que havia dose prevista, então um remédio semanal
não gera alarme falso. O sistema não envia notificação no horário da dose: o horário
organiza a lista e marca o atraso.

As regras de agenda e dose ficam em `src/lib/medicacao.ts`, com testes (`npm test`). As
regras do banco são testadas dentro da migração
`20261124150000_remedios_agenda_e_confirmacao.sql` `20261124170000_remedio_vale_na_hora.sql` e `20261124180000_mudanca_vale_na_hora.sql`.

## Tela Hoje de quem cuida e tarefas

Quem cuida não vê o painel do familiar: vê uma tela pensada para o celular, com a lista do dia
(remédios, contar como foi o dia e as tarefas) e botões grandes para quando precisar. No
celular, três botões fixos (Hoje, Avisos, Mais) substituem o menu longo.

| Ação | Quem pode | Garantido no |
|------|-----------|--------------|
| Criar, editar e remover tarefa | só o administrador | **banco** |
| Responder "fiz" ou "não consegui" | membros, sempre em nome próprio | **banco** |
| Ver tarefas e respostas | membros do vínculo | **banco** (RLS) |

Na lista, "feito" quer dizer **registrado**: um remédio não dado ou um "não consegui" conta
como respondido, mas aparece em amarelo, para ninguém marcar o que não fez só para completar.
Dia sem resposta é "sem registro", não "não feito". Uma tarefa de uma vez só continua como
atrasada até ser respondida. "Não consegui" avisa o administrador.

As regras do dia ficam em `src/lib/tarefas.ts`, com testes (`npm test`); as do banco são
testadas na migração `20261125090000_tarefas.sql`.

## Painel da família

Para quem tem papel de familiar, o painel responde nesta ordem: **como a pessoa está** (a foto mais
recente da semana ao lado do humor de hoje e, no rodapé do mesmo cartão, três números: remédios de
hoje, se o dia foi contado e o próximo exame ou consulta com data), **o que precisa de você** (só aparece
quando há algo) e **o que aconteceu** nos últimos 7 dias. O **resumo da IA** fica em um quadro próprio, abaixo do primeiro
cartão; num panorama sem o resumo curto, aparecem as duas primeiras frases do resumo completo, com o link
"ler o resto na visão 360". Remédios da semana, exames fora da faixa,
tarefas, pauta e perfil ficam em "Acompanhamento", recolhido, num quadro só: **fechado, o título já
avisa quantos itens de exame estão fora da faixa**; aberto, mostra direto esses exames (o mesmo
quadro da Visão 360) e os remédios, e deixa tarefas, pauta e perfil em uma linha cada. Cada
informação aparece uma vez só.
O painel da própria pessoa cuidada não mudou.

As novidades são **frases montadas por regra**, sem IA (`src/lib/novidades.ts`, com testes). Os
**alertas não lidos** têm um quadro próprio no painel do computador; no celular ficam no sino e na tela
Alertas. Em "Precisa de você", as revisões do
administrador abrem o mesmo pop-up; pedidos para a família entram
só quando esperam por quem está vendo; apagar um pedido fica na página de pedidos.

### Visão 360

A tela mostra primeiro o **resumo sempre inteiro** e **"Para conferir"**; o resto abre em linhas, na
própria tela: **saúde**, um quadro por assunto, **tudo direto dos registros, sem texto da IA**:
exames (o que está fora da faixa à vista e todos por data um toque abaixo), condições, alergias,
sintomas dos últimos 30 dias e consultas dos últimos 90 (o relato abre com um toque; assunto sem
registro não ganha quadro); remédios e humor; a pauta médica em aberto;
as já conferidas; e "Como esta visão é feita" (onde ficam a atualização diária e o aviso sobre o
envio). Não há lista de "o que falta saber": a IA apontava lacunas sem utilidade (decisão de
29/11/2026). "Atualizar" avisa que os registros vão para a IA e pede confirmação.

**Uma divergência só existe entre pessoas diferentes** (decisão de 29/11/2026). A IA apenas cita o
código de cada registro (diário, sintoma, "como estava" ou consulta); quem registrou e quando vêm do
banco, e citação que não existe é descartada (`lib/divergencias.ts`, com testes). **"Já conferi"**
guarda quem conferiu, quando e, se a pessoa quiser, o que aconteceu: com os mesmos registros a
divergência não volta; com um registro novo, volta. Dá para "Voltar para conferir". **"Ver os
registros"** mostra o texto original de cada um. Se um deles for removido, a divergência sai sozinha.
Os registros em si não mudam. Testado em `20261129180000_divergencia_conferida.sql`.

**Limites:** diferença que envolva doses de remédio não entra em "Para conferir", porque esses
registros não são citados. Visões geradas antes de 29/11/2026 não guardam os códigos.

### Exame fora da faixa

**Continua valendo até um resultado mais recente do mesmo item mostrar que voltou à faixa**
(decisão de 29/11/2026). Um exame novo que não mediu o item não apaga o anterior, e um resultado
sem faixa no laudo não diz que voltou. Há no máximo um aviso aberto por item: o anterior fecha
quando chega um resultado mais novo. A regra está em `lib/tendencia.ts` (painel e Visão 360, com
testes) e em `20261129190000_fora_da_faixa_vale_ate_voltar.sql` (avisos, testada na migração).

**Limite:** o resumo da Visão 360 é escrito pela IA. Ela é orientada a citar todos os itens fora da
faixa, mas o texto não é conferido por regra.

### Visão 360 sozinha

Vem **desligada**, e só o administrador liga, na própria visão 360, onde a tela avisa que os
registros passam a ir para a IA sem ninguém tocar em nada. Ligada, a atualização acontece na
primeira vez do dia em que alguém da família abre o painel, e só se houver registro novo desde a
última. O banco dá essa vez **no máximo uma vez por dia**, mesmo com falha, para não gastar a cota
da IA. Quem cuida não dispara nem liga. Testado em `20261129090000_visao_360_sozinha.sql`.

**Limites:** não há agendamento: se ninguém da família abrir o aplicativo, o resumo fica com a data
antiga, que aparece na tela. A visão 360 envia à IA o nome e os registros de saúde.

## A tela e a conversa da pessoa cuidada

A conversa é um **chat**, com o histórico do dia em balões grandes, **sem respostas prontas**,
microfone ao lado (o que foi entendido vai para a caixa, para conferir e enviar) e "Chega por
hoje" embaixo. (Uma versão com uma pergunta por tela foi descartada em 29/11/2026.)

**A conversa é livre.** A IA é orientada a escutar, seguir o assunto que a pessoa puxar, não agir
como questionário, deixar sempre por onde a pessoa continuar e, quando for oportuno, tirar dela
informações de forma natural (texto aprovado em 30/11/2026; a primeira versão, com perguntas em
ordem, virava um formulário). **Os freios são do aplicativo** (`lib/roteiro-idoso.ts`, com testes):

- diz à IA o que ainda não se sabe hoje sobre como a pessoa está (humor, dor ou sintoma, sono,
  comida e remédio que passou da hora) e sobre **quem ela é** (como gosta de ser tratada, gostos,
  rotina, pessoas importantes, trabalho e lugares, alegrias e preocupações, histórias), começando
  pelo que menos se sabe. **Não há limite de informações por dia**, e o que já apareceu continua à
  mão para ir mais fundo. A IA é orientada a aprofundar o que a pessoa contar, sem repetir o que
  ela disse nem elogiar tudo, e a recuar se ela responder pouco ou parecer cansada. Na leitura que
  monta as propostas, cada informação nova vira um item (uma história pode ter várias); o porquê ou
  um comentário sobre algo que já está num item não vira outro. Preferências e memórias saem como
  uma frase curta e completa, com o nome da pessoa (o nome pelo qual é chamada vai junto no envio),
  e o quadro de revisão mostra só a frase;
- **teto de 20 falas do Guardião por dia**: perto dele a IA é orientada a se despedir, e a vigésima é
  a despedida, da qual o aplicativo tira qualquer pergunta;
- "Chega por hoje" (ou pedir para parar) encerra. Depois do fim, responde no máximo 3 vezes, sem
  perguntar, e então só se despede;
- se a IA não responder, a conversa segue com perguntas prontas.

**Limites:** quem diz o que a pessoa já contou é a própria IA, e ela pode errar. Por ser livre, a
conversa é menos previsível.

**Urgência** (por regra no texto e pelo sinal da IA): a fala é fixa, com botões para o 192 (e para
o CVV, 188, quando há vontade de morrer ou de se machucar). A família e quem cuida recebem um aviso
**sem o que foi dito**, no máximo um por hora. A tela só diz "já avisei" quando o aviso foi criado.
A regra por texto não é diagnóstico e pode falhar: não substitui ninguém por perto.

**Quem lê:** as conversas que ela começa são lidas só por ela e pelo administrador, e a tela diz o
nome. Na conversa dela só ela escreve: o administrador lê e propõe registros, e o "Check-in de
hoje" de outra pessoa nunca reaproveita a dela. As conversas começadas pelos outros continuam como antes
(`20261129210000_conversa_do_idoso.sql`, testada na migração).

**Registros:** nada vira registro sozinho. **Ao fim da conversa dela, a IA monta sozinha as
propostas**, cada uma com a frase que ela disse (depois da resposta, para ela não esperar). Se ela só
fechar o aplicativo, a conversa parada há 30 minutos é lida quando o administrador abre o painel
(isso envia a conversa à IA). **Só o administrador** vê a lista: em "Precisa de você" e num aviso
sem o que foi dito. Ele edita, marca o que entra ou escolhe "Não registrar nada". O que foi decidido
não volta, e o registro leva **a data em que foi dito**, não a do aceite. O que for aceito segue as
regras de cada registro (um sintoma, por exemplo, avisa a família). A pessoa cuidada não vê o
formulário, e a tela dela diz que o administrador escolhe o que anotar
(`20261130090000_propostas_da_conversa.sql`, testada na migração).

**Voz:** "Falar" usa o reconhecimento de voz do navegador, que pode enviar o áudio à empresa do
navegador (no Android, o Google). O que foi entendido aparece para conferir antes de enviar.
"Ouvir" lê a pergunta em voz alta.

## Link do convite com outra conta aberta

O convite só pode ser aceito pela conta do e-mail convidado (conferido no banco). Se o navegador
já está conectado em outra conta, a página **diz qual é** e oferece sair **só deste navegador** para
criar a conta convidada ou entrar com ela, ou continuar na conta atual. O e-mail convidado não é
mostrado: o banco responde apenas se é ou não a conta conectada
(`20261129200000_convite_diz_se_e_para_esta_conta.sql`, testada na migração).

## Modo cuidar

Quem é da família pode tocar em **"Vou cuidar hoje"**, uma linha no painel abaixo de como a pessoa
está, e passa a ver o aplicativo como quem cuida: a tela Hoje, o menu e a barra de baixo, sem os
botões de administrador. Antes de ligar, um aviso explica o que muda e pede confirmação; "Cancelar",
a tecla Esc ou tocar fora fecham sem mudar nada. Uma linha fina no alto mostra **"Modo cuidar"** e **"Sair"**, que volta à
visão da família. Também acaba à meia-noite. Vale **só neste aparelho** e **ninguém é avisado**
(decisão de 29/11/2026): nada disso vai para o banco.

O modo **só muda a tela**. O papel de verdade continua vindo do banco, que decide o que cada pessoa
pode fazer; o cookie do modo nunca dá permissão, só escolhe o que aparece (testes em
`tests/modo-cuidar.test.mjs`). Os registros saem com o nome de quem registrou. Os pop-ups de
revisão do administrador e a tela de correção continuam funcionando. Os avisos que chegam são os
do papel de verdade: quem está nesse modo não recebe os textos feitos para quem cuida (como
"tarefa nova"), mas vê tarefas e remédios na tela Hoje.

## Contar como foi o dia

Na tela Hoje, o item abre o Diário. Quem cuida responde **uma pergunta por tela**, todas com
"pular": alimentação, sono, como a pessoa estava (Feliz, Bem, Triste, Com raiva, Com ansiedade,
Sem energia, Doente e Com dor; pode marcar mais de um) e se aconteceu mais alguma coisa. Se ainda
não houver foto no dia, há uma quinta pergunta, que pede a foto (com o lembrete do que a pessoa
cuidada não gosta que envolva foto). Para salvar é preciso responder pelo menos uma das outras:
só a foto não conta como relato do dia. A família vê como a pessoa estava no Diário, na linha do
tempo e no painel.

As perguntas são as mesmas para a família, na tela Diário, que mostra os registros abaixo. Só
mudam as frases de aviso e a foto: a família também pode escolher uma já tirada.

Marcando **Doente** ou **Com dor**, aparece mais uma pergunta ("o que está sentindo ou onde
dói?"), com o lembrete de ligar 192 se for grave. A resposta é guardada também como **sintoma**,
para aparecer nas queixas dos últimos 60 dias da tela Vamos ao médico, e a **família é avisada**:
todos os familiares, menos quem contou, como no sintoma. Remover a entrada do diário remove junto
o humor, o sintoma e o aviso não lido. Tudo é salvo por uma função do banco, testada em
`20261125250000_contar_como_foi_o_dia.sql` e, quanto a quem é avisado, em
`20261129160000_queixa_avisa_a_familia.sql`.

A conversa com a IA continua no menu; só deixou de ser o destino desse item.

**Limite:** o aviso aparece quando a família abre o aplicativo, sem notificação com o celular
fechado. Ele não substitui uma ligação nem o 192.

No Diário de quem cuida, os registros anteriores ficam recolhidos em "Ver o que já foi
registrado". **Sintoma novo** (para quem cuida e para a família) segue o mesmo desenho: o que está sentindo, se está forte (cinco
opções em palavras, guardadas como gravidade de 1 a 5) e há quanto tempo, com o lembrete do 192
quando é forte.

**Um sintoma anotado avisa a família**: todos os familiares, menos quem anotou, em qualquer
caminho (esta tela ou a conversa). Com força "Forte" ou "Muito forte" o aviso é urgente. A queixa
do relato do dia tem o próprio aviso, para as mesmas pessoas, sem um segundo. Remover o
sintoma tira o aviso não lido. É um gatilho no banco, testado em
`20261129150000_sintoma_avisa_a_familia.sql`. O aviso aparece quando a pessoa abre o aplicativo,
sem notificação com o celular fechado.

## Foto do dia

Quem cuida tem na tela Hoje o botão "Tirar foto de ‹nome›". Ele fica fora do checklist, porque
foto não é obrigação. A foto entra no diário com uma legenda opcional e aparece no painel da
família, sem aviso a cada uma. O armazenamento é privado, com acesso por link temporário, e as
regras de quem vê são as do diário: os membros do vínculo.

- Uma entrada só com foto **não conta** como "Contar como foi o dia".
- As fotos e legendas **não são enviadas à IA**; as telas de IA leem só entradas com texto
  sobre alimentação, sono ou ocorrências.
- Antes de subir, o navegador redesenha a foto em um JPEG menor, o que descarta os metadados
  do arquivo da câmera, como o local onde foi tirada.
- Se uma preferência em "O que incomoda" mencionar foto, ela aparece como lembrete acima do
  botão.
- No diário, as fotos já guardadas no dia aparecem junto do campo de foto, para ninguém enviar
  a mesma de novo.
- No Diário, quando já há foto no dia, o botão **"Adicionar foto"** guarda outra. É o mesmo
  componente da tela Hoje.
- "Remover" no diário esconde a foto no aplicativo; o arquivo não é apagado do armazenamento.

Em "Quando precisar", o atalho "Foto de um papel" abre o mesmo envio de Documentos, com as mesmas
opções (receita, pedido de exame, resultado de exame, atestado ou outro papel). "Vamos ao médico"
leva à mesma tela.

## Receita e pedido de exame lidos da foto

Quem envia a foto de uma receita ou de um pedido de exame **confere tudo o que a IA leu e que
vai ser registrado, com uma pergunta por tela**, sem digitar. Na receita: o médico e a data; de
cada remédio, o nome e a dose, o texto sobre como tomar, quantas vezes, o dia (quando não é de
todo dia), a hora e até quando. No exame: os nomes e o preparo. Um "Não, ou não sei" tira só
aquele item, e o motivo registrado diz o que não foi confirmado. Se o médico ou a data não
conferirem, eles não são guardados. O confirmado **vale na hora** e o
administrador recebe um pop-up **com a foto usada**, com "Está tudo certo" ou "Corrigir" (ver
"Revisão do administrador", abaixo). Há ainda a opção discreta de apagar tudo o que veio da
foto: o remédio novo sai, a dose ou o horário voltam, o pedido de exame é cancelado, e quem
cuida é avisado. Até a revisão, o remédio aparece na lista de hoje com "Lido da foto, confira
no papel".

Como o confirmado vale na hora, em qualquer dúvida o item **não entra sozinho** e vai para a
família ler a foto:

| Situação | O que acontece |
|----------|----------------|
| Remédio novo com dose legível | entra (horário só quando o papel diz; "por N dias" vira data final) |
| Já está na lista com a mesma dose e horário | não duplica |
| Já está na lista com outra dose ou horário claro | muda, depois de quem enviou conferir |
| Nome parecido ou outra fórmula (ex: associação, liberação prolongada) | não entra |
| Semanal, a cada tantos dias, mensal ou dose única | a pergunta sobre quantas vezes avisa que não é de todo dia, a pessoa escolhe o dia, e o administrador recebe um aviso **urgente** |
| Tratamento contado em dias, semanas ou meses | entra com o último dia calculado |
| "Dose única diária" ou "ao dia" | é tratado como remédio de todo dia |
| Sem dose, ou mais de uma vez por mês sem dizer os dias | não entra |
| O papel manda parar um remédio | nada é suspenso; aviso para falar com a família |

**O que não entra não some.** Fica "esperando a família" na tela de remédios de quem cuida, com
um destaque na tela Hoje e o botão "Pedir para a família aprovar", que manda um aviso urgente
(no máximo um por hora para cada item). Só o administrador resolve: coloca na lista ou decide
não colocar. Aceitar a foto no pop-up não resolve esses itens.

Essas regras são código, não decisão da IA (`classificarRemedio` em `src/lib/medicacao.ts`,
com testes). A gravação e a decisão do administrador são funções do banco, testadas na
migração `20261125120000_conferencia_de_papel.sql`: só quem enviou confere, cada foto é
conferida uma vez, e ninguém escreve direto nas tabelas.

**Privacidade:** nesse caminho a foto vai automaticamente para o provedor de IA, junto com os
nomes e doses dos remédios em uso, para a comparação. A foto de uma receita costuma trazer o
nome da pessoa e do médico. No plano gratuito do Google o conteúdo pode ser usado pelo
provedor: para uso real, o caminho é um plano pago. Se a IA falhar ou a cota acabar, a foto
chega à família como documento e nada é mudado.

**Limite:** a leitura pode errar (letra de médico, dose trocada). As proteções são a
conferência de quem enviou, o aviso na lista e a revisão com a foto; nenhuma delas garante
que um erro seja percebido.

## Para resolver

Na tela Hoje de quem cuida, abaixo do botão de foto, a seção "Para resolver" reúne o que está
parado: remédio esperando a família, exame sem marcar, exame marcado sem o dia, exame feito sem
resultado e resultado sem os valores conferidos. Ela não entra na contagem do dia e só aparece
quando há pendência.

## Consulta para marcar

Às vezes o que falta é marcar um médico. Qualquer pessoa da rede anota qual, à mão (em Consultas
ou em Vamos ao médico) ou no fim da consulta, respondendo **"pediu para voltar, falta marcar"**; o
nome do médico entra na anotação quando é informado. O caminho é o mesmo do exame: **falta marcar,
marcada** (o dia é opcional) **e feita**. Com dia, vira tarefa na tela Hoje, e "não consegui" volta
para falta marcar. Aparece em "Para resolver" (quem cuida), em "Precisa de você" (família) e no
quadro "Próximo exame ou consulta"; fica em vermelho depois de **uma semana**, quando o
administrador é avisado; na véspera, há lembrete. Quem anotou e o administrador apagam, em qualquer
situação. Tudo por funções do banco, testadas em `20261129110000_consulta_para_marcar.sql`.

**Limite:** os lembretes são criados pelo banco de hora em hora (veja "Avisos agendados") e
ficam no aplicativo, sem notificação com o celular fechado. O aplicativo não marca a consulta com o
consultório.

**A tela Consultas da família** mostra no alto **a próxima**, com o passo que falta ("Já marquei",
"Dizer o dia" ou "Dizer se já foi"), e as outras que esperam em linhas menores. A ordem é a do
painel: a que passou da data sem ninguém confirmar, depois as com data (inclusive volta pedida
pelo médico), depois as que faltam marcar. Em "Anteriores", cada consulta mostra três linhas curtas
(remédios, exames e volta); "Ver tudo" troca as linhas pelos detalhes. O formulário de registrar
uma consulta que já foi só abre quando pedido.

## Pedidos e resultados de exame

No menu há **um item só, "Exames"**: em cima o que está **em andamento** (marcar, fazer, enviar o
resultado, conferir) e, abaixo, os **resultados** em linhas, já mostrando o que está fora da faixa
do laudo. Tudo o que entra passa pelo **"+ Adicionar"**: pedido de exame (foto ou arquivo; o
administrador sem o papel pode escrever) ou resultado de exame. O resultado fica guardado assim que
é escolhido, e a família decide se confere os valores agora ou depois. Dentro de cada resultado
ficam o laudo, o **Corrigir** (só o administrador) e o apagar. Cada envio mostra **quando foi
enviado**, para dois parecidos não se confundirem.

**O mesmo item não vira dois gráficos.** Na tela "Conferir os valores", cada linha diz para que
gráfico vai e permite mudar antes de guardar: escolher um item já guardado (só os de mesma unidade,
ou que o aplicativo sabe converter) ou dizer que é um item novo. A IA sugere a ligação; nada é
ligado sem a pessoa ver. O que já ficou repetido é juntado em **Tendências** ("O mesmo item aparece
duas vezes?"), só entre nomes de mesma unidade, mostrando quantos resultados mudam.
**Desfazer.** Cada junção anota o que mudou de lugar e pode ser desfeita ali mesmo: os resultados
voltam ao nome antigo, inclusive versões corrigidas depois. O que foi guardado depois da junção fica
no nome que ficou. Juntadas em corrente, desfaz-se a mais recente primeiro, e não dá para desfazer
se já existir outro item com o nome antigo. Só a família junta e desfaz, também no banco. Testado em
`20261129130000_desfazer_juncao.sql`.
**Limites:** junções anteriores a 29/11/2026 não podem ser desfeitas; ter a mesma unidade não prova
que sejam o mesmo exame (colesterol e glicose usam mg/dL), e a decisão é de quem junta. Quando quem
cuida confere os valores, a escolha do gráfico não aparece.

**Arquivo repetido.** Antes de enviar um papel, o aplicativo avisa se o mesmo arquivo já está lá,
dizendo o tipo, o dia, a hora e quem enviou, e quem envia decide. A comparação usa um resumo do
conteúdo do arquivo (não dá para reconstruir o arquivo a partir dele); para envios anteriores a
29/11/2026 compara tamanho e tipo, e o aviso diz "parece". Testado em
`20261129120000_arquivo_repetido.sql`. **Limite:** duas fotos diferentes do mesmo papel não são reconhecidas como repetidas.

Conferido um resultado que chegou sem pedido, ele passa a ter o **nome do exame** (antes ficava
"Resultado de dd/mm", igual a outro ainda por conferir), e o aviso de "resultado enviado" sai dos
não lidos. Testado em `20261129100000_resultado_conferido.sql`.

Pedido e resultado podem ser colocados por quem cuida ou pela família, lado a lado, na aba de
exames e no envio de papel. O pedido nasce da foto conferida (ou anotado à mão pelo
administrador) e passa por: falta marcar, marcado, feito, resultado enviado e concluído. Um
**resultado não depende de pedido**: ao enviar, a pessoa diz de qual exame é ou escolhe "de
nenhum destes", e ele entra direto como resultado enviado. Se uma foto enviada como receita ou
pedido parecer um resultado, o aplicativo pergunta antes de tratar como tal; a IA não transcreve
os valores nesse passo.

| Passo | Como funciona |
|-------|----------------|
| Falta marcar | aparece com há quantos dias está assim; depois de uma semana fica em vermelho e o administrador recebe um aviso |
| Já marquei | um botão só; depois, dia, hora e laboratório são opcionais (a hora só é guardada junto com o dia). Sem o dia não há tarefa nem lembrete, e o administrador é avisado para completar |
| Com o dia | vira tarefa na tela Hoje com o que levar e o preparo |
| Véspera | aviso dentro do aplicativo, com o preparo |
| No dia | "Fiz" marca o exame como feito; "Não consegui" volta para falta marcar |
| Resultado | foto ou PDF, em qualquer situação do pedido ou sem pedido; o arquivo já pode ser aberto, e os valores aparecem depois que a família os confere |
| Cancelar | só o administrador; a tarefa e o aviso da véspera saem |

O preparo é só o que está escrito no papel. Sem isso, a tela pede para confirmar com o
laboratório. As mudanças de situação são funções do banco (ninguém escreve direto na tabela),
testadas nas migrações `20261125130000` a `20261125160000`.

**Limite:** o aviso da véspera é criado pelo banco de hora em hora (veja "Avisos agendados"), mas
não chega como notificação com o celular fechado.

### O exame só está pronto com os valores conferidos

A tela do exame mostra quatro etapas: **marcar, fazer, resultado e conferir**. Com o resultado
enviado, o exame aparece como "Falta conferir os valores", em destaque, até alguém conferir; a
conferência vale na hora, como o resto do que é confirmado. A exceção é o **laudo escrito**
(ultrassom, raio-X), que não tem números: só a família diz que é um laudo, e o exame fica como
"Laudo recebido". Se os valores forem removidos depois, o exame volta para "conferir" e o mesmo
arquivo pode ser conferido de novo. Garantido no banco e testado em
`20261125240000_etapa_conferir_e_laudo.sql`.

### Quem confere os valores

Depois de enviar um resultado, quem cuida escolhe **conferir** ou **pedir a um familiar** (pelo
mesmo sistema de pedidos, para a família toda ou alguém). Na conferência, o arquivo é lido pela
IA e ela confere o exame, o laboratório e o dia, depois **um valor por tela, como está no
papel**, e por fim se faltou algum. **Só é guardado se tudo conferir**: um "não, ou não sei",
uma leitura sem certeza ou uma unidade que o aplicativo não sabe comparar mandam o exame inteiro
para a família, sem guardar nada. O que é guardado vale na hora, e o administrador recebe o
pop-up com o arquivo e os valores, para marcar que está tudo certo ou corrigir. Apagar (para um
arquivo errado) tira os valores de Resultados e das tendências e devolve o resultado para a
família ler.

A conversão de unidade segue a mesma regra da tela da família (`resolver` em
`src/lib/analitos.ts`, com testes). A gravação é uma função do banco, testada em
`20261125200000_quem_cuida_confere_valores.sql` e
`20261125200500_teste_aviso_de_valores_negados.sql`.

**Limite:** conferir número por número é cansativo e erros podem passar, principalmente em
exames longos; por isso há sempre a opção de pedir a um familiar. Quando quem cuida confere, o
aplicativo não junta nomes diferentes do mesmo item (isso continua com a família).

### Resumo de um laudo escrito

Depois de "Sim, é um laudo", a tela do exame oferece **"Resumir o laudo"** (só um toque, nunca
sozinho, porque cada leitura gasta a cota da IA). A IA **copia a conclusão** do laudo e escreve os
**achados principais em até três frases**, com as palavras do laudo, sem dizer se é grave nem o que
significa. A família confere com o laudo aberto, corrige o que estiver diferente e guarda; nada é
gravado sem isso.

| Ação | Quem pode | Garantido no |
|------|-----------|--------------|
| Pedir a leitura à IA | família (administrador ou familiar) | **rota** (`/api/ia/laudo`) |
| Guardar o resumo | família, só de um resultado marcado como laudo | **banco** (função `guardar_laudo`) |
| Corrigir um resumo já guardado | só o administrador | **banco** (mesma função) |
| Ler o resumo guardado | quem vê os exames (família e quem cuida) | **banco** (RLS de `exame`) |

O resumo guardado é um **exame sem valores** (`exame.laudo`), com uma cópia do arquivo em Exames:
por isso aparece onde os exames aparecem (Resultados, linha do tempo, novidades do painel, quadro
"Saúde" e texto da Visão 360, pasta automática de exames) e fica **fora das tendências**, que só
usam valores. Não gera alerta: os alertas continuam vindo só de regras sobre números. Apagar o
envio leva o resumo junto. Testado em `20261202090000_resumo_do_laudo.sql`.

**Limite:** a IA pode copiar errado ou deixar de fora um achado; por isso a conferência com o
laudo aberto é obrigatória, e o texto mostra "resumo feito pela IA e conferido por" quem guardou.

### Revisão do administrador: corrigir

Só o administrador corrige (a tela e as funções do banco conferem).

| O que | Como a correção funciona |
|-------|--------------------------|
| Remédio que veio da foto | edição normal: muda, tira da lista, desfaz a mudança ou adiciona o que faltou; quem cuida é avisado pelas regras de mudança de remédio |
| O que não entrou | colocar na lista ou não colocar, como em "Esperando a família" |
| Médico e data da receita | editados na própria receita |
| Pedido de exame | nomes e preparo; a tarefa do dia acompanha e quem cuida é avisado |
| Valores de exame | valor, unidade, referência, dia e laboratório; dá para tirar ou adicionar linha. Não há nova leitura pela IA. Quem cuida é avisado do que mudou |

Valores corrigidos viram uma **versão nova** do exame; a anterior fica escondida no histórico, e
as linhas alteradas ficam marcadas como corrigidas. Um exame já salvo também tem "Corrigir" dentro dele, em
Exames. Regras testadas em `20261125210000_admin_corrige.sql` e
`tests/correcoes.test.mjs`.

## Pedidos para os familiares

Quem cuida e a pessoa cuidada pedem algo à família toda ou a uma pessoa: remédio acabando,
compras, ajuda, "me liguem" ou outra coisa, com marca de urgente. "Família" são os vínculos com
papel de familiar.

| Ação | Quem pode | Garantido no |
|------|-----------|--------------|
| Ver um pedido | quem pediu, a quem foi dirigido e o administrador (que vê todos) | **banco** (RLS) |
| Receber o aviso | só a quem foi dirigido; o administrador não é avisado do que é de outra pessoa | **banco** |
| "Eu resolvo", desistir, marcar como feito | quem recebe (o administrador também); um pedido tem um responsável por vez | **banco** |
| Marcar o próprio como resolvido | quem pediu | **banco** |
| Apagar um pedido, em qualquer situação (inclusive resolvido) | quem pediu e o administrador | **banco** |

Apagar um pedido o tira da lista de todos e dos avisos não lidos, sem aviso novo. Se alguém já
tinha dito que resolve, a tela avisa quem está apagando que essa pessoa não é notificada.

Regras testadas nas migrações `20261125190000_pedidos_para_os_familiares.sql` e
`20261125230000_apagar_o_que_foi_enviado.sql`.

**Limite:** o aviso aparece quando a pessoa abre o aplicativo, sem notificação com o celular
fechado. Um pedido não substitui uma ligação, e a tela de urgência lembra o 192.

## Avisos agendados

Os avisos que dependem do calendário (sem registro de remédio há dias, exame ou consulta sem marcar
há uma semana, véspera de exame ou de consulta e exame fora da faixa) são criados **pelo próprio
banco, de hora em hora** (pg_cron, tarefa `guardiao-avisos`), e também quando alguém abre o
aplicativo. Antes, só nascia quando alguém abria o app, e o aviso da véspera se perdia se ninguém
abrisse naquele dia (decisão de 01/12/2026).

Cada regra mora numa função interna, que ninguém de fora executa; a função que o aplicativo chama
só confere o vínculo e chama a interna. Testado em `20261201093000_avisos_agendados.sql`.

**Limite:** o aviso fica pronto dentro do aplicativo; ninguém é avisado fora dele (não há e-mail
nem notificação no celular).

## Limitações conhecidas

- O interruptor de participação do idoso como contribuidor (`pode_contribuir` no
  vínculo) existe no modelo de dados, mas ainda não é aplicado nas políticas de escrita.
- As conversas que a própria pessoa cuidada começa são lidas só por ela e pelo administrador;
  as demais conversas são visíveis a qualquer membro do vínculo.
- Não há limite de chamadas por pessoa nas rotas de IA, além do limite do provedor.
