-- Cria o banco e o usuário do TI QUEST no Postgres da VPS (T80). Rodar UMA vez, como superusuário:
--   bash server/vps/criar_banco_swarm.sh   (na VPS: o Postgres é o container postgres_postgres)
-- Guarde a senha gerada no .env da API (DATABASE_URL) e no cofre. O usuário só manda no próprio banco.
create role tiquest_app login password :senha;
create database tiquest owner tiquest_app;
revoke connect on database tiquest from public;
\connect tiquest
revoke create on schema public from public;
grant create, usage on schema public to tiquest_app;   -- tabela de controle das migrações
