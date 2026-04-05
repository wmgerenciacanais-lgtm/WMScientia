const express        = require('express');
const sqlite3        = require('sqlite3').verbose();
const bcrypt         = require('bcryptjs');
const session        = require('express-session');
const SQLiteStore    = require('connect-sqlite3')(session);
const multer         = require('multer');
const path           = require('path');
const fs             = require('fs');

const app  = express();
const PORT = process.env.PORT || 3000;

// ── DIRS ──────────────────────────────────────────────────────────────────────
const DATA_DIR    = process.env.DATA_DIR || path.join(__dirname, 'data');
const UPLOADS_DIR = path.join(DATA_DIR, 'uploads');
[DATA_DIR, UPLOADS_DIR].forEach(d => { if (!fs.existsSync(d)) fs.mkdirSync(d, { recursive: true }); });

// ── STATIC ────────────────────────────────────────────────────────────────────
app.use(express.static(path.join(__dirname)));
app.use(express.static(path.join(__dirname, 'public')));

// ── DB ────────────────────────────────────────────────────────────────────────
const db = new sqlite3.Database(path.join(DATA_DIR, 'wmscientia.db'));

const run = (sql, p=[]) => new Promise((res,rej) => db.run(sql,p, function(e){ e?rej(e):res(this); }));
const get = (sql, p=[]) => new Promise((res,rej) => db.get(sql,p, (e,r)=> e?rej(e):res(r)));
const all = (sql, p=[]) => new Promise((res,rej) => db.all(sql,p, (e,r)=> e?rej(e):res(r)));

