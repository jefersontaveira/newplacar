# Como conectar o Placar ao Google Sheets (100% Gratuito)

Com esta configuração, o sistema continua salvando **instantaneamente na memória do telefone** (`IndexedDB` + `localStorage`) e sincroniza automaticamente com a sua **Planilha Google** sempre que houver internet. Se o telefone descarregar, basta abrir o Placar em outro celular, informar o mesmo código de sessão (ex.: `quadra1`) e clicar em **Puxar da Planilha**.

## Passo a passo (leva ~2 minutos)

1. Acesse [Google Sheets](https://sheets.google.com) e crie uma **Planilha em branco** (ex.: `Placar QuadraUp`).
2. No menu superior da planilha, clique em **Extensões** → **Apps Script**.
3. Apague o código que vem por padrão e cole todo o conteúdo do arquivo [`google-apps-script.gs`](./google-apps-script.gs).
4. Clique no ícone de disquete (**Salvar**).
5. No canto superior direito, clique em **Implantar** → **Nova implantação**.
6. Em **Selecionar tipo** (ícone de engrenagem), escolha **App da Web**.
7. Configure:
   - **Executar como:** `Eu` (sua conta Google)
   - **Quem pode acessar:** `Qualquer pessoa`
8. Clique em **Implantar**, autorize o acesso à planilha quando o Google pedir, e copie a **URL do app da Web** (termina com `/exec`).
9. No sistema **Placar**, clique no ícone de **nuvem** no cabeçalho (ou no botão **Planilha Google** na aba **Ranking**), cole a URL, defina o **Código da Sessão** (ex.: `quadra1`) e clique em **Salvar e Testar**.

## O que é salvo na planilha?
- **Aba `Estado_Atual`:** guarda o estado completo de cada sessão/quadra para restauração exata (placar ao vivo, atletas, equipes, ranking).
- **Aba `Historico_Partidas`:** registra uma linha legível toda vez que uma partida é finalizada (data/hora, equipes, placar e vencedor).
