/**
 * A fila de arquivos da central de atendimento (src/atendimento-rh.js).
 *
 * Dois defeitos, os dois quando o RH demora a responder (deploy, build):
 *
 *  - a fila cheia tirava da frente o arquivo que estava SUBINDO; ao terminar,
 *    a subida removia "o primeiro da fila" — que já era o seguinte, e esse
 *    sumia sem ter ido ao RH nem com nem sem arquivo;
 *  - o teto era só de quantidade (30). Trinta vídeos de 16 MB em base64 são
 *    ~640 MB, num servidor de 911 MB dividido com o RH.
 */
import { createServer } from 'node:http'

process.env.ATENDIMENTO_FILA_MIDIA_MB = '1'

let falhas = 0
function ok(desc, cond) {
  console.log(`${cond ? 'ok ' : 'FALHOU'} ${desc}`)
  if (!cond) falhas++
}

/** waId → recebida com arquivo? (o RH de mentira anota tudo o que chega) */
const recebidas = new Map()
/** Enquanto fechada, o RH segura as mensagens COM arquivo sem responder. */
let abrir
let portao = new Promise(r => { abrir = r })
const srv = createServer((req, res) => {
  let corpo = ''
  req.on('data', c => { corpo += c })
  req.on('end', async () => {
    const { mensagens = [] } = JSON.parse(corpo || '{}')
    if (mensagens.some(m => m.midia)) await portao
    for (const m of mensagens) recebidas.set(m.waId, recebidas.get(m.waId) || Boolean(m.midia))
    res.writeHead(200, { 'Content-Type': 'application/json' })
    res.end('{"ok":true}')
  })
})
await new Promise(r => srv.listen(0, '127.0.0.1', r))
process.env.RH_API_URL = `http://127.0.0.1:${srv.address().port}`
process.env.RH_API_TOKEN = 'token-de-teste'

const rh = await import('../src/atendimento-rh.js')
const espera = (ms) => new Promise(r => setTimeout(r, ms))
const midia = (kb) => ({ base64: 'A'.repeat(kb * 1024), mime: 'image/jpeg', nome: null, ptt: false })
const evento = (waId) => ({ chave: '5511900000000@s.whatsapp.net', autor: 'pessoa', tipo: 'imagem', texto: null, waId })

// ── 1. Fila cheia com um arquivo subindo: nenhum some ────────────────────
{
  rh.repassarComMidia(evento('w1'), midia(1))          // começa a subir e fica preso no RH
  await espera(30)
  for (let i = 2; i <= 31; i++) rh.repassarComMidia(evento(`w${i}`), midia(1))  // passa de 30
  await espera(30)
  abrir()
  for (let i = 0; i < 100 && recebidas.size < 31; i++) await espera(30)
  const faltam = Array.from({ length: 31 }, (_, i) => `w${i + 1}`).filter(w => !recebidas.has(w))
  ok('todas as 31 mensagens chegam ao RH (com ou sem arquivo)', faltam.length === 0)
  ok('a que estava subindo chega COM o arquivo', recebidas.get('w1') === true)
}

// ── 2. Teto em bytes ─────────────────────────────────────────────────────
{
  recebidas.clear()
  portao = new Promise(r => { abrir = r })
  rh.repassarComMidia(evento('g1'), midia(300))         // sobe e fica preso
  await espera(30)
  for (let i = 2; i <= 6; i++) rh.repassarComMidia(evento(`g${i}`), midia(300))
  const s = rh.situacao()
  ok('com 1 MB de teto, a fila não guarda 6 × 300 KB', s.midiaNaFila <= 3)
  abrir()
  for (let i = 0; i < 100 && recebidas.size < 6; i++) await espera(30)
  ok('os que não couberam vão sem o arquivo, mas vão', ['g1', 'g2', 'g3', 'g4', 'g5', 'g6'].every(w => recebidas.has(w)))
  ok('o mais novo é o que sobe com arquivo', recebidas.get('g6') === true)
}

srv.close()
console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
process.exitCode = falhas ? 1 : 0
setTimeout(() => process.exit(), 50)
