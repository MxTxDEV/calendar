# MyDay — calendário e assistente pessoal

Visual e funcionamento inspirados no app **Lembretes** do iPhone, mais uma **agenda** no estilo Google Calendar.

- **Lembretes por voz:** toque no microfone e diga, por exemplo, *“me lembra de ligar pro banco amanhã às 14h, urgência 3, me avisa 30 minutos antes”*.
  O app entende dia, hora, urgência (1, 2 ou 3), lista, repetição (“toda segunda”) e avisos antecipados, mostra o que entendeu e só salva quando você confirma.
  O reconhecimento de fala usa o recurso do navegador (Chrome/Android/Safari); onde ele não existir (ex.: alguns iPhones com o app instalado), use o microfone 🎤 do teclado do celular no mesmo campo.
- **Urgência 1, 2 e 3** em tudo: marcação `!`, `!!`, `!!!`, filtro na agenda, avisos extras para as urgentes (na hora, 15 min e 1 h antes).
- **Tudo avisa:** todo lembrete notifica na hora (e antes, se configurado); sem horário, às 09:00 do dia. Mais o resumo diário (07:00) e o semanal (segunda 07:00).
- **Listas inteligentes:** Hoje, Agendados, Todos, Urgentes e Concluídos, além das suas listas coloridas.
- **Agenda:** dia, semana (grade de horários) e mês.
- **Financeiro:** cadastro de clientes (só o nome é obrigatório; telefone, empresa, e-mail e notas são opcionais), sistemas vendidos com valor mensal, implantação (valor único), custo,
  início/dia da cobrança e andamento (Proposta, Em desenvolvimento, No ar, Pausado, Cancelado). O resumo mostra faturamento mensal, projeção anual, ticket médio, lucro após custos,
  previsão mês a mês (12 meses) e um simulador (“e se eu fechar mais N sistemas?”). O **pós-venda** cria lembretes na agenda ligados ao cliente (3/7/15/30/90 dias ou data livre), com notificação.
- **Prospecção:** busca empresas por segmento e região no **Google Maps (Places API)** e separa **quem tem site e quem não tem** (só Instagram/Facebook conta como “sem site”; sites gratuitos
  aparecem como “site básico”), com **nota de oportunidade** (celular/WhatsApp, reputação, tipo de site). Leads com funil (novo → contatado → respondeu → reunião → fechado), **análise do site**
  (HTTPS, celular, WhatsApp, rodapé desatualizado, lentidão) para usar como argumento, e conversão do lead em cliente (Financeiro). **Mensagens** com modelos editáveis e variáveis
  (`{nome}`, `{cidade}`, `{oferta}`, `{preco}`, `{dicas}`…) e **fila de envio**: o WhatsApp abre com a mensagem pronta para cada cliente, um por vez (sem disparo em massa automático, que
  bloqueia contas e fere a LGPD), com limite diário e opção “não quer receber”. Requer uma chave de API do Google Maps (Places API (New)) colada em *Prospecção › Buscar*; o app tem trava mensal de consultas.
- **Fluxos:** quadro branco interativo com ~100 ícones (contato, vendas, trabalho, dinheiro, rotina e vida), setas com “ímã”, texto/cor/movimento nas setas, zoom, tela cheia,
  desfazer/refazer e salvamento automático. Cada bloco tem **movimento** (pulsar, flutuar, quicar, balançar, girar, radar), **brilho** e cor; um painel de edição troca o ícone e
  sugere o próximo passo; **Simular** percorre o fluxo acendendo cada etapa. Mais de 14 **modelos** (rotina do dia, organização da semana, vender um sistema, prospecção por ligação,
  acompanhar proposta, atender cliente novo, cobrança, lançamento, conteúdo, projeto, contratação, evento…) que podem substituir ou ser acrescentados ao quadro.
  **Passo a passo → agenda:** cada bloco pode virar tarefa (título, dias depois do anterior, horário, urgência 1–3, checklist e anotações; ou repetição: todo dia, dias úteis, dias da semana,
  todo mês, para montar rotinas). *Agendar passos* mostra a prévia, deixa ajustar data/hora, vincula a um cliente e cria as tarefas (com lembretes e notificações) na lista “Fluxos”;
  o bloco passa a mostrar a data, ✓ quando concluída ou vermelho se atrasou. Reenviar com “substituir” não duplica.
- **Google Calendar (MyDay → Google):** em *Ajustes › Google Calendar* o dono cola as credenciais OAuth criadas no Google Cloud (passo a passo na própria tela) e toca em *Conectar*.
  O app cria um calendário **“MyDay”** na sua conta (permissão mínima `calendar.app.created`: ele só enxerga o que criou) e mantém os eventos sincronizados:
  criar, editar, concluir (✓), reagendar, excluir e recorrências (RRULE + exceções). Cor do evento pela urgência; os avisos continuam por conta do MyDay.
  A sincronização roda logo após cada alteração e, como rede de segurança, a cada minuto pelo agendador.