// ── INIT DB ───────────────────────────────────────────────────────────────────
async function initDB() {
  await run('PRAGMA foreign_keys = ON');
  await run('PRAGMA journal_mode = WAL');

  // Tenants (revistas clientes)
  await run(`CREATE TABLE IF NOT EXISTS tenants (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    nome TEXT NOT NULL,
    slug TEXT UNIQUE NOT NULL,
    plano TEXT NOT NULL DEFAULT 'starter',
    ativo INTEGER NOT NULL DEFAULT 1,
    logo_url TEXT,
    cor_primaria TEXT DEFAULT '#0E263B',
    max_manuscritos INTEGER DEFAULT 30,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Usuários
  await run(`CREATE TABLE IF NOT EXISTS usuarios (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    nome TEXT NOT NULL,
    email TEXT NOT NULL,
    senha_hash TEXT NOT NULL,
    perfil TEXT NOT NULL DEFAULT 'Editor',
    ativo INTEGER NOT NULL DEFAULT 1,
    tentativas INTEGER NOT NULL DEFAULT 0,
    ultimo_acesso DATETIME,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    UNIQUE(email, tenant_id)
  )`);

  // Workflow de status
  await run(`CREATE TABLE IF NOT EXISTS status_workflow (
    id INTEGER PRIMARY KEY,
    nome TEXT NOT NULL UNIQUE,
    descricao TEXT,
    cor TEXT DEFAULT '#6B7280'
  )`);

  await run(`CREATE TABLE IF NOT EXISTS transicoes_permitidas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    status_origem INTEGER NOT NULL,
    status_destino INTEGER NOT NULL
  )`);

  // Manuscritos
  await run(`CREATE TABLE IF NOT EXISTS manuscritos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    numero_interno TEXT,
    titulo TEXT NOT NULL,
    tipo_artigo TEXT,
    autor_correspondente TEXT,
    crm_autor TEXT,
    email_autor TEXT,
    instituicao TEXT,
    numero_registro_ensaio TEXT,
    doi TEXT,
    palavras_chave TEXT,
    area_tematica TEXT,
    status_atual INTEGER DEFAULT 1,
    versao_atual INTEGER DEFAULT 1,
    observacoes TEXT,
    prioridade TEXT DEFAULT 'Normal',
    data_submissao DATETIME DEFAULT CURRENT_TIMESTAMP,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    updated_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Histórico
  await run(`CREATE TABLE IF NOT EXISTS historico_status (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manuscrito_id INTEGER NOT NULL,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    versao_manuscrito INTEGER DEFAULT 1,
    status_anterior INTEGER,
    status_novo INTEGER NOT NULL,
    usuario_id INTEGER,
    data_hora DATETIME DEFAULT CURRENT_TIMESTAMP,
    comentario TEXT,
    tipo_acao TEXT DEFAULT 'status'
  )`);

  // Versões
  await run(`CREATE TABLE IF NOT EXISTS versoes_manuscrito (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manuscrito_id INTEGER NOT NULL,
    numero_versao INTEGER NOT NULL,
    data_ressubmissao DATETIME DEFAULT CURRENT_TIMESTAMP,
    motivo TEXT
  )`);

  // Arquivos
  await run(`CREATE TABLE IF NOT EXISTS arquivos (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manuscrito_id INTEGER NOT NULL,
    versao_manuscrito INTEGER DEFAULT 1,
    nome_arquivo TEXT NOT NULL,
    nome_salvo TEXT NOT NULL,
    tipo TEXT,
    tamanho INTEGER,
    data_upload DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Revisões ortográficas
  await run(`CREATE TABLE IF NOT EXISTS revisoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manuscrito_id INTEGER,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    usuario_id INTEGER,
    modo TEXT NOT NULL DEFAULT 'combo',
    texto_original TEXT NOT NULL,
    texto_corrigido TEXT,
    analise_ia TEXT,
    erros_local INTEGER DEFAULT 0,
    erros_ia INTEGER DEFAULT 0,
    alertas_estilo INTEGER DEFAULT 0,
    pontuacao INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Vancouver
  await run(`CREATE TABLE IF NOT EXISTS vancouver_analises (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manuscrito_id INTEGER,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    usuario_id INTEGER,
    total_refs INTEGER DEFAULT 0,
    erros INTEGER DEFAULT 0,
    avisos INTEGER DEFAULT 0,
    lista_corrigida TEXT,
    parecer_ia TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Traduções
  await run(`CREATE TABLE IF NOT EXISTS traducoes (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manuscrito_id INTEGER,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    usuario_id INTEGER,
    especialidade TEXT,
    texto_original TEXT NOT NULL,
    texto_traduzido TEXT,
    glossario TEXT,
    notas_revisao TEXT,
    qualidade INTEGER,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Pareceristas
  await run(`CREATE TABLE IF NOT EXISTS pareceristas (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    nome TEXT NOT NULL,
    email TEXT NOT NULL,
    especialidade TEXT,
    instituicao TEXT,
    ativo INTEGER DEFAULT 1,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP
  )`);

  // Pareceres
  await run(`CREATE TABLE IF NOT EXISTS pareceres (
    id INTEGER PRIMARY KEY AUTOINCREMENT,
    manuscrito_id INTEGER NOT NULL,
    tenant_id INTEGER NOT NULL DEFAULT 1,
    parecerista_id INTEGER,
    status TEXT DEFAULT 'pendente',
    prazo DATE,
    recomendacao TEXT,
    comentarios TEXT,
    created_at DATETIME DEFAULT CURRENT_TIMESTAMP,
    respondido_em DATETIME
  )`);

  // Seed status
  const sc = await get('SELECT COUNT(*) as c FROM status_workflow');
  if (sc.c === 0) {
    const statusList = [
      [1,'Recebido','Manuscrito cadastrado no sistema','#6B7280'],
      [2,'Em Triagem Editorial','Editor avalia escopo e adequação','#3B82F6'],
      [3,'Devolvido ao Autor','Necessita ajustes antes da avaliação','#EF4444'],
      [4,'Em Revisão por Pares','Aguardando pareceres dos revisores','#8B5CF6'],
      [5,'Aguardando Correções','Autor deve corrigir conforme pareceres','#F59E0B'],
      [6,'Aceito — Versão Final','Aprovado para publicação','#10B981'],
      [7,'Revisão Ortográfica','Correção de linguagem e diagramação','#0EA5E9'],
      [8,'Prova Aprovada','Diagramação aprovada pelo autor','#14B8A6'],
      [9,'Enviado à Gráfica','Em produção gráfica','#6366F1'],
      [10,'Publicado On-line','Disponível com DOI','#059669'],
      [11,'Finalizado','Processo editorial encerrado','#1F2937'],
    ];
    for (const [id,nome,desc,cor] of statusList)
      await run('INSERT OR IGNORE INTO status_workflow (id,nome,descricao,cor) VALUES (?,?,?,?)',[id,nome,desc,cor]);
    const trans = [[1,2],[1,3],[2,3],[2,4],[3,2],[4,5],[4,6],[5,4],[5,6],[6,7],[7,8],[8,9],[9,10],[10,11]];
    for (const [o,d] of trans)
      await run('INSERT INTO transicoes_permitidas (status_origem,status_destino) VALUES (?,?)',[o,d]);
  }

  // Seed tenant
  const tn = await get('SELECT id FROM tenants WHERE slug=?',['demo']);
  if (!tn) {
    await run("INSERT INTO tenants (nome,slug,plano) VALUES ('WM Scientia Demo','demo','professional')");
  }

  // Seed usuarios
  const adminEx = await get("SELECT id FROM usuarios WHERE email='admin@wmscientia.com.br'");
  if (!adminEx) {
    const users = [
      ['Administrador WM','admin@wmscientia.com.br','admin123','Admin'],
      ['Editor WM','editor@wmscientia.com.br','editor123','Editor'],
      ['Consultor WM','consultor@wmscientia.com.br','consultor123','Consultor'],
    ];
    for (const [nome,email,senha,perfil] of users)
      await run('INSERT INTO usuarios (tenant_id,nome,email,senha_hash,perfil) VALUES (1,?,?,?,?)',
        [nome,email,bcrypt.hashSync(senha,10),perfil]);
  }
}

// ── MIDDLEWARE ────────────────────────────────────────────────────────────────
app.use(express.json({ limit: '10mb' }));
app.use(express.urlencoded({ extended: true }));
app.use(session({
  store: new SQLiteStore({ db:'sessions.db', dir: DATA_DIR }),
  secret: process.env.SESSION_SECRET || 'wmscientia-2025-secret',
  resave: false,
  saveUninitialized: false,
  cookie: { maxAge: 10 * 60 * 60 * 1000 }
}));

const storage = multer.diskStorage({
  destination: (req,file,cb) => cb(null, UPLOADS_DIR),
  filename:    (req,file,cb) => cb(null, Date.now()+'-'+Math.round(Math.random()*1e6)+path.extname(file.originalname))
});
const upload = multer({
  storage,
  limits: { fileSize: 50 * 1024 * 1024 },
  fileFilter: (req,file,cb) => cb(null, ['.pdf','.doc','.docx','.jpg','.jpeg','.png','.xlsx'].includes(path.extname(file.originalname).toLowerCase()))
});

// Auth helpers
const auth = (req,res,next) => {
  if (!req.session.userId) return res.status(401).json({ erro: 'Não autenticado' });
  next();
};
const role = (...roles) => (req,res,next) => {
  if (!req.session.userId) return res.status(401).json({ erro: 'Não autenticado' });
  if (!roles.includes(req.session.perfil)) return res.status(403).json({ erro: 'Sem permissão' });
  next();
};

// Helpers
async function genNumero(tenantId) {
  const year = new Date().getFullYear();
  const row  = await get(`SELECT MAX(CAST(SUBSTR(numero_interno,1,3) AS INTEGER)) as m FROM manuscritos WHERE tenant_id=? AND numero_interno LIKE ?`,[tenantId,'%/'+year]);
  return String((row.m||0)+1).padStart(3,'0')+'/'+year;
}
async function transOk(orig,dest) {
  const r = await get('SELECT id FROM transicoes_permitidas WHERE status_origem=? AND status_destino=?',[orig,dest]);
  return !!r;
}
async function logHistorico(manuscritoId, tenantId, statusAnt, statusNovo, userId, comentario, tipo='status') {
  const ms = await get('SELECT versao_atual FROM manuscritos WHERE id=?',[manuscritoId]);
  await run('INSERT INTO historico_status (manuscrito_id,tenant_id,versao_manuscrito,status_anterior,status_novo,usuario_id,comentario,tipo_acao) VALUES (?,?,?,?,?,?,?,?)',
    [manuscritoId,tenantId,ms?.versao_atual||1,statusAnt,statusNovo,userId,comentario,tipo]);
}

// ── PÁGINAS HTML ──────────────────────────────────────────────────────────────
const serveHtml = (file) => (req,res) => {
  const p = fs.existsSync(path.join(__dirname,'public',file))
    ? path.join(__dirname,'public',file)
    : path.join(__dirname,file);
  res.sendFile(p);
};

app.get('/revisao',    role('Admin','Editor'), serveHtml('revisao.html'));
app.get('/vancouver',  role('Admin','Editor'), serveHtml('vancouver.html'));
app.get('/traducao',   role('Admin','Editor'), serveHtml('traducao.html'));
app.get('/pareceristas', role('Admin','Editor'), serveHtml('pareceristas.html'));

// ── AUTH ──────────────────────────────────────────────────────────────────────
app.post('/api/login', async(req,res) => {
  const { email, senha } = req.body;
  const u = await get('SELECT * FROM usuarios WHERE email=? AND tenant_id=1',[email]);
  if (!u || !u.ativo) return res.json({ ok:false, erro:'Usuário não encontrado ou inativo.' });
  if (u.tentativas >= 5) return res.json({ ok:false, erro:'Conta bloqueada. Contate o administrador.' });
  if (!bcrypt.compareSync(senha, u.senha_hash)) {
    await run('UPDATE usuarios SET tentativas=tentativas+1 WHERE id=?',[u.id]);
    return res.json({ ok:false, erro:'Senha incorreta.' });
  }
  await run('UPDATE usuarios SET tentativas=0, ultimo_acesso=CURRENT_TIMESTAMP WHERE id=?',[u.id]);
  req.session.userId   = u.id;
  req.session.perfil   = u.perfil;
  req.session.nome     = u.nome;
  req.session.tenantId = u.tenant_id;
  res.json({ ok:true, perfil:u.perfil, nome:u.nome });
});

app.post('/api/logout', (req,res) => { req.session.destroy(); res.json({ ok:true }); });
app.get('/api/me',       (req,res) => {
  if (!req.session.userId) return res.json({ autenticado:false });
  res.json({ autenticado:true, perfil:req.session.perfil, nome:req.session.nome, id:req.session.userId });
});

// ── DASHBOARD ─────────────────────────────────────────────────────────────────
app.get('/api/dashboard', auth, async(req,res) => {
  const tid = req.session.tenantId || 1;
  const [total, em_revisao, atrasados, aceitos_mes, publicados] = await Promise.all([
    get('SELECT COUNT(*) as c FROM manuscritos WHERE tenant_id=?',[tid]),
    get('SELECT COUNT(*) as c FROM manuscritos WHERE tenant_id=? AND status_atual IN (4,5)',[tid]),
    get(`SELECT COUNT(*) as c FROM manuscritos m WHERE tenant_id=? AND status_atual NOT IN (11) AND (SELECT JULIANDAY('now')-JULIANDAY(MAX(h.data_hora)) FROM historico_status h WHERE h.manuscrito_id=m.id)>30`,[tid]),
    get(`SELECT COUNT(*) as c FROM manuscritos WHERE tenant_id=? AND status_atual=6 AND strftime('%Y-%m',data_submissao)=strftime('%Y-%m','now')`,[tid]),
    get('SELECT COUNT(*) as c FROM manuscritos WHERE tenant_id=? AND status_atual=10',[tid]),
  ]);
  res.json({ total:total.c, em_revisao:em_revisao.c, atrasados:atrasados.c, aceitos_mes:aceitos_mes.c, publicados:publicados.c });
});

// ── MANUSCRITOS ───────────────────────────────────────────────────────────────
app.get('/api/manuscritos', auth, async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { status, tipo, autor, titulo, de, ate, prioridade } = req.query;
  let sql = `SELECT m.*, s.nome as status_nome, s.cor as status_cor
             FROM manuscritos m
             LEFT JOIN status_workflow s ON m.status_atual=s.id
             WHERE m.tenant_id=?`, p = [tid];
  if (status)    { sql+=' AND m.status_atual=?';            p.push(status); }
  if (tipo)      { sql+=' AND m.tipo_artigo=?';             p.push(tipo); }
  if (autor)     { sql+=' AND m.autor_correspondente LIKE ?'; p.push('%'+autor+'%'); }
  if (titulo)    { sql+=' AND m.titulo LIKE ?';             p.push('%'+titulo+'%'); }
  if (de)        { sql+=' AND DATE(m.data_submissao)>=?';   p.push(de); }
  if (ate)       { sql+=' AND DATE(m.data_submissao)<=?';   p.push(ate); }
  if (prioridade){ sql+=' AND m.prioridade=?';              p.push(prioridade); }
  sql += ' ORDER BY m.updated_at DESC';
  res.json(await all(sql, p));
});

app.get('/api/manuscritos/:id', auth, async(req,res) => {
  const tid = req.session.tenantId || 1;
  const m = await get(`SELECT m.*,s.nome as status_nome,s.cor as status_cor
    FROM manuscritos m LEFT JOIN status_workflow s ON m.status_atual=s.id
    WHERE m.id=? AND m.tenant_id=?`,[req.params.id,tid]);
  if (!m) return res.status(404).json({ erro:'Não encontrado' });
  res.json(m);
});

app.post('/api/manuscritos', role('Admin','Editor'), upload.array('arquivos',20), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { titulo,tipo_artigo,autor_correspondente,crm_autor,email_autor,instituicao,numero_registro_ensaio,observacoes,palavras_chave,area_tematica,prioridade } = req.body;
  if (!titulo||!tipo_artigo||!autor_correspondente||!email_autor) return res.status(400).json({ erro:'Campos obrigatórios faltando.' });
  const nr = await genNumero(tid);
  const r  = await run(`INSERT INTO manuscritos (tenant_id,numero_interno,titulo,tipo_artigo,autor_correspondente,crm_autor,email_autor,instituicao,numero_registro_ensaio,observacoes,palavras_chave,area_tematica,prioridade,status_atual) VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,1)`,
    [tid,nr,titulo,tipo_artigo,autor_correspondente,crm_autor||null,email_autor,instituicao||null,numero_registro_ensaio||null,observacoes||null,palavras_chave||null,area_tematica||null,prioridade||'Normal']);
  const mid = r.lastID;
  await logHistorico(mid,tid,null,1,req.session.userId,'Manuscrito registrado no sistema.');
  if (req.files) for (const f of req.files)
    await run('INSERT INTO arquivos (manuscrito_id,versao_manuscrito,nome_arquivo,nome_salvo,tipo,tamanho) VALUES (?,1,?,?,?,?)',[mid,f.originalname,f.filename,'Manuscrito',f.size]);
  res.json({ ok:true, id:mid, numero_interno:nr });
});

app.put('/api/manuscritos/:id', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const m   = await get('SELECT * FROM manuscritos WHERE id=? AND tenant_id=?',[req.params.id,tid]);
  if (!m) return res.status(404).json({ erro:'Não encontrado' });
  const { titulo,tipo_artigo,autor_correspondente,crm_autor,email_autor,instituicao,numero_registro_ensaio,doi,observacoes,palavras_chave,area_tematica,prioridade } = req.body;
  await run(`UPDATE manuscritos SET titulo=?,tipo_artigo=?,autor_correspondente=?,crm_autor=?,email_autor=?,instituicao=?,numero_registro_ensaio=?,doi=?,observacoes=?,palavras_chave=?,area_tematica=?,prioridade=?,updated_at=CURRENT_TIMESTAMP WHERE id=?`,
    [titulo||m.titulo,tipo_artigo||m.tipo_artigo,autor_correspondente||m.autor_correspondente,crm_autor||m.crm_autor,email_autor||m.email_autor,instituicao||m.instituicao,numero_registro_ensaio||m.numero_registro_ensaio,doi||m.doi,observacoes||m.observacoes,palavras_chave||m.palavras_chave,area_tematica||m.area_tematica,prioridade||m.prioridade,m.id]);
  res.json({ ok:true });
});

