# Central Bonfire

Painel local de atendimento do Bonfire Tales em **React**, com **Vite**, API em **Node.js** e dados persistidos em **SQLite**.

## Rodar localmente

Com Node.js 24 ou superior, execute nesta pasta:

```powershell
npm.cmd install
npm.cmd run dev
```

Abra [http://127.0.0.1:5173](http://127.0.0.1:5173). Fora do Windows, use `npm`. O botão **Simular cargos** permite escolher um ou vários cargos de teste. Para usar o build em demonstração, execute `npm run build` e `npm run demo`.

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
2. Registre `http://127.0.0.1:5173/api/auth/discord/callback` em **OAuth2 → Redirects** para validar localmente. Para uso compartilhado, registre a URL HTTPS pública com o mesmo caminho e encaminhe o tráfego por um proxy reverso ao Node local, preservando o cabeçalho `Host`.
3. Copie `.env.example` para `.env`. Preencha o ID e o segredo da aplicação, o ID do servidor Bonfire e os IDs dos cinco cargos. Use a mesma URL de retorno registrada na aplicação.
4. Execute `npm.cmd run build` e `npm.cmd start`. Abra o endereço configurado e entre com Discord.

O painel usa os escopos `identify` e `guilds.members.read` para identificar a conta e conferir os cargos por ID. O Node valida os cargos na API e reconsulta o Discord após 30 segundos, quando houver uma nova requisição. A sessão dura até oito horas ou até o token expirar. [Documentação OAuth2 do Discord](https://docs.discord.com/developers/topics/oauth2)

O servidor roda em loopback. O modo Discord usa `data/bonfire-discord.sqlite` e o modo demonstração usa `data/bonfire.sqlite`, com exemplos fictícios. Para iniciar uma demonstração com outro banco vazio no PowerShell:

```powershell
New-Item -ItemType Directory -Path data -Force | Out-Null
$env:BONFIRE_DB = 'data/teste.sqlite'
$env:BONFIRE_DEMO = '0'
npm.cmd run dev
```
