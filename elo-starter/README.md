# ELO — Comunidade cristã

Rede social evangélica para conversar sobre a Bíblia, formar grupos e fazer amizades em todo o Brasil.

## O que já funciona
- **Câmera dentro do ELO (v0.5.3):** em todo lugar de upload — postar foto, postar Reel, story (foto e vídeo), foto de perfil e foto de capa — dois botões: **"📷 Tirar foto"/"🎥 Gravar vídeo"** (câmera dentro do app, `public/camera.js`, getUserMedia + MediaRecorder, prévia ao vivo, virar câmera frontal/traseira, prévia de revisão com "Tirar/Gravar de novo" e "Usar essa") e **"🖼️ Escolher da galeria"**. O arquivo capturado entra no mesmo fluxo de publicação (recorte/redimensionamento, legenda, moderação, limites). Vídeo gravado com contador, aviso nos últimos 10 segundos e parada automática em 60s (Reels e story), em WebM/MP4 conforme o aparelho (backend já aceitava os dois; a duração medida na gravação é enviada porque o WebM gravado nem sempre traz duração legível). Permissão de câmera recusada mostra mensagem simples de como liberar e a galeria continua funcionando; sem getUserMedia/MediaRecorder, cai para o seletor nativo com `capture` ou para a galeria. Ao fechar/cancelar, as tracks param (a luz da câmera apaga).
- **Correções v0.5.2:** sem rolagem horizontal em nenhuma tela (cabeçalho compacto com Sair inteiro, menu de baixo em 5 colunas `minmax(0,1fr)` para o Perfil não ser empurrado, contas da moderação quebrando de linha para o Bloquear caber, `overflow-x:clip` como rede de segurança); painel de Moderação removido das abas Fotos e Reels (moderação só na tela `#/moderacao`, pelo botão em Minha conta); Reels agora também para conta **administradora ou confiável** (publica direto), além de comercial/verificada; **visualizações (views)** de post de texto, foto e vídeo — pessoa única (a mesma pessoa vendo 10 vezes conta 1, a view do próprio autor não conta), contada quando o post fica visível na tela (metade dele por ~0,6s, registro em lote), mostrada com 👁 só para o autor e o admin (os outros nem recebem o número na API), com total no perfil, em Minha conta e na Moderação (por post e por conta). Migração `009_post_views.sql` aditiva/idempotente.
- **Correções v0.5.1:** botões do post cabendo no celular — Editar/Excluir/Denunciar foram para o menu de três pontinhos (⋯) no canto do post, estilo Instagram (Denunciar só aparece no post dos outros; admin também exclui post alheio pelo menu), e embaixo ficam só curtir/amém, comentar, compartilhar e salvar, sem corte nem rolagem para o lado. Excluir foto/vídeo (antigo ou novo) virou operação atômica no servidor, com proteção contra toque duplo e mensagem clara + lista atualizada se o post já não existir.
- **Rede social completa (v0.5.0):** feed unificado cronológico (texto + foto + vídeo + compartilhamentos) com rolagem infinita por cursor, sem repetir; curtir, comentar e **responder comentário**, **compartilhar** no feed/copiar link/compartilhar no celular, **salvar post** com tela de salvos, **editar e excluir** o próprio post (texto/foto/reel, com confirmação; admin exclui qualquer um; exclusão apaga arquivo, comentários, curtidas, denúncias, salvos e compartilhamentos), **silenciar** usuário, **busca de pessoas e de posts** (🔎 no topo), **foto de capa**, **trocar senha** em Minha conta, **stories de foto/vídeo que somem em 24h** (anel no topo do Início; só conta confiável/admin publica, porque story não espera fila de aprovação; denúncia tira do ar na hora), vídeo com som e tela cheia, notificações de curtida/comentário/resposta/novo seguidor/compartilhamento/**aprovação e recusa de post**, e **recusa com motivo** na moderação (o autor vê o motivo). A regra dos 3 primeiros posts pendentes agora vale também para **post de texto** (posts antigos continuam aprovados; migração 008 é só aditiva e não apaga nada).
- **Conta:** cadastro com aceite dos Termos/Diretrizes e confirmação de idade, **confirmação de e-mail** (contas antigas já entram confirmadas), login, logout, recuperação de senha, edição de perfil e exclusão da conta.
- **Bíblia:** aba própria com versículo do dia, leitura por livro/capítulo em 3 traduções de domínio público/licença livre (Almeida 1911, Bíblia Livre e Open Nova Bíblia Viva, via bible-api.com com cache no servidor), estudos por tema e botão para conversar sobre o capítulo.
- **Publicações:** categorias (reflexão, pergunta bíblica, testemunho, pedido de oração, pedido de ajuda) com filtro no feed, referência bíblica opcional, comentários, "Amém"/"Estou orando" e marcação de **pedido de oração respondido** (avisa quem orou junto).
- **Grupos:** criar, entrar, sair, publicar no grupo e apagar (quem criou).
- **Pessoas:** buscar por nome, cidade ou igreja, seguir, ver perfil, aba "Seguindo" e **bloquear** (some com a pessoa dos dois lados e impede mensagens). No perfil, **publicações/seguidores/seguindo são clicáveis** e mostram as listas (bloqueados e suspensos ficam fora).
- **Mensagens diretas (v0.5.0):** qualquer usuário pode iniciar conversa, com lista de conversas, contador de não lidas, denunciar mensagem e bloquear (bloqueio impede mensagem). A videochamada continua só com follow mútuo.
- **Foto de perfil:** enviar/trocar/remover em *Minha conta* (a imagem é reduzida no navegador para no máximo 512×512 e guardada no banco).
- **Videochamada 1:1:** botão na conversa e no perfil de quem se segue mutuamente. WebRTC direto entre os aparelhos (STUN público, sem TURN — em algumas redes pode não conectar), sinalização por polling no banco, **sem gravação** e sem chamada em grupo.
- **Notificações:** comentário, "Amém"/oração, novo seguidor, mensagem, pedido respondido e entrada no seu grupo, com selo de não lidas.
- **Moderação:** denunciar publicação, comentário, perfil, grupo e mensagem; painel `/admin` para esconder conteúdo, apagar grupo, **suspender contas** (7/30/90 dias ou permanente) e reativar.
- **Apoio voluntário:** página “💛 Apoie o ELO” (`#/apoie`) com contribuição voluntária de qualquer valor para manter o servidor e os e-mails. Nada é processado dentro do app: a página mostra a chave Pix oficial do ELO (com botão de copiar e QR Code Pix estático sem valor fixo) e/ou o link externo (`APOIO_LINK`). A variável `APOIO_PIX_CHAVE` no Render, se definida, troca a chave padrão.
- **Aplicativo Android:** botão “📱 Baixar o aplicativo” na página inicial e na comunidade, baixando o APK assinado de `/downloads/elo-app.apk`. O botão some dentro do aplicativo instalado (detecção por `android-app://`/display-mode standalone).
- **Acesso à moderação (v0.4.12):** botão **🛡️ Moderação** bem visível em *Minha conta* (só para a conta administradora), com selo do número de itens pendentes (foto+vídeo), abrindo a tela `#/moderacao` com a fila única. O administrador é definido pela variável **`ADMIN_EMAIL`** no Render: na subida, o `setup.js` promove a conta desse e-mail a admin e confiável (publica direto, sem a regra dos 3 posts; denúncia em post do admin segue o limiar de confiável, 3). Sem `ADMIN_EMAIL`, nenhuma conta é admin e a moderação não aparece para ninguém.
- **Menu (v0.4.11):** barra inferior com 5 itens (Início, Reels, Fotos, Mensagens, Perfil); Bíblia, Grupos e Pessoas numa fileira visível no topo, abaixo do cabeçalho. Ícones com tamanho fixo no HTML (22px) e CSS/JS versionados + service worker network-first para CSS/JS, para HTML novo nunca combinar com CSS antigo em cache (causa dos ícones gigantes na v0.4.10).
- **Reels e Fotos:** aba 🎬 Reels (vídeos verticais em tela cheia — Divulgação, Comercial, Conteúdo Cristão — contas comerciais, verificadas, administradoras ou confiáveis postam (admin/confiável publica direto), até 60s/20 MB) e aba 📷 Fotos (posts de foto com legenda, curtir, comentar e denunciar; qualquer usuário posta, foto reduzida no aparelho, até 5 MB). **Moderação unificada:** o selo de confiável é único por conta (foto+vídeo somados): os 3 primeiros posts ficam pendentes; depois de 3 aprovados, publica direto. Denúncia tira do feed com 1 denúncia (conta não confiável) ou 3 de pessoas diferentes (confiável), sem apagar, e volta à fila única do admin (aprovar/devolver, excluir definitivo, reprovar, bloquear conta de postar via `users.posting_blocked`). Reprovar/excluir denunciado tira a confiança. Vídeos e fotos ficam no PostgreSQL (BYTEA) — solução inicial sem custo novo; atenção ao espaço do plano gratuito do banco.
- **PWA:** instalável na tela inicial do celular (`manifest.json`, `sw.js`, ícones 192/512). O service worker cacheia só arquivos estáticos públicos — nunca `/api` nem páginas com dados pessoais.
- **Páginas legais:** Termos de Uso, Política de Privacidade (modelos) e Diretrizes da Comunidade.

## Requisitos
- Node.js 22 ou superior
- PostgreSQL

## Rodar localmente
1. `npm install`
2. Copie `.env.example` para `.env` e ajuste `DATABASE_URL` e `SESSION_SECRET`.
3. No banco, execute **nesta ordem**: `database/schema.sql`, `database/002_community.sql`, `database/003_bible_community_safety.sql` e `database/004_avatar_calls.sql` (ou rode `node src/db/setup.js`, que faz isso e tenta o seed).
4. `npm run dev` e abra `http://localhost:3000`.

Sem SMTP configurado, os links de confirmação de e-mail e de "esqueci minha senha" aparecem no terminal em vez de serem enviados por e-mail.

## Atualizar um banco que já existe (Render)
Execute as migrações que ainda não rodou, **nesta ordem**: `database/002_community.sql`, `database/003_bible_community_safety.sql` e `database/004_avatar_calls.sql` (todas podem ser rodadas mais de uma vez sem problema). Com o Start Command `node src/db/setup.js && npm start`, as migrações rodam sozinhas a cada subida. No painel do Render: seu PostgreSQL → *Connect* → copie o comando `PSQL` → no seu computador, rode `psql "<url>" -f database/003_bible_community_safety.sql`.

⚠️ **Antes do deploy, configure o e-mail** (veja abaixo): em produção o servidor não sobe sem `MAIL_FROM` e `BREVO_API_KEY` (recomendado) ou `SMTP_HOST`, porque contas novas precisam confirmar o e-mail. Contas que já existiam são consideradas confirmadas pela migração 003.

## Publicar no Render
Variáveis de ambiente do Web Service:

| Variável | Valor |
|---|---|
| `NODE_ENV` | `production` |
| `DATABASE_URL` | URL interna do PostgreSQL do Render |
| `SESSION_SECRET` | texto aleatório com 32+ caracteres (`node -e "console.log(require('crypto').randomBytes(48).toString('hex'))"`) |
| `APP_URL` | endereço público do site, ex.: `https://elo.onrender.com` (sem barra no final) |
| `BREVO_API_KEY`, `MAIL_FROM` | chave de API do Brevo (começa com `xkeysib-`) e remetente confirmado (veja abaixo) |
| `ADMIN_EMAIL` | e-mail da sua conta no ELO; na subida ela vira administradora e confiável (botão 🛡️ Moderação em *Minha conta*) |

Build: `npm install` · Start: `node src/db/setup.js && npm start` (roda as migrações idempotentes e tenta o seed). Depois do deploy, teste `/api/health`.

**E-mail:** o ELO envia pela **API HTTPS do Brevo** (`BREVO_API_KEY`), porque o plano gratuito do Render bloqueia as portas de SMTP (25/465/587) e o envio tradicional falha com *Connection timeout*. Sem `BREVO_API_KEY`, ele tenta SMTP (`SMTP_HOST` etc.), útil só em plano pago ou local.

## Criar o primeiro administrador
Crie sua conta normalmente pelo site e defina a variável **`ADMIN_EMAIL`** com o e-mail dessa conta:

- **No Render:** seu Web Service → *Environment* → *Add Environment Variable* → `ADMIN_EMAIL` = e-mail da sua conta no ELO → salvar (o redeploy é automático). Na subida, o `setup.js` promove a conta a administradora e confiável e o seed cria os grupos iniciais.
- **Local:** coloque `ADMIN_EMAIL=seu@email.com` no `.env` e rode `node src/db/setup.js`.

O e-mail vai só no painel do Render (ou no `.env` local) — nunca no GitHub nem por conversa. Depois, entre no ELO → *Minha conta* → botão **🛡️ Moderação** (com o número de pendentes), ou acesse `#/moderacao` / `/admin`. A conta admin já nasce confiável: foto e vídeo dela publicam direto, sem a regra dos 3 posts.

## Conteúdo inicial (recomendado)
Com o administrador criado (via `ADMIN_EMAIL`, o seed roda sozinho na subida), rode `database/seed_inicial.sql` para criar os grupos Estudo da Bíblia, Pedidos de Oração, Jovens e Testemunhos, com publicações de boas-vindas. Pode rodar mais de uma vez sem duplicar.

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
1. **Descoberta de pessoas** — interesses/ministérios no perfil (louvor, jovens, estudo, oração…), filtro por cidade/UF e sugestões de pessoas da mesma cidade/igreja/interesse.
2. **Grupos mais completos** — categorias, grupos privados, editar grupo, moderadores e remoção de membros.
3. **Depois:** eventos/encontros (online e presenciais), salvar publicações, busca em publicações, plano de leitura bíblica, perfil privado (a coluna `profile_visibility` existe no banco, mas ainda não é usada) e notificações push no app instalável (o PWA básico já existe).

## Segurança (resumo)
Senhas com bcrypt; sessão em cookie `HttpOnly` guardada no PostgreSQL; confirmação de e-mail com código guardado só como hash; limite de tentativas em login, cadastro, recuperação de senha, publicações e mensagens; mensagens privadas com bloqueio e denúncia; bloqueio mútuo de visibilidade; verificação de origem contra CSRF; conteúdo de usuários sempre exibido como texto (sem HTML); consultas SQL parametrizadas; cabeçalhos de segurança via Helmet.