app.post('/api/manuscritos/:id/status', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const m   = await get('SELECT * FROM manuscritos WHERE id=? AND tenant_id=?',[req.params.id,tid]);
  if (!m) return res.status(404).json({ erro:'Não encontrado' });
  const ns  = parseInt(req.body.status_novo);
  const com = req.body.comentario || '';
  if (!ns || !await transOk(m.status_atual,ns)) return res.status(400).json({ erro:'Transição não permitida.' });
  if (ns===10 && !m.doi && !req.body.doi) return res.status(400).json({ erro:'DOI obrigatório para publicar on-line.' });
  if (ns===10 && req.body.doi) await run('UPDATE manuscritos SET doi=? WHERE id=?',[req.body.doi,m.id]);
  let nv = m.versao_atual;
  if (m.status_atual===3 && ns===2) {
    nv = m.versao_atual + 1;
    await run('UPDATE manuscritos SET versao_atual=? WHERE id=?',[nv,m.id]);
    await run('INSERT INTO versoes_manuscrito (manuscrito_id,numero_versao,motivo) VALUES (?,?,?)',[m.id,nv,com||'Ressubmissão.']);
  }
  await run('UPDATE manuscritos SET status_atual=?,updated_at=CURRENT_TIMESTAMP WHERE id=?',[ns,m.id]);
  await logHistorico(m.id,tid,m.status_atual,ns,req.session.userId,com);
  res.json({ ok:true });
});

