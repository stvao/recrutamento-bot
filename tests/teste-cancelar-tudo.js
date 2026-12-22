/**
 * "Cancelar tudo" enquanto o robô ainda lê a foto, e o que vai para o log.
 *
 * A leitura leva até ~100 s. Quem escrevia "cancelar tudo" nesse meio tempo
 * tinha o arquivo apagado debaixo dela, e o robô terminava com um erro; e o que
 * já estava sendo lançado ficava nos dois lugares, na caixa E no financeiro.
 */
import { createServer } from 'node:http'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const PASTA = mkdtempSync(join(tmpdir(), 'teste-cancelar-'))
Object.assign(process.env, {
  GASTOS_PENDENTES_DIR: PASTA, GASTOS_MEMORIA: join(PASTA, 'memoria.json'),
  GEMINI_API_KEY: 'chave-de-teste', GASTOS_GEMINI_API_KEY: '', GASTOS_IA_FRASE: 'off',
  GASTOS_AUTORIZADOS: '*', GASTOS_GRUPOS: '123@g.us', OBRAS_API_TOKEN: 'token-de-teste',
  GASTOS_ESPERA_DESCRICAO_MS: '150', IA_VISAO_PRAZO_MS: '400', RH_API_URL: '',
})

let falhas = 0
function ok(desc, cond) {
  console.log(`${cond ? 'ok ' : 'FALHOU'} ${desc}`)
  if (!cond) falhas++
}
const espera = (ms) => new Promise(r => setTimeout(r, ms))
async function ate(cond, ms = 4000) {
  const fim = Date.now() + ms
  while (Date.now() < fim && !cond()) await espera(10)
  return cond()
}

/** Segura a leitura da foto, a caixa ou o lançamento até o teste soltar. */
const portoes = { leitura: null, caixa: null, lancar: null }
const fechar = (qual) => { let abrir; const p = new Promise(r => { abrir = r }); portoes[qual] = p; return () => { portoes[qual] = null; abrir() } }
let corpoTravado = false
const urls = []
const srv = createServer((req, res) => {
  req.resume()
  req.on('end', async () => {
    const json = (s, o) => { res.writeHead(s, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(o)) }
    if (req.url.startsWith('/visao')) {
      urls.push('/visao')
      if (corpoTravado) { res.writeHead(200, { 'Content-Type': 'application/json' }); res.write('{"candidates":'); return }
      await portoes.leitura
      return json(200, { candidates: [{ content: { parts: [{ text: JSON.stringify({
        valor: 90, estabelecimento: 'FORNECEDOR SECRETO LTDA', documento: '998877', confianca: 'alta', tipoDocumento: 'cupom', pagamentoComprovado: true,
      }) }] } }] })
    }
    urls.push(req.url.split('/').pop().split('?')[0])
    if (req.url.endsWith('/obras')) return json(200, { obras: ['OBRA ALFA'], detalhes: [{ nome: 'OBRA ALFA', endereco: 'Rua Um 1, Cidade Teste - SP' }] })
    if (req.url.endsWith('/lancar')) { await portoes.lancar; return json(201, { ok: true, id: 'g1', obra: 'OBRA ALFA', mensagem: 'Lançado.' }) }
    if (req.url.endsWith('/receber')) { await portoes.caixa; return json(201, { ok: true, id: 'c1', mensagem: 'Comprovante recebido.' }) }
    json(404, {})
  })
})
await new Promise(r => srv.listen(0, '127.0.0.1', r))
const casa = `http://127.0.0.1:${srv.address().port}`
process.env.OBRAS_API_URL = casa
process.env.IA_VISAO_ENDPOINT = `${casa}/visao`

let log = ''
for (const nivel of ['log', 'warn', 'error']) {
  const original = console[nivel]
  console[nivel] = (...a) => { const t = a.join(' '); if (/^(ok |FALHOU|\n)/.test(t)) original(t); else log += `${t}\n` }
}

const { tratar, _limparPendentes } = await import('../src/comprovantes/index.js')
const pendentes = await import('../src/comprovantes/pendentes.js')
const memoria = await import('../src/comprovantes/memoria.js')

let n = 0
function pessoa(de) {
  _limparPendentes(); memoria._limpar(); urls.length = 0
  const base = { canal: 'whatsapp', de, telefoneConhecido: true, chat: '123@g.us', chatNome: 'G', ehGrupo: true, enviarResposta: async () => ({ id: `r${++n}` }) }
  return {
    foto: (texto) => tratar({ ...base, texto, arquivo: Buffer.from(`foto ${++n}`), nomeArquivo: 'c.jpg', tipo: 'image/jpeg', idMensagem: `f${n}`, enviadoEm: Date.now() }),
    diz: (texto) => tratar({ ...base, texto, arquivo: null, idMensagem: `t${++n}`, enviadoEm: Date.now() }),
  }
}
const quantos = (rota) => urls.filter(u => u === rota).length
const DE = '5511900000021'

