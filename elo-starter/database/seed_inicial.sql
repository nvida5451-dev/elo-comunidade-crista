-- ELO — conteúdo inicial (opcional, recomendado antes de abrir ao público).
-- Cria os primeiros grupos e publicações de boas-vindas para o primeiro
-- visitante não encontrar uma comunidade vazia.
--
-- Pré-requisito: já existir pelo menos um administrador
-- (veja "Criar o primeiro administrador" no README). Os grupos ficam
-- em nome do administrador mais antigo. Pode rodar mais de uma vez:
-- grupos e publicações já existentes não são duplicados.

DO $$
DECLARE
  admin_id BIGINT;
  g_estudo BIGINT;
  g_oracao BIGINT;
  g_jovens BIGINT;
  g_testemunhos BIGINT;
BEGIN
  SELECT id INTO admin_id FROM users WHERE is_admin ORDER BY id ASC LIMIT 1;
  IF admin_id IS NULL THEN
    RAISE EXCEPTION 'Nenhum administrador encontrado. Crie sua conta, promova a admin (veja o README) e rode de novo.';
  END IF;

  -- Grupos iniciais
  SELECT id INTO g_estudo FROM groups WHERE name = 'Estudo da Bíblia' LIMIT 1;
  IF g_estudo IS NULL THEN
    INSERT INTO groups (name, description, created_by, visibility)
    VALUES ('Estudo da Bíblia',
            'Estudamos um livro ou tema por vez, com calma e respeito às diferentes interpretações. Traga sua Bíblia e suas perguntas!',
            admin_id, 'public')
    RETURNING id INTO g_estudo;
  END IF;

  SELECT id INTO g_oracao FROM groups WHERE name = 'Pedidos de Oração' LIMIT 1;
  IF g_oracao IS NULL THEN
    INSERT INTO groups (name, description, created_by, visibility)
    VALUES ('Pedidos de Oração',
            'Compartilhe seu pedido e ore pelos pedidos dos outros. Toque em "Estou orando" para a pessoa saber que não está sozinha.',
            admin_id, 'public')
    RETURNING id INTO g_oracao;
  END IF;

  SELECT id INTO g_jovens FROM groups WHERE name = 'Jovens' LIMIT 1;
  IF g_jovens IS NULL THEN
    INSERT INTO groups (name, description, created_by, visibility)
    VALUES ('Jovens',
            'Comunhão, dúvidas, música, estudos e amizades para a juventude das igrejas de todo o Brasil.',
            admin_id, 'public')
    RETURNING id INTO g_jovens;
  END IF;

  SELECT id INTO g_testemunhos FROM groups WHERE name = 'Testemunhos' LIMIT 1;
  IF g_testemunhos IS NULL THEN
    INSERT INTO groups (name, description, created_by, visibility)
    VALUES ('Testemunhos',
            'Conte o que Deus tem feito na sua vida. Seu testemunho pode ser a resposta que alguém está esperando.',
            admin_id, 'public')
    RETURNING id INTO g_testemunhos;
  END IF;

  INSERT INTO group_members (group_id, user_id, role)
  VALUES (g_estudo, admin_id, 'owner'),
         (g_oracao, admin_id, 'owner'),
         (g_jovens, admin_id, 'owner'),
         (g_testemunhos, admin_id, 'owner')
  ON CONFLICT (group_id, user_id) DO NOTHING;

  -- Publicação de boas-vindas no feed geral
  IF NOT EXISTS (SELECT 1 FROM posts WHERE body LIKE 'Seja bem-vindo(a) ao ELO!%') THEN
    INSERT INTO posts (author_id, body, category, bible_reference)
    VALUES (admin_id,
            'Seja bem-vindo(a) ao ELO! 🙏 Aqui você pode conversar sobre a Bíblia com pessoas de igrejas de todo o Brasil, pedir oração, compartilhar testemunhos e fazer novas amizades. Comece se apresentando: de qual cidade e igreja você é? Leia também as Diretrizes da Comunidade para a gente conviver bem.',
            'reflexao', 'Gálatas 6:2');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM posts WHERE group_id = g_estudo) THEN
    INSERT INTO posts (author_id, body, group_id, category, bible_reference)
    VALUES (admin_id,
            'Vamos começar nosso estudo pelo Evangelho de João. Leia o capítulo 1 na aba Bíblia e compartilhe aqui: o que mais chamou sua atenção?',
            g_estudo, 'pergunta', 'João 1');
  END IF;

  IF NOT EXISTS (SELECT 1 FROM posts WHERE group_id = g_oracao) THEN
    INSERT INTO posts (author_id, body, group_id, category)
    VALUES (admin_id,
            'Este é o nosso cantinho de intercessão. Deixe seu pedido de oração e ore por pelo menos um pedido de outra pessoa hoje. 🙏',
            g_oracao, 'oracao');
  END IF;
END $$;