app.get('/api/manuscritos/:id/historico', auth, async(req,res) => {
  res.json(await all(`SELECT h.*,u.nome as usuario_nome,sa.nome as status_anterior_nome,sn.nome as status_novo_nome
    FROM historico_status h
    LEFT JOIN usuarios u ON h.usuario_id=u.id
    LEFT JOIN status_workflow sa ON h.status_anterior=sa.id
    LEFT JOIN status_workflow sn ON h.status_novo=sn.id
    WHERE h.manuscrito_id=? ORDER BY h.data_hora DESC`,[req.params.id]));
});

app.get('/api/manuscritos/:id/versoes',  auth, async(req,res) => res.json(await all('SELECT * FROM versoes_manuscrito WHERE manuscrito_id=? ORDER BY numero_versao DESC',[req.params.id])));
app.get('/api/manuscritos/:id/arquivos', auth, async(req,res) => res.json(await all('SELECT * FROM arquivos WHERE manuscrito_id=? ORDER BY data_upload DESC',[req.params.id])));

app.post('/api/manuscritos/:id/arquivos', role('Admin','Editor'), upload.array('arquivos',20), async(req,res) => {
  const m = await get('SELECT * FROM manuscritos WHERE id=?',[req.params.id]);
  if (!m||!req.files?.length) return res.status(400).json({ erro:'Erro no upload.' });
  for (const f of req.files)
    await run('INSERT INTO arquivos (manuscrito_id,versao_manuscrito,nome_arquivo,nome_salvo,tipo,tamanho) VALUES (?,?,?,?,?,?)',[m.id,m.versao_atual,f.originalname,f.filename,'Anexo',f.size]);
  res.json({ ok:true, count:req.files.length });
});

