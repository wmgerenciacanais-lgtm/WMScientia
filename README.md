# WM Scientia

**Plataforma de Gestão Editorial Médico-Científica com IA**

## Tecnologia
- Node.js + Express
- SQLite (banco de dados local, persistido no Railway)
- Vanilla JS (frontend single-page)

## Módulos
- ✅ Desk Editorial (11 status de fluxo)
- ✅ Revisão Ortográfica (Local + IA)
- ✅ Verificador Vancouver + PubMed
- ✅ Tradução Médica PT→EN (IA)
- ✅ Portal de Pareceristas
- ✅ Analytics Editorial
- ✅ Histórico Global Auditável
- ✅ Relatórios CSV
- ✅ Gestão de Usuários (multi-perfil)

## Credenciais de acesso (demo)
- Admin: admin@wmscientia.com.br / admin123
- Editor: editor@wmscientia.com.br / editor123
- Consultor: consultor@wmscientia.com.br / consultor123

## Deploy no Railway
1. Criar novo projeto no railway.app
2. Fazer upload dos arquivos ou conectar repositório GitHub
3. Railway detecta automaticamente o Node.js
4. Adicionar variável: SESSION_SECRET=sua-chave-secreta-aqui

## Estrutura de arquivos
```
server.js          ← Backend principal
index.html         ← Frontend principal
revisao.html       ← Módulo de revisão ortográfica
vancouver.html     ← Módulo verificador Vancouver
traducao.html      ← Módulo de tradução médica
package.json
railway.toml
```