// ── Durante a leitura da foto ─────────────────────────────────────────────
{
  const p = pessoa(DE)
  const soltar = fechar('leitura')
  const foto = p.foto('alfa cimento 90,00 caixa da empresa')
  await ate(() => quantos('/visao') === 1)
  const r = await p.diz('cancelar tudo')
  ok('diz que ainda está lendo, e não que já mandou', /lendo/i.test(r ?? '') && !/Mandei/.test(r ?? ''))
  ok('  e nada foi para a caixa ainda', quantos('receber') === 0)
  soltar()
  const fim = await foto
  ok('acabou a leitura: vai para a caixa', quantos('receber') === 1 && /📥/.test(fim ?? ''))
  ok('  e NÃO é lançado', quantos('lancar') === 0)
  ok('  e sai da espera', pendentes.doRemetente(DE).length === 0)
}
{
  const p = pessoa(DE)
  const soltar = fechar('leitura')
  const foto = p.foto('cimento 90,00')                       // faltaria a obra: viraria pergunta
  await ate(() => quantos('/visao') === 1)
  await p.diz('cancelar tudo')
  soltar(); await foto
  ok('o que viraria pergunta também vai para a caixa', quantos('receber') === 1 && pendentes.doRemetente(DE).length === 0)
}

// ── Já estava sendo lançado ───────────────────────────────────────────────
{
  const p = pessoa(DE)
  const soltar = fechar('lancar')
  const foto = p.foto('alfa cimento 90,00 caixa da empresa')
  await ate(() => quantos('lancar') === 1)
  const r = await p.diz('cancelar tudo')
  ok('no meio do lançamento: diz que já estava sendo lançado', /já estava sendo lançado/.test(r ?? ''))
  soltar()
  ok('  e a confirmação sai normalmente', /✅/.test(await foto ?? ''))
  ok('  sem uma segunda cópia na caixa', quantos('receber') === 0 && quantos('lancar') === 1)
}

// ── Esperando a legenda ───────────────────────────────────────────────────
{
  const p = pessoa(DE)
  const f1 = p.foto(null), f2 = p.foto(null)
  await ate(() => pendentes.doRemetente(DE).length === 2)
  const soltar = fechar('caixa')
  const cancelou = p.diz('cancelar tudo')
  await espera(300)                                           // o prazo da legenda estoura com a caixa ocupada
  soltar()
  const r = await cancelou
  ok('os que esperavam a legenda vão uma vez cada', /Mandei os 2/.test(r ?? '') && quantos('receber') === 2)
  ok('  sem começar a ler nenhum', quantos('/visao') === 0 && quantos('lancar') === 0)
  const soltas = await Promise.race([Promise.all([f1, f2]).then(() => true), espera(300).then(() => false)])
  ok('  e o atendimento das fotos não fica pendurado', soltas)
}

// ── Falha ao processar a legenda ──────────────────────────────────────────
{
  const p = pessoa(DE)
  const foto = p.foto(null)
  await ate(() => pendentes.doRemetente(DE).length === 1)
  pendentes.doRemetente(DE)[0].simulados = 5                  // faz o processamento lançar exceção
  await p.diz('alfa cimento 90,00').catch(() => null)
  const solta = await Promise.race([foto.then(() => true), espera(400).then(() => false)])
  ok('a legenda falhou: o atendimento da foto é solto do mesmo jeito', solta)
}

// ── A leitura que trava no meio da resposta ───────────────────────────────
{
  const p = pessoa(DE)
  corpoTravado = true
  const fim = await Promise.race([p.foto('alfa cimento 90,00 caixa da empresa'), espera(6000).then(() => 'travou')])
  corpoTravado = false
  ok('leitura travada no corpo: o prazo vale, e o gasto segue', fim !== 'travou' && quantos('lancar') === 1)
}

// ── O log ─────────────────────────────────────────────────────────────────
ok('o log diz o que aconteceu', /LANÇADO/.test(log) && /leitura da imagem: .*campos: valor/.test(log))
ok('  sem telefone inteiro', !log.includes(DE))
ok('  sem o conteúdo do comprovante', !/SECRETO|998877/.test(log))

if (falhas) process.stdout.write(log.slice(-3000))
srv.closeAllConnections?.(); srv.close()
_limparPendentes()
rmSync(PASTA, { recursive: true, force: true })
console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
process.exit(falhas ? 1 : 0)