app.get('/api/arquivos/:id/download', auth, async(req,res) => {
  const a = await get('SELECT * FROM arquivos WHERE id=?',[req.params.id]);
  if (!a) return res.status(404).json({ erro:'Não encontrado' });
  const fp = path.join(UPLOADS_DIR, a.nome_salvo);
  if (!fs.existsSync(fp)) return res.status(404).json({ erro:'Arquivo não encontrado no servidor' });
  res.download(fp, a.nome_arquivo);
});

// ── USUÁRIOS ──────────────────────────────────────────────────────────────────
app.get('/api/usuarios', role('Admin'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  res.json(await all('SELECT id,nome,email,perfil,ativo,tentativas,ultimo_acesso,created_at FROM usuarios WHERE tenant_id=? ORDER BY nome',[tid]));
});
app.post('/api/usuarios', role('Admin'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { nome,email,senha,perfil,ativo } = req.body;
  if (!nome||!email||!senha||senha.length<6) return res.status(400).json({ erro:'Dados inválidos.' });
  if (await get('SELECT id FROM usuarios WHERE email=? AND tenant_id=?',[email,tid])) return res.status(400).json({ erro:'E-mail já cadastrado.' });
  const r = await run('INSERT INTO usuarios (tenant_id,nome,email,senha_hash,perfil,ativo) VALUES (?,?,?,?,?,?)',
    [tid,nome,email,bcrypt.hashSync(senha,10),perfil||'Editor',ativo!==false?1:0]);
  res.json({ ok:true, id:r.lastID });
});
app.put('/api/usuarios/:id', role('Admin'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const u   = await get('SELECT * FROM usuarios WHERE id=? AND tenant_id=?',[req.params.id,tid]);
  if (!u) return res.status(404).json({ erro:'Não encontrado' });
  const { nome,email,senha,perfil,ativo } = req.body;
  const hash = senha&&senha.length>=6 ? bcrypt.hashSync(senha,10) : u.senha_hash;
  await run('UPDATE usuarios SET nome=?,email=?,senha_hash=?,perfil=?,ativo=?,tentativas=0 WHERE id=?',
    [nome||u.nome,email||u.email,hash,perfil||u.perfil,ativo!==undefined?(ativo?1:0):u.ativo,u.id]);
  res.json({ ok:true });
});

