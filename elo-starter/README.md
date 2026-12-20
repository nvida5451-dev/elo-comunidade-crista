# ELO — Comunidade cristã

Rede social evangélica para conversar sobre a Bíblia, formar grupos e fazer amizades em todo o Brasil.

## O que já funciona
- **Conta:** cadastro com aceite dos Termos/Diretrizes e confirmação de idade, **confirmação de e-mail** (contas antigas já entram confirmadas), login, logout, recuperação de senha, edição de perfil e exclusão da conta.
- **Bíblia:** aba própria com versículo do dia, leitura por livro/capítulo em 3 traduções de domínio público/licença livre (Almeida 1911, Bíblia Livre e Open Nova Bíblia Viva, via bible-api.com com cache no servidor), estudos por tema e botão para conversar sobre o capítulo.
- **Publicações:** categorias (reflexão, pergunta bíblica, testemunho, pedido de oração, pedido de ajuda) com filtro no feed, referência bíblica opcional, comentários, "Amém"/"Estou orando" e marcação de **pedido de oração respondido** (avisa quem orou junto).
- **Grupos:** criar, entrar, sair, publicar no grupo e apagar (quem criou).
- **Pessoas:** buscar por nome, cidade ou igreja, seguir, ver perfil, aba "Seguindo" e **bloquear** (some com a pessoa dos dois lados e impede mensagens).
- **Mensagens diretas:** só entre quem se segue **mutuamente**, com denunciar mensagem e bloquear.
- **Notificações:** comentário, "Amém"/oração, novo seguidor, mensagem, pedido respondido e entrada no seu grupo, com selo de não lidas.
- **Moderação:** denunciar publicação, comentário, perfil, grupo e mensagem; painel `/admin` para esconder conteúdo, apagar grupo, **suspender contas** (7/30/90 dias ou permanente) e reativar.
- **Páginas legais:** Termos de Uso, Política de Privacidade (modelos) e Diretrizes da Comunidade.

## Requisitos
- Node.js 22 ou superior
- PostgreSQL

## Rodar localmente
1. `npm install`
2. Copie `.env.example` para `.env` e ajuste `DATABASE_URL` e `SESSION_SECRET`.
3. No banco, execute **nesta ordem**: `database/schema.sql`, `database/002_community.sql` e `database/003_bible_community_safety.sql`.
4. `npm run dev` e abra `http://localhost:3000`.

Sem SMTP configurado, os links de confirmação de e-mail e de "esqueci minha senha" aparecem no terminal em vez de serem enviados por e-mail.

## Atualizar um banco que já existe (Render)
Execute as migrações que ainda não rodou, **nesta ordem**: `database/002_community.sql` e depois `database/003_bible_community_safety.sql` (as duas podem ser rodadas mais de uma vez sem problema). No painel do Render: seu PostgreSQL → *Connect* → copie o comando `PSQL` → no seu computador, rode `psql "<url>" -f database/003_bible_community_safety.sql`.

⚠️ **Antes do deploy desta versão, configure o SMTP** (veja abaixo): em produção o servidor não sobe sem `SMTP_HOST` e `MAIL_FROM`, porque contas novas precisam confirmar o e-mail. Contas que já existiam são consideradas confirmadas pela migração 003.

## Publicar no Render
Variáveis de ambiente do Web Service:

| Variável | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | URL interna do PostgreSQL do Render |
| `SESSION_SECRET` | texto aleatório com 32+ caracteres (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `APP_URL` | endereço público do site, ex.: `https://elo.onrender.com` (sem barra no final) |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `MAIL_FROM` | dados do seu serviço de e-mail (veja abaixo) |

Build: `npm install` · Start: `npm start`. Depois do deploy, teste `/api/health`.

**E-mail:** o ELO envia e-mail por SMTP. Serviços como Brevo, Mailgun, Amazon SES ou Resend oferecem SMTP com plano gratuito. Alguns planos de hospedagem bloqueiam certas portas SMTP; se o e-mail não chegar, tente a porta 2525 ou 465, se o seu provedor oferecer.

## Criar o primeiro administrador
Crie sua conta normalmente pelo site e, no banco, execute:

```sql
UPDATE users SET is_admin = TRUE WHERE username = 'seu_usuario';
```

Depois, o link **Moderação** aparece no topo da comunidade (ou acesse `/admin`).

## Conteúdo inicial (recomendado)
Com o administrador criado, rode `database/seed_inicial.sql` para criar os grupos Estudo da Bíblia, Pedidos de Oração, Jovens e Testemunhos, com publicações de boas-vindas. Pode rodar mais de uma vez sem duplicar.

## Antes de abrir ao público
O que dependia de código já foi feito (confirmação de e-mail, bloqueio, denúncia ampliada, suspensão, diretrizes e seed inicial). O que ainda depende de você:

- [ ] Preencher os campos `[entre colchetes]` em `public/termos.html` e `public/privacidade.html` (responsável, e-mail de contato, cidade/UF, provedor de e-mail, prazo de backup), **pedir revisão de um(a) advogado(a)** e remover o aviso amarelo de cada página. Atenção: igreja e conteúdo de fé são dados pessoais sensíveis pela LGPD.
- [ ] Configurar o SMTP em produção e testar cadastro → confirmação → login e recuperação de senha com um e-mail real.
- [ ] Rodar a migração `003` e o `seed_inicial.sql` no banco de produção.
- [ ] Apagar contas, publicações e grupos de teste **do banco de produção** (este pacote não contém dados de teste nem `.env`; a limpeza do banco online é separada).
- [ ] Definir quem modera as denúncias e com que frequência (ideal: olhar o painel `/admin` todo dia no começo).
- [ ] Ativar backups automáticos do banco no Render.
- [ ] Nunca publicar o arquivo `.env`.

## Próximos passos sugeridos
1. **Descoberta de pessoas** — interesses/ministérios no perfil (louvor, jovens, estudo, oração…), filtro por cidade/UF, sugestões de pessoas da mesma cidade/igreja/interesse e foto de perfil.
2. **Grupos mais completos** — categorias, grupos privados, editar grupo, moderadores e remoção de membros.
3. **Depois:** eventos/encontros (online e presenciais), salvar publicações, busca em publicações, plano de leitura bíblica, perfil privado (a coluna `profile_visibility` existe no banco, mas ainda não é usada) e transformar o site em app instalável (PWA) com notificações push.

## Segurança (resumo)
Senhas com bcrypt; sessão em cookie `HttpOnly` guardada no PostgreSQL; confirmação de e-mail com código guardado só como hash; limite de tentativas em login, cadastro, recuperação de senha, publicações e mensagens; mensagens privadas só entre quem se segue mutuamente; bloqueio mútuo de visibilidade; verificação de origem contra CSRF; conteúdo de usuários sempre exibido como texto (sem HTML); consultas SQL parametrizadas; cabeçalhos de segurança via Helmet.
