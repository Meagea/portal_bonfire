# Central Bonfire

Painel de atendimento do Bonfire Tales com servidor em **Python** (Flask e Waitress), interface em **React** e suporte a **PostgreSQL** e **SQLite**. O Node.js é usado na compilação da interface.

## Rodar localmente

Com Python 3.12 ou superior, execute nesta pasta:

```powershell
python -m venv .venv
.\.venv\Scripts\python.exe -m pip install -r requirements.txt
```

Se precisar gerar a pasta `dist/`, use Node.js 24 ou superior uma vez para compilar a interface:

```powershell
npm.cmd ci
npm.cmd run build
```

Com `dist/` pronta, inicie o painel em demonstração:

```powershell
.\.venv\Scripts\python.exe -m server --demo
```

Abra [http://127.0.0.1:5173](http://127.0.0.1:5173). O botão **Simular cargos** permite escolher um ou vários cargos de teste. Fora do Windows, use `.venv/bin/python` e `npm`. Durante alterações no React, `npm run dev` recompila a interface em segundo plano enquanto o servidor Python roda em outro terminal. Recarregue a página após uma compilação.

## Fluxos disponíveis

| Perfil | Ações |
| --- | --- |
| Staff | Correções de ficha e tickets de suporte. |
| Loremaster | Assumir histórias, solicitar ajustes, aprovar ou recusar com parecer. |
| Devmaster | Acompanhar bugs e melhorias nas ferramentas e registrar a solução técnica. |
| Rulemaster | Analisar dúvidas e propostas sobre as regras e registrar o parecer. |
| Mediamaster | Acompanhar pedidos de artes, materiais e divulgação e registrar a entrega. |
| Jogador | Criar solicitações, acompanhar as próprias, comentar e reenviar a descrição ou a história quando houver devolutiva. |

O histórico guarda comentários, responsáveis, decisões e versões anteriores. A correção de ficha é registrada no painel, com a referência da ficha quando aplicável.

Use a coluna **Referência** para localizar uma solicitação e abrir seu histórico. O prefixo identifica a área responsável (`st` para Staff, `lo` para Loremaster, `de` para Devmaster, `ru` para Rulemaster e `me` para Mediamaster). A busca também encontra os códigos de fila usados nas versões anteriores.

Cada fila aparece dentro da área responsável. Quem tem um cargo abre diretamente sua área. Quem tem dois ou mais troca de área pela barra lateral. Membros do servidor sem esses cargos entram como Jogador e acompanham as próprias solicitações.

## Entrar com Discord

1. Crie ou selecione uma aplicação no [Discord Developer Portal](https://discord.com/developers/applications).
2. Registre `http://127.0.0.1:5173/api/auth/discord/callback` em **OAuth2 → Redirects** para validar localmente. Para uso compartilhado, registre a URL HTTPS pública com o mesmo caminho e encaminhe o tráfego por um proxy reverso ao servidor Python local, preservando o cabeçalho `Host`.
3. Copie `.env.example` para `.env`. Preencha o ID e o segredo da aplicação, o ID do servidor Bonfire e os IDs dos cinco cargos. Use a mesma URL de retorno registrada na aplicação.
4. Com `dist/` pronta, execute `.\.venv\Scripts\python.exe -m server`. Abra o endereço configurado e entre com Discord.

O painel usa os escopos `identify` e `guilds.members.read` para identificar a conta e conferir os cargos por ID. A API valida os cargos e reconsulta o Discord após 30 segundos, quando houver uma nova requisição. A sessão dura até oito horas ou até o token expirar. [Documentação OAuth2 do Discord](https://docs.discord.com/developers/topics/oauth2)

## Banco de dados e migração para PostgreSQL

1. Na instância PostgreSQL, crie um banco UTF-8 dedicado à Central e use uma credencial própria. O painel cria as tabelas no esquema `bonfire_central`. A credencial precisa ser proprietária desse esquema ou ter permissão para criá-lo.
2. Atualize as dependências com `.\.venv\Scripts\python.exe -m pip install -r requirements.txt`. Preencha `BONFIRE_DATABASE_URL` no `.env` com a conexão do banco da Central, no formato `postgresql://usuario:senha@servidor:5432/bonfire_central`. Em uma conexão remota, use os parâmetros TLS do provedor. A variável `BONFIRE_DEMO_DATABASE_URL` configura um banco separado para a demonstração.
3. Se já houver solicitações em SQLite, faça uma cópia de segurança e interrompa as gravações na origem durante a troca. Com o destino vazio, execute:

```powershell
.\.venv\Scripts\python.exe -m server.migrate_postgres --sqlite .\data\bonfire-discord.sqlite
```

Use o caminho de origem que corresponde à instalação. Para importar a demonstração, passe `--demo --sqlite .\data\bonfire.sqlite` e preencha `BONFIRE_DEMO_DATABASE_URL`. A importação mantém os IDs, os vínculos, as versões e o histórico. A origem é aberta em modo somente leitura. Repetir a importação do mesmo conjunto no mesmo banco confere os registros sem duplicá-los. Um destino com dados diferentes é recusado.

4. Confira as contagens exibidas pelo comando, inicie o servidor Python e verifique uma solicitação antiga e seu histórico.

Quando a URL PostgreSQL do modo escolhido estiver vazia, o painel usa SQLite. O modo Discord usa `data/bonfire-discord.sqlite` e a demonstração usa `data/bonfire.sqlite`, com exemplos fictícios. Para iniciar uma demonstração SQLite com outro banco vazio no PowerShell:

```powershell
New-Item -ItemType Directory -Path data -Force | Out-Null
$env:BONFIRE_DB = 'data/teste.sqlite'
$env:BONFIRE_DEMO = '0'
.\.venv\Scripts\python.exe -m server --demo
```

Para rodar os testes, use `.\.venv\Scripts\python.exe -m unittest discover -s tests -v`. Para incluir o teste PostgreSQL, defina `BONFIRE_TEST_DATABASE_URL` com um banco de teste vazio.