- **Importar do Google Calendar (Google → MyDay):** com a permissão extra de leitura (`calendar.readonly`), *Ajustes › Google Calendar › Importar…* traz os eventos de hoje até 12 meses à frente
  dos calendários escolhidos. Repetições simples (diária/semanal/mensal/anual) viram lembretes repetidos, com cancelamentos e remarcações como exceções; regras complexas viram
  ocorrências avulsas dos próximos 90 dias. Os importados vão para a lista “Google Calendar”, não duplicam se importar de novo e **não são reenviados** ao calendário MyDay.

PWA instalável com calendário (dia/semana/mês), tarefas com recorrência, subtarefas, categorias, dashboard e
**notificações Web Push reais** (resumo diário, resumo semanal e lembretes) enviadas pelo servidor — o app não
precisa estar aberto.

**Stack:** React + Vite (PWA, Service Worker) · Node 20+/Express 5 · PostgreSQL · `web-push` (VAPID) · agendador no servidor.

## Rodando localmente

```bash
npm install
cp .env.example .env          # edite SESSION_SECRET e DATABASE_URL
npm run vapid                 # cole as chaves geradas no .env (a chave privada é segredo!)
npm run build
npm start                     # http://localhost:3000 (migrações rodam sozinhas)
```

Desenvolvimento com hot reload: `npm run dev` (API em :3000, app em :5173).
Testes: `npm test` (o banco `myday_test` é recriado a cada execução; ajuste `TEST_DATABASE_URL` se preciso).

## Deploy na Vercel (recomendado, gratuito)

O repositório já traz `vercel.json` e `api/index.mjs`: o front-end vira site estático e a API roda como função serverless.

1. **Banco de dados:** no projeto da Vercel, aba **Storage → Create Database → Neon (Postgres)** e conecte ao projeto.
   Isso cria a variável `DATABASE_URL` automaticamente. É a única configuração obrigatória.
2. **Deploy:** cada `git push` publica. As tabelas são criadas sozinhas no primeiro acesso.
3. Abra o endereço, **crie sua conta** (a primeira conta é sempre permitida; depois o cadastro fecha, a menos que `ALLOW_SIGNUP=true`).
4. **Agendador (para lembretes no minuto certo):** em **Ajustes › Agendador automático** o app mostra um endereço secreto.
   Crie um job gratuito em [cron-job.org](https://cron-job.org) com intervalo de **1 minuto** chamando esse endereço.
   (O plano Hobby da Vercel só permite cron diário; por isso o ping externo. O cron diário do `vercel.json` é apenas uma rede de segurança para os resumos.)
   Entre um compromisso e outro, essas chamadas respondem **sem consultar o banco** (`"skipped": true`): o app guarda quando é o
   próximo lembrete ou resumo e só acorda o Postgres nessa hora (ou a cada 30 minutos, no máximo). Assim o Neon consegue desligar
   e a cota gratuita de compute não acaba. Qualquer alteração feita no app faz a próxima chamada consultar o banco. `&force=1` força uma rodada completa.
5. No celular: abra o endereço → *Instalar app / Adicionar à Tela de Início* → **Ajustes › Notificações › Ativar** → *Testar notificação*.

Segredos (`SESSION_SECRET`, chaves VAPID, segredo do agendador) são **gerados automaticamente** na primeira execução e guardados no banco.
Se preferir, defina-os por variáveis de ambiente — elas têm prioridade (`npm run vapid` gera as chaves).

## Outras hospedagens (servidor Node contínuo)

Web Push exige **HTTPS** (exceto `localhost`); no iPhone o app precisa estar instalado na Tela de Início (iOS 16.4+).
Há `Dockerfile` e `docker-compose.yml` (Postgres incluso): `DB_PASSWORD=... docker compose up -d --build`.
Nesse modo o agendador roda dentro do servidor (a cada minuto), sem precisar de ping externo.

## Como as notificações funcionam

- O agendador roda **a cada minuto** no servidor, calcula os horários no fuso de cada usuário (padrão `America/Sao_Paulo`) e envia via Web Push criptografado (VAPID).
- **Resumo diário** no horário configurado (07:00); **semanal** no dia/horário configurado (segunda 07:00, cobrindo segunda–domingo).
- **Lembretes** por tarefa (5 min, 15 min, 30 min, 1 h, 1 dia ou personalizado). Tarefas sem horário usam o horário padrão de Ajustes.
- **Sem duplicatas:** cada envio é registrado em `notification_log` com chave única (`daily:usuário:data`, `weekly:usuário:segunda`, `reminder:tarefa:data:horário:antecedência`).
- **Tolerância a quedas:** resumos ainda são enviados até 3 h após o horário; lembretes atrasados mais de 10 min são descartados. Envios que falharem são retentados (até 4 vezes).
- Inscrições expiradas (HTTP 404/410) são removidas automaticamente. Todos os dispositivos da conta recebem a notificação.

## Segurança

Senhas com bcrypt · sessão em cookie `httpOnly`/`SameSite=Lax` (token guardado só como HMAC no banco) · rate limit no login ·
Helmet + CSP · validação com Zod · todas as consultas filtradas por usuário · endpoints push restritos a serviços conhecidos (anti-SSRF) ·
chaves VAPID e segredos só por variáveis de ambiente (`.env` está no `.gitignore`).

## Estrutura

```
server/  API, migrações SQL, agendador e push   (src/notifications = resumos, lembretes, envio)
web/     App React + service worker (public/sw.js) + manifest/ícones
```
