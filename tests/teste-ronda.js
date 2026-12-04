/**
 * A ronda dos comprovantes: uma passada por vez, e um comprovante ruim não
 * trava os outros.
 *
 * A ronda roda num setInterval. Quando uma passada demora mais que o
 * intervalo (o sistema de obras lento, a leitura da IA de um órfão), a
 * seguinte começava por cima: as duas viam o mesmo comprovante vencido e as
 * duas o mandavam para a caixa — dois "⏰ Faz 1 dia…" no grupo e o envio em
 * dobro. Era isso que fazia o teste-confirmar-valor falhar de vez em quando
 * na suíte inteira ("caixa: ok" três vezes).
 */
import { createServer } from 'node:http'
import { mkdtempSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PASTA = mkdtempSync(join(tmpdir(), 'teste-ronda-'))
process.env.GASTOS_PENDENTES_DIR = PASTA
process.env.GASTOS_MEMORIA = join(PASTA, 'memoria-gastos.json')
process.env.GASTOS_AUTORIZADOS = '*'
process.env.GASTOS_GRUPOS = '123@g.us'
process.env.OBRAS_API_TOKEN = 'token-de-teste'
process.env.GASTOS_IA_FRASE = 'off'
process.env.GASTOS_ESPERA_DESCRICAO_MS = '30'
delete process.env.GEMINI_API_KEY
delete process.env.GASTOS_GEMINI_API_KEY

let falhas = 0
function ok(desc, cond) {
  console.log(`${cond ? 'ok ' : 'FALHOU'} ${desc}`)
  if (!cond) falhas++
}

const chamadas = []
/** Quanto a caixa demora para responder — o "sistema de obras lento". */
let demoraDaCaixa = 0
const srv = createServer((req, res) => {
  let corpo = ''
  req.on('data', c => { corpo += c })
  req.on('end', async () => {
    const json = (status, obj) => { res.writeHead(status, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(obj)) }
    chamadas.push({ url: req.url, corpo })
    if (req.url.endsWith('/comprovantes/obras')) return json(200, { obras: ['EE/ETEC AGUIA DE ZETA'] })
    if (req.url.includes('/comprovantes/lancados')) return json(200, { lancados: [] })
    if (req.url.endsWith('/comprovantes/receber')) {
      await new Promise(r => setTimeout(r, demoraDaCaixa))
      return json(201, { ok: true, id: 'c1', mensagem: 'Comprovante recebido.', pendentes: 1 })
    }
    json(404, {})
  })
})
await new Promise(r => srv.listen(0, '127.0.0.1', r))
process.env.OBRAS_API_URL = `http://127.0.0.1:${srv.address().port}`

const { _rodarRonda } = await import('../src/comprovantes/ronda.js')
const { tratar } = await import('../src/comprovantes/index.js')
const pendentes = await import('../src/comprovantes/pendentes.js')

const caixa = () => chamadas.filter(c => c.url.endsWith('/receber'))
const HORA = 60 * 60 * 1000

function vencido(de, ditos, extra = {}) {
  const p = pendentes.guardar({
    chat: '123@g.us', de, arquivo: Buffer.from(`foto de ${de}`), nomeArquivo: 'c.jpg', tipo: 'image/jpeg',
    descricao: 'cimento', respostas: [], idMensagem: `m-${de}`,
    enviadoEm: Date.now() - 30 * HORA, criadoEm: Date.now() - 30 * HORA,
    jaPerguntou: true, perguntadoEm: Date.now() - 30 * HORA, ultimaPergunta: 'De qual *obra*?',
    dados: { obra: null, valor: 80 },
    ...extra,
  })
  p.enviar = async (t) => { ditos.push(t); return { id: `bot-${ditos.length}` } }
  return p
}

// ── 1. Duas passadas ao mesmo tempo: o vencido vai UMA vez para a caixa ──
{
  const ditos = []
  vencido('5511900000701', ditos)
  demoraDaCaixa = 150
  await Promise.all([_rodarRonda(), _rodarRonda()])
  ok('passadas sobrepostas mandam o vencido UMA vez para a caixa', caixa().length === 1)
  ok('e avisam UMA vez no grupo', ditos.filter(t => /^⏰/.test(t)).length === 1)
  ok('e ele sai da espera', pendentes.quantos() === 0)
}

// ── 2. Terminada uma passada, a próxima roda normalmente ────────────────
{
  chamadas.length = 0
  const ditos = []
  vencido('5511900000702', ditos)
  demoraDaCaixa = 0
  await _rodarRonda()
  ok('a passada seguinte não fica travada', caixa().length === 1 && ditos.some(t => /^⏰/.test(t)))
}

/*
  Um comprovante cujo tratamento LANÇA uma exceção. O gatilho aqui é
  artificial (data de envio inválida faz `diaDoEnvio` lançar RangeError),
  mas o que se confere vale para qualquer exceção no caminho: ela não pode
  derrubar o processo nem travar o resto.
*/
const QUEBRADO = { enviadoEm: Number.NaN }

// ── 3. Um órfão que quebra não trava a ronda dos outros ─────────────────
{
  chamadas.length = 0
  const ditos = []
  vencido('5511900000703', [], { ...QUEBRADO, perguntadoEm: null, jaPerguntou: false, esperandoLegendaAte: 0 })
  vencido('5511900000704', ditos)
  let lancou = null
  try { await _rodarRonda() } catch (e) { lancou = e }
  ok('a ronda não lança por causa de um comprovante ruim', lancou === null)
  ok('e o vencido de outra pessoa vai para a caixa assim mesmo', caixa().length === 1 && ditos.some(t => /^⏰/.test(t)))
  for (const p of pendentes.todos()) pendentes.remover(p.id)
}

// ── 4. Foto sem legenda que quebra: não derruba o processo ──────────────
{
  const soltas = []
  const anotar = (e) => soltas.push(e)
  process.on('unhandledRejection', anotar)
  const ditos = []
  const r = await Promise.race([
    tratar({
      chat: '123@g.us', chatNome: 'Comprovantes', ehGrupo: true, de: '5511900000705',
      arquivo: Buffer.from('foto sem legenda'), nomeArquivo: 'c.jpg', tipo: 'image/jpeg', texto: null,
      idMensagem: 'm-sem-legenda', ...QUEBRADO,
      enviarResposta: async (t) => { ditos.push(t); return { id: 'x' } },
    }),
    new Promise(ok => setTimeout(() => ok('pendurado'), 1000)),
  ])
  await new Promise(ok => setTimeout(ok, 20))
  process.off('unhandledRejection', anotar)
  ok('a exceção não vira rejeição solta (que derruba o Node)', soltas.length === 0)
  ok('quem esperava a resposta recebe nada, em vez de ficar pendurado', r === null)
  ok('e a ficha fica no disco para a ronda', pendentes.todos().some(p => p.idMensagem === 'm-sem-legenda'))
}

for (const p of pendentes.todos()) pendentes.remover(p.id)
srv.close()
console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
// Sai um instante depois: no Windows, process.exit no mesmo tique em que a
// última conexão do fetch fecha derruba o Node com um assert do libuv
// (código 127), mesmo com tudo passando.
process.exitCode = falhas ? 1 : 0
setTimeout(() => process.exit(), 50)