// ── HISTÓRICO GLOBAL ──────────────────────────────────────────────────────────
app.get('/api/historico', auth, async(req,res) => {
  const tid = req.session.tenantId || 1;
  res.json(await all(`SELECT h.*,m.numero_interno,m.titulo,u.nome as usuario_nome,sa.nome as status_anterior_nome,sn.nome as status_novo_nome
    FROM historico_status h
    LEFT JOIN manuscritos m ON h.manuscrito_id=m.id
    LEFT JOIN usuarios u ON h.usuario_id=u.id
    LEFT JOIN status_workflow sa ON h.status_anterior=sa.id
    LEFT JOIN status_workflow sn ON h.status_novo=sn.id
    WHERE h.tenant_id=? ORDER BY h.data_hora DESC LIMIT 300`,[tid]));
});

app.get('/api/status',        auth, async(req,res) => res.json(await all('SELECT * FROM status_workflow ORDER BY id')));
app.get('/api/transicoes/:s', auth, async(req,res) => res.json(await all('SELECT t.status_destino as id,s.nome,s.cor FROM transicoes_permitidas t LEFT JOIN status_workflow s ON t.status_destino=s.id WHERE t.status_origem=?',[req.params.s])));

// ── RELATÓRIOS ────────────────────────────────────────────────────────────────
app.get('/api/relatorios/:tipo', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  let headers=[], rows=[];
  if (['todos','revisao','atrasados'].includes(req.params.tipo)) {
    let sql = `SELECT m.*,s.nome as status_nome FROM manuscritos m LEFT JOIN status_workflow s ON m.status_atual=s.id WHERE m.tenant_id=?`;
    const p = [tid];
    if (req.params.tipo==='revisao') sql+=' AND m.status_atual IN (4,5)';
    if (req.params.tipo==='atrasados') sql+=` AND m.status_atual!=11 AND (SELECT JULIANDAY('now')-JULIANDAY(MAX(h.data_hora)) FROM historico_status h WHERE h.manuscrito_id=m.id)>30`;
    const ms = await all(sql,p);
    headers = ['Nº Interno','Título','Tipo','Autor','E-mail','Instituição','Área','Prioridade','Status','Data Submissão','Versão','DOI'];
    rows    = ms.map(m=>[m.numero_interno,m.titulo,m.tipo_artigo,m.autor_correspondente,m.email_autor,m.instituicao||'',m.area_tematica||'',m.prioridade||'',m.status_nome,m.data_submissao,m.versao_atual,m.doi||'']);
  } else {
    const hs = await all(`SELECT h.*,m.numero_interno,u.nome as un,sa.nome as de,sn.nome as para FROM historico_status h LEFT JOIN manuscritos m ON h.manuscrito_id=m.id LEFT JOIN usuarios u ON h.usuario_id=u.id LEFT JOIN status_workflow sa ON h.status_anterior=sa.id LEFT JOIN status_workflow sn ON h.status_novo=sn.id WHERE h.tenant_id=? ORDER BY h.data_hora DESC`,[tid]);
    headers = ['Nº Interno','De','Para','Usuário','Data/Hora','Tipo','Comentário'];
    rows    = hs.map(h=>[h.numero_interno||'',h.de||'—',h.para,h.un||'?',h.data_hora,h.tipo_acao||'status',h.comentario||'']);
  }
  const csv = [headers,...rows].map(r=>r.map(c=>'"'+String(c||'').replace(/"/g,'""')+'"').join(',')).join('\n');
  res.setHeader('Content-Type','text/csv;charset=utf-8');
  res.setHeader('Content-Disposition',`attachment;filename="wmscientia_${req.params.tipo}_${new Date().toISOString().slice(0,10)}.csv"`);
  res.send('\uFEFF'+csv);
});

// ── MÓDULOS AI ────────────────────────────────────────────────────────────────
app.get('/api/revisao/manuscritos', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  res.json({ ok:true, data: await all('SELECT id,numero_interno,titulo,tipo_artigo,autor_correspondente,status_atual FROM manuscritos WHERE tenant_id=? ORDER BY updated_at DESC LIMIT 100',[tid]) });
});

app.post('/api/revisao/salvar', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { manuscrito_id,modo,texto_original,texto_corrigido,analise_ia,erros_local,erros_ia,alertas_estilo,pontuacao } = req.body;
  if (!modo||!texto_original) return res.status(400).json({ ok:false, error:'Campos obrigatórios ausentes.' });
  const r = await run('INSERT INTO revisoes (manuscrito_id,tenant_id,usuario_id,modo,texto_original,texto_corrigido,analise_ia,erros_local,erros_ia,alertas_estilo,pontuacao) VALUES (?,?,?,?,?,?,?,?,?,?,?)',
    [manuscrito_id||null,tid,req.session.userId,modo,texto_original,texto_corrigido||null,analise_ia||null,erros_local||0,erros_ia||0,alertas_estilo||0,pontuacao||null]);
  if (manuscrito_id) {
    const modoLabel = { local:'Revisão Local', ia:'Revisão por IA', combo:'Revisão Combinada' };
    await logHistorico(manuscrito_id,tid,null,null,req.session.userId,
      `✏️ ${modoLabel[modo]||modo} — ${(erros_local||0)+(erros_ia||0)} erro(s). Pontuação: ${pontuacao||'—'}%`,'revisao');
  }
  res.json({ ok:true, id:r.lastID });
});

