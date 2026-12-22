/**
 * Arquivos de estado nunca pela metade, e prazos que valem até o fim.
 */
import { createServer } from 'node:http'
import fs, { mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { syncBuiltinESMExports } from 'node:module'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PASTA = mkdtempSync(join(tmpdir(), 'gravacao-'))
Object.assign(process.env, {
  RITMO_ARQUIVO: join(PASTA, 'ritmo.json'), CONFERENCIA_ARQUIVO: join(PASTA, 'conferencia.json'),
  RESUMO_RECRUTAMENTO_ARQUIVO: join(PASTA, 'resumo.json'),
  CANDIDATURAS_PENDENTES_DIR: join(PASTA, 'fichas'), DOCUMENTOS_GUARDADOS_DIR: join(PASTA, 'docs'),
  ESTADO_ARQUIVO: join(PASTA, 'conversas.json'),
  GEMINI_API_KEY: 'chave-de-teste', IA_PRAZO_MS: '300', VAGAS_PRAZO_MS: '300',
  RH_API_TOKEN: 'token-de-teste', RITMO: 'on',
})

let falhas = 0
function ok(nome, condicao) {
  if (condicao) console.log(`ok  ${nome}`)
  else { falhas++; console.log(`FALHOU ${nome}`) }
}
const espera = (ms) => new Promise(r => setTimeout(r, ms))

// Um servidor que manda os cabeçalhos e trava no corpo; e a central de atendimento.
const recebidas = []
let soltarCentral
let portao = null
const srv = createServer((req, res) => {
  let corpo = ''
  req.on('data', c => { corpo += c })
  req.on('end', async () => {
    if (req.url.includes('/atendimento')) {
      const { mensagens } = JSON.parse(corpo)
      await portao
      recebidas.push(...mensagens.map(m => m.waId))
      res.writeHead(200, { 'Content-Type': 'application/json' })
      return res.end('{}')
    }
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.write('{')
  })
})
await new Promise(r => srv.listen(0, '127.0.0.1', r))
const casa = `http://127.0.0.1:${srv.address().port}`
process.env.RH_API_URL = casa
process.env.IA_ENDPOINT = `${casa}/ia`

const ritmo = await import('../src/ritmo.js')
const conferencia = await import('../src/cobranca-conferencia.js')
const resumo = await import('../src/resumo-recrutamento.js')
const fichas = await import('../src/candidaturas-pendentes.js')
const docs = await import('../src/documentos-guardados.js')
const store = await import('../src/store.js')
const { telefoneDe } = await import('../src/endereco.js')
const { enderecoParaRH } = await import('../src/rh-client.js')

const DE = '5511900000031'

// ── A queda no meio da gravação ───────────────────────────────────────────
// O disco enche depois de escrever a metade: o arquivo de antes tem de sobrar.
{
  const casos = [
    ['ritmo', process.env.RITMO_ARQUIVO, () => ritmo.recomecarRampa()],
    ['cobrança do diário', process.env.CONFERENCIA_ARQUIVO, () => conferencia.gravarEstado({ dia: '2026-01-01', enviados: {} })],
    ['resumo do recrutamento', process.env.RESUMO_RECRUTAMENTO_ARQUIVO, () => resumo.marcarEnviado()],
    ['candidatura guardada', null, () => fichas.guardar(DE, { nomeCompleto: 'Fulano de Teste' })],
  ]
  const original = fs.writeFileSync
  for (const [nome, fixo, gravar] of casos) {
    gravar()
    const arquivo = fixo ?? join(PASTA, 'fichas', readdirSync(join(PASTA, 'fichas'))[0])
    const antes = readFileSync(arquivo, 'utf8')
    fs.writeFileSync = (caminho, conteudo, ...r) => {
      original(caminho, String(conteudo).slice(0, 5), ...r)
      throw new Error('disco cheio (teste)')
    }
    syncBuiltinESMExports()
    try { gravar() } catch { /* quem chama decide; o que importa é o arquivo */ }
    fs.writeFileSync = original
    syncBuiltinESMExports()
    ok(`${nome}: gravação interrompida não estraga o arquivo`, readFileSync(arquivo, 'utf8') === antes)
    ok('  e não sobra temporário', !existsSync(`${arquivo}.tmp`))
  }
}

// ── Documento guardado: tentativas e prazo sobrevivem à volta ─────────────
{
  const em = Date.now() - 20 * 3600_000
  docs.guardar(DE, { tipo: 'rg', nome: 'a.jpg', arquivo: Buffer.from('x'), tentativas: 2, em })
  const [d] = docs.retirar(DE)
  ok('as tentativas são lembradas', d?.tentativas === 2)
  ok('o prazo de 24 h conta da chegada, não da última volta', d?.em === em)
  docs.guardar(DE, { tipo: 'rg', arquivo: Buffer.from('x') })
  ok('esperando a ficha não é falha do RH', docs.comFalha().length === 0)
  docs.guardar(DE, { tipo: 'rg', arquivo: Buffer.from('x'), falhou: true })
  ok('o que o RH não recebeu é listado para nova tentativa', docs.comFalha().join() === DE)
}

// ── Telefone e lid ────────────────────────────────────────────────────────
{
  const lid = '100000000000002'
  const comum = await telefoneDe({ key: { remoteJid: `${DE}@s.whatsapp.net`, remoteJidAlt: `${lid}@lid` } })
  ok('telefone conhecido: o lid vem junto', comum.numero === DE && comum.lid === lid)
  const trocado = await telefoneDe({ key: { remoteJid: `${lid}:3@lid`, remoteJidAlt: `${DE}@s.whatsapp.net` } })
  ok('  dos dois jeitos, sem o número do aparelho', trocado.numero === DE && trocado.lid === lid)
  ok('sem lid na mensagem: nulo', (await telefoneDe({ key: { remoteJid: `${DE}@s.whatsapp.net` } })).lid === null)
  store.setEstado(DE, { modo: 'ia' })
  store.anotarLid(DE, `${lid}@lid`)
  ok('o lid fica guardado na conversa', store.lidDe(DE) === lid && store.getEstado(DE)?.modo === 'ia')
  store.anotarJid('conversa-antiga', `${lid}@lid`)
  ok('conversa guardada antes disto: usa o endereço @lid', store.lidDe('conversa-antiga') === lid)
  ok('ao RH vão os dois', JSON.stringify(enderecoParaRH(DE, lid)) === JSON.stringify({ whatsapp: DE, lid }))
  ok('só o lid: não vira telefone', JSON.stringify(enderecoParaRH(lid)) === JSON.stringify({ whatsapp: null, lid }))
}

// ── Prazo que cobre o corpo da resposta ───────────────────────────────────
{
  const comPrazo = (p) => Promise.race([p.then(() => true), espera(4000).then(() => false)])
  const { conversar } = await import('../src/ia.js')
  ok('IA que trava no meio da resposta não prende a conversa', await comPrazo(conversar({ historico: [], fatos: '' })))
  const { getVagas } = await import('../src/catalogo.js')
  ok('lista de vagas que trava também não', await comPrazo(getVagas()))
}

// ── A fila da central ─────────────────────────────────────────────────────
// Cheia, ela apara a frente enquanto um lote sobe; as seguintes não podem ir
// embora junto com o lote.
{
  const central = await import('../src/atendimento-rh.js')
  portao = new Promise(r => { soltarCentral = r })
  const TOTAL = 2050
  for (let i = 1; i <= TOTAL; i++) central.repassar({ chave: 'x@s.whatsapp.net', autor: 'pessoa', tipo: 'texto', texto: 't', waId: i })
  await espera(100)
  soltarCentral()
  for (let i = 0; i < 200 && !recebidas.includes(TOTAL); i++) await espera(25)
  const vistas = new Set(recebidas)
  const faltam = Array.from({ length: 2000 }, (_, i) => TOTAL - i).filter(i => !vistas.has(i))
  ok('as 2000 mais novas chegam todas', faltam.length === 0)
}

srv.closeAllConnections?.(); srv.close()
rmSync(PASTA, { recursive: true, force: true })
console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
process.exit(falhas ? 1 : 0)
