# Compilação

O frontend usa Rsbuild com Rspack e o plugin React.

Instale com `npm ci` e compile com `npm run build`. A saída continua em `dist/`, com recursos em `assets/`.

`npm run dev` recompila os arquivos em disco; execute o servidor Python separadamente, como antes.

Não exponha servidores de desenvolvimento ou preview à internet. Em produção, sirva os arquivos compilados pelo backend existente.