app.post('/api/vancouver/salvar', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { manuscrito_id,total_refs,erros,avisos,lista_corrigida,parecer_ia } = req.body;
  const r = await run('INSERT INTO vancouver_analises (manuscrito_id,tenant_id,usuario_id,total_refs,erros,avisos,lista_corrigida,parecer_ia) VALUES (?,?,?,?,?,?,?,?)',
    [manuscrito_id||null,tid,req.session.userId,total_refs||0,erros||0,avisos||0,lista_corrigida||null,parecer_ia||null]);
  if (manuscrito_id)
    await logHistorico(manuscrito_id,tid,null,null,req.session.userId,
      `📚 Vancouver — ${total_refs} refs, ${erros} erro(s), ${avisos} aviso(s).`,'vancouver');
  res.json({ ok:true, id:r.lastID });
});

app.post('/api/traducao/salvar', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { manuscrito_id,especialidade,texto_original,texto_traduzido,glossario,notas_revisao,qualidade } = req.body;
  if (!texto_original) return res.status(400).json({ ok:false, error:'Texto obrigatório.' });
  const r = await run('INSERT INTO traducoes (manuscrito_id,tenant_id,usuario_id,especialidade,texto_original,texto_traduzido,glossario,notas_revisao,qualidade) VALUES (?,?,?,?,?,?,?,?,?)',
    [manuscrito_id||null,tid,req.session.userId,especialidade||null,texto_original,texto_traduzido||null,glossario||null,notas_revisao||null,qualidade||null]);
  if (manuscrito_id)
    await logHistorico(manuscrito_id,tid,null,null,req.session.userId,
      `🌐 Tradução PT→EN — ${especialidade||'Geral'}. Qualidade: ${qualidade||'—'}%`,'traducao');
  res.json({ ok:true, id:r.lastID });
});

