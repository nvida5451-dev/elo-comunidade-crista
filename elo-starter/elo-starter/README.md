# ELO — Fundação do projeto

Este repositório contém a primeira estrutura do ELO: uma página inicial responsiva, um servidor Express e a base inicial do PostgreSQL.

## Requisitos
- Node.js 22 ou superior
- PostgreSQL

## Rodar localmente
1. Instale as dependências: `npm install`
2. Copie `.env.example` para `.env` e ajuste `DATABASE_URL`.
3. Crie as tabelas executando `database/schema.sql` no banco PostgreSQL.
4. Inicie: `npm run dev`
5. Abra `http://localhost:3000`
6. Verifique `http://localhost:3000/api/health`

## Publicar no Render
1. Crie um repositório Git separado para o ELO.
2. Envie estes arquivos para esse repositório.
3. Crie um PostgreSQL novo no Render, exclusivo para o ELO.
4. Crie um Web Service conectado ao repositório.
5. Build Command: `npm install`
6. Start Command: `npm start`
7. Configure `DATABASE_URL` usando a URL interna do PostgreSQL do Render, quando serviço e banco estiverem na mesma região.
8. Configure `NODE_ENV=production`.
9. Faça o deploy e teste `/api/health`.

## Importante
- Esta é a fundação técnica, não uma rede social pronta.
- Cadastro, login, publicação, mensagens e upload de imagens ainda serão implementados nas próximas etapas.
- Não publique segredos, senhas ou arquivos `.env` no Git.
- Antes de lançar, implementar autenticação segura, validação, limitação de requisições, política de privacidade, termos de uso, moderação e backups.
- O esquema SQL é inicial; revise as regras e migrações antes de um ambiente com dados reais.
