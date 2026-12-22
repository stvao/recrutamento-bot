/**
 * O robô INTEIRO num processo à parte, com WhatsApp, RH e IA de mentira.
 *
 * Serve para provar o que só existe com tudo ligado: o que vai no corpo para o
 * RH, o que se repete, o que se perde e o que derruba o processo. Nada sai de
 * 127.0.0.1, e o ambiente do filho é montado do zero: nenhuma chave de
 * verdade, nenhum .env, nenhum arquivo de dados/.
 */
import { createServer } from 'node:http'
import { fork } from 'node:child_process'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const AQUI = dirname(fileURLToPath(import.meta.url))
export const espera = (ms) => new Promise(r => setTimeout(r, ms))
/** Espera até a condição valer. Devolve se valeu. */
export async function ate(cond, ms = 8000) {
  const fim = Date.now() + ms
  while (Date.now() < fim) { if (cond()) return true; await espera(25) }
  return Boolean(cond())
}

export async function ligarRobo({ sessoes = {}, preparar = () => {}, env = {} } = {}) {
  const pasta = mkdtempSync(join(tmpdir(), 'robo-inteiro-'))
  mkdirSync(join(pasta, 'dados'), { recursive: true })
  const agora = Date.now()
  writeFileSync(join(pasta, 'dados', 'conversas.json'), JSON.stringify({
    versao: 1,
    sessoes: Object.fromEntries(Object.entries(sessoes).map(([de, s]) => [de, { atualizadoEm: agora, iniciadoEm: agora, ...s }])),
  }))
  preparar(pasta)

  const r = {
    pasta, pedidos: [], enviadas: [], log: '', abriu: 0, saiu: null,
    /** O que o RH responde em cada rota: (corpo) => [status, json]. */
    rh: {
      candidatura: () => [201, { ok: true, id: 'c1', protocolo: 'P1' }],
      documento: () => [200, { ok: true }],
    },
    /** O que a IA devolve; os campos vazios não mudam nada na ficha. */
    ia: { resposta: 'certo' },
    lido: { tipo: 'rg', confianca: 'baixa' },
  }
  const daIA = (o) => ({ candidates: [{ content: { parts: [{ text: JSON.stringify(o) }] } }] })
  const srv = createServer((req, res) => {
    let corpo = ''
    req.on('data', c => { corpo += c })
    req.on('end', async () => {
      const rota = req.url.split('?')[0]
      const j = corpo ? JSON.parse(corpo) : {}
      r.pedidos.push({ metodo: req.method, rota, corpo: j })
      let saida = [404, {}]
      if (rota === '/ia') saida = [200, daIA(r.ia)]
      else if (rota === '/ia-documento') saida = [200, daIA(r.lido)]
      else if (rota === '/api/integracao/candidatura') saida = await r.rh.candidatura(j)
      else if (rota === '/api/integracao/candidatura/documento') saida = await r.rh.documento(j)
      else if (rota === '/api/integracao/quem') saida = [200, r.rh.quem?.(j) ?? { tipo: 'desconhecido' }]
      else if (rota === '/api/integracao/alerta') saida = [200, { ok: true }]
      res.writeHead(saida[0], { 'Content-Type': 'application/json' })
      res.end(JSON.stringify(saida[1]))
    })
  })
  await new Promise(ok => srv.listen(0, '127.0.0.1', ok))
  const casa = `http://127.0.0.1:${srv.address().port}`

  // Uma porta livre para o robô.
  const sonda = createServer()
  await new Promise(ok => sonda.listen(0, '127.0.0.1', ok))
  const porta = sonda.address().port
  await new Promise(ok => sonda.close(ok))
  r.url = `http://127.0.0.1:${porta}`

  const base = {}
  for (const k of ['PATH', 'Path', 'SystemRoot', 'TEMP', 'TMP', 'HOME']) if (process.env[k]) base[k] = process.env[k]
  const filho = fork(join(AQUI, '..', '..', 'src', 'server.js'), [], {
    cwd: pasta, silent: true,
    execArgv: ['--import', pathToFileURL(join(AQUI, 'baileys-falso.mjs')).href],
    env: {
      ...base,
      ENV_FILE: join(pasta, 'nao-existe'), PORT: String(porta), CONNECTOR: 'baileys',
      RH_API_URL: casa, RH_API_TOKEN: 'token-de-teste', ATENDIMENTO_RH: 'off', OBSERVAR: 'off', RITMO: 'off',
      GEMINI_API_KEY: 'chave-de-teste', IA_ENDPOINT: `${casa}/ia`, IA_DOCUMENTO_ENDPOINT: `${casa}/ia-documento`,
      ESTADO_ARQUIVO: join(pasta, 'dados', 'conversas.json'),
      BAILEYS_SESSAO: join(pasta, 'sessao'), BAILEYS_ESPERA_MIN: '1', BAILEYS_ESPERA_MAX: '2', BAILEYS_RECONECTAR_MS: '50',
      RAJADA_ESPERA_MS: '20', LEMBRETE_CADASTRO: 'off', REENVIO_RH_MS: '600000',
      ...env,
    },
  })
  for (const s of [filho.stdout, filho.stderr]) s.on('data', d => { r.log += d })
  filho.on('message', (m) => { if (m.tipo === 'enviou') r.enviadas.push(m); if (m.tipo === 'abriu') r.abriu++ })
  filho.on('exit', (codigo) => { r.saiu = codigo ?? 'sinal' })

  let n = 0
  r.manda = (m) => filho.send(m)
  /** Chega uma mensagem do WhatsApp. */
  r.chega = (de, { texto = null, foto = false, id = `m${++n}`, lid = null, como } = {}) => filho.send({
    tipo: 'chegou', como,
    msg: {
      key: { id, fromMe: false, remoteJid: `${de}@s.whatsapp.net`, ...(lid ? { remoteJidAlt: `${lid}@lid` } : {}) },
      messageTimestamp: Math.floor(Date.now() / 1000),
      message: foto ? { imageMessage: { mimetype: 'image/jpeg', fileLength: 16 } } : { conversation: texto },
    },
  })
  r.na = (rota) => r.pedidos.filter(p => p.rota === rota).map(p => p.corpo)
  r.fichas = () => r.na('/api/integracao/candidatura')
  r.documentos = () => r.na('/api/integracao/candidatura/documento')
  r.desligar = async () => {
    if (r.saiu === null) { filho.kill('SIGKILL'); await ate(() => r.saiu !== null, 3000) }
    srv.closeAllConnections?.()
    srv.close()
    rmSync(pasta, { recursive: true, force: true })
  }
  await ate(() => r.saiu !== null || (r.log.includes('ouvindo na porta') && r.abriu > 0), 15000)
  return r
}

/** Uma conversa que já tem o essencial: a próxima mensagem manda a ficha ao RH. */
export const conversaPronta = (de, extra = {}) => ({
  estado: {
    modo: 'ia', whatsapp: de, nome: 'Fulano de Teste', vaga: 'Pedreiro', cidade: 'Bastos',
    historico: [{ de: 'maria', texto: 'oi' }, { de: 'candidato', texto: 'sou o fulano de teste' }], ...extra,
  },
})