// ── PARECERISTAS ──────────────────────────────────────────────────────────────
app.get('/api/pareceristas', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  res.json(await all('SELECT * FROM pareceristas WHERE tenant_id=? AND ativo=1 ORDER BY nome',[tid]));
});
app.post('/api/pareceristas', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { nome,email,especialidade,instituicao } = req.body;
  if (!nome||!email) return res.status(400).json({ erro:'Nome e e-mail obrigatórios.' });
  const r = await run('INSERT INTO pareceristas (tenant_id,nome,email,especialidade,instituicao) VALUES (?,?,?,?,?)',
    [tid,nome,email,especialidade||null,instituicao||null]);
  res.json({ ok:true, id:r.lastID });
});
app.put('/api/pareceristas/:id', role('Admin','Editor'), async(req,res) => {
  const { nome,email,especialidade,instituicao,ativo } = req.body;
  await run('UPDATE pareceristas SET nome=?,email=?,especialidade=?,instituicao=?,ativo=? WHERE id=?',
    [nome,email,especialidade||null,instituicao||null,ativo!==undefined?(ativo?1:0):1,req.params.id]);
  res.json({ ok:true });
});

app.get('/api/pareceres/:manuscrito_id', auth, async(req,res) => {
  res.json(await all(`SELECT p.*,pr.nome as parecerista_nome,pr.email as parecerista_email
    FROM pareceres p LEFT JOIN pareceristas pr ON p.parecerista_id=pr.id
    WHERE p.manuscrito_id=? ORDER BY p.created_at DESC`,[req.params.manuscrito_id]));
});
app.post('/api/pareceres', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const { manuscrito_id,parecerista_id,prazo } = req.body;
  if (!manuscrito_id||!parecerista_id) return res.status(400).json({ erro:'Manuscrito e parecerista obrigatórios.' });
  const r = await run('INSERT INTO pareceres (manuscrito_id,tenant_id,parecerista_id,prazo) VALUES (?,?,?,?)',
    [manuscrito_id,tid,parecerista_id,prazo||null]);
  await logHistorico(manuscrito_id,tid,null,null,req.session.userId,'👥 Parecer solicitado.','parecer');
  res.json({ ok:true, id:r.lastID });
});
app.put('/api/pareceres/:id', role('Admin','Editor'), async(req,res) => {
  const { status,recomendacao,comentarios } = req.body;
  await run('UPDATE pareceres SET status=?,recomendacao=?,comentarios=?,respondido_em=CURRENT_TIMESTAMP WHERE id=?',
    [status||'pendente',recomendacao||null,comentarios||null,req.params.id]);
  res.json({ ok:true });
});

// ── ANALYTICS ─────────────────────────────────────────────────────────────────
app.get('/api/analytics', role('Admin','Editor'), async(req,res) => {
  const tid = req.session.tenantId || 1;
  const [porStatus, porTipo, porMes, tempoMedio] = await Promise.all([
    all('SELECT s.nome, s.cor, COUNT(*) as total FROM manuscritos m LEFT JOIN status_workflow s ON m.status_atual=s.id WHERE m.tenant_id=? GROUP BY m.status_atual ORDER BY m.status_atual',[tid]),
    all("SELECT tipo_artigo, COUNT(*) as total FROM manuscritos WHERE tenant_id=? AND tipo_artigo IS NOT NULL GROUP BY tipo_artigo ORDER BY total DESC LIMIT 8",[tid]),
    all("SELECT strftime('%Y-%m',data_submissao) as mes, COUNT(*) as total FROM manuscritos WHERE tenant_id=? GROUP BY mes ORDER BY mes DESC LIMIT 12",[tid]),
    get("SELECT AVG(dias) as media FROM (SELECT m.id, CAST(JULIANDAY('now')-JULIANDAY(m.data_submissao) AS INTEGER) as dias FROM manuscritos m WHERE m.tenant_id=? AND m.status_atual NOT IN (11))",[tid]),
  ]);
  res.json({ porStatus, porTipo, porMes, tempoMedio: Math.round(tempoMedio?.media||0) });
});

// ── WILDCARD ──────────────────────────────────────────────────────────────────
app.get('*', (req,res) => {
  const p = fs.existsSync(path.join(__dirname,'public','index.html'))
    ? path.join(__dirname,'public','index.html')
    : path.join(__dirname,'index.html');
  res.sendFile(p);
});

// ── START ─────────────────────────────────────────────────────────────────────
initDB().then(() => {
  app.listen(PORT, () => console.log(`WM Scientia rodando na porta ${PORT}`));
}).catch(err => { console.error('Erro fatal:', err); process.exit(1); });
