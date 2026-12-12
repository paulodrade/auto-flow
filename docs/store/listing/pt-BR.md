# Auto Flow: listing in Português (Brasil) (`pt-BR`)

Dashboard language: Portuguese (Brazil). Translation of the English listing in [../listing.md](../listing.md),
with the terms of `src/i18n/pt-BR.json`.

**Short description / summary** (from the package, `_locales/pt_BR/messages.json`; 107 of 132 characters):

> Executa automaticamente passos salvos de clique e preenchimento nas páginas que você visita com frequência.

**Detailed description:**

> O Auto Flow salva os passos repetitivos que você faz nas páginas que visita com frequência e os repete
> por você: fechar um aviso de cookies, abrir o mesmo menu, preencher os mesmos campos com os mesmos valores.
>
> FLUXOS
> Um fluxo é uma lista de passos salva para uma página. Cada passo clica em um elemento ou preenche um
> campo com um valor, e encontra o elemento por um seletor CSS. Uma página pode ter vários fluxos,
> executados de cima para baixo; arraste para mudar a ordem. Um endereço com * cobre várias páginas,
> por exemplo um site inteiro.
>
> GRAVAR, ALVO, EDITAR
> • Gravar: faça os passos você mesmo; cada clique vira um passo de clique e cada campo editado um passo
>   de preenchimento.
> • Alvo: escolha o elemento de um passo clicando nele na página.
> • Edite à mão o seletor, o valor e o atraso de qualquer passo. Mensagens curtas confirmam o que foi
>   salvo ou explicam um erro.
>
> EXECUTAR OU EXECUÇÃO AUTOMÁTICA
> • Executar roda um fluxo na hora, com uma barra na página que mostra cada passo, Pausar e Parar. Se um
>   elemento nunca aparece, a execução pausa nesse passo e oferece abrir o fluxo para corrigir.
> • A Execução automática começa desligada. Ligue-a em um fluxo e o Chrome pede para você permitir o
>   Auto Flow naquele site; a partir daí o fluxo roda sozinho quando a página carrega, e também quando um
>   app de página única muda para aquele endereço sem recarregar. Ele roda um número limitado de vezes
>   seguidas, então nunca entra em loop.
> • "Pausar todas as execuções automáticas" para todas de uma vez.
>
> SEUS DADOS FICAM COM VOCÊ
> • Os fluxos ficam no seu perfil do Chrome (e são sincronizados pelo Chrome com seus outros
>   dispositivos se a sincronização estiver ligada). Nada é enviado ao desenvolvedor nem a ninguém; não
>   há análise de uso.
> • Os valores de preenchimento são criptografados com uma chave que o Auto Flow cria ao ser instalado,
>   ou com uma frase secreta sua (pelo menos 8 caracteres) definida em Configurações, onde você pode
>   mostrá-la e copiá-la. A chave fica neste perfil do Chrome; outro perfil ou dispositivo pede por ela
>   uma vez.
> • Fluxos criptografados com uma chave que este perfil não tem aparecem com um cadeado, Todos os
>   registros mostra quantos fluxos de uma página estão bloqueados, e o ícone na barra de ferramentas
>   mostra "!" até você digitar a chave.
> • O Auto Flow não tem acesso a nenhum site até você ligar a Execução automática nele.
> • Exportar salva todos os seus fluxos em um arquivo criptografado com uma frase secreta; Importar
>   adiciona os fluxos de um arquivo assim sem mudar os que você já tem.
>
> DEZ IDIOMAS
> English, 简体中文, हिन्दी, Español, Français, العربية, বাংলা, Português (Brasil), Русский e اردو.
> O Auto Flow começa no idioma do seu navegador quando é um destes; mude em Configurações → Idioma.
>
> APP LOCAL OPCIONAL
> Um pequeno app local (veja o README do projeto) permite que os perfis do Chrome de um computador
> compartilhem os mesmos fluxos. Enquanto o Auto Flow está aberto em outro perfil, ele fica sabendo de
> uma mudança na hora e pede a chave quando os fluxos compartilhados precisam dela.
>
> Código aberto (MIT): https://github.com/paulodrade/auto-flow
