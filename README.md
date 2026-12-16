# Work in Ideas (WiiD) — Site oficial

Site estático multipágina (12 páginas HTML, CSS e JS inline, sem framework) publicado em **https://wi-id.com** via GitHub Pages. O Vite só empacota as páginas e copia `public/` para `dist/`.

## Estrutura

- `index.html`, `servicos/**`, `agentes-ia/`, `projetos/`, `sobre/`, `contato/`, `politica-de-privacidade/`: páginas (cada uma é independente).
- `public/`: `assets/` (WebP), ícones, `site.webmanifest`, `robots.txt`, `sitemap.xml`, `llms.txt`, `portfolio-wiid-2026.pdf`, `CNAME`.
- Originais em alta (logos, headers, cases, equipe) ficam fora do repositório, em `WiiD-site/originais/`.

## Comandos

```bash
npm ci
npm run dev      # http://localhost:3000
npm run build    # gera dist/
```

Deploy automático a cada push na `main` (`.github/workflows/deploy.yml`).

## Pendências (ver README-PROGRAMADOR.md)

- Formulário de agendamento sem backend (GitHub Pages é estático; precisa de função serverless externa).
- Revisão jurídica da Política de Privacidade; Analytics só após consentimento; fontes locais.
- Cabeçalho, rodapé, banner e formulário se repetem nas 11 páginas: alterar em todas.
