/**
 * A porta do webhook (src/porta-webhook.js).
 *
 * Com CONNECTOR=baileys — o de produção — o POST /webhook aceitava qualquer
 * corpo no formato da Meta ou da Z-API, e sem WEBHOOK_SEGREDO não pedia
 * nada: uma mensagem forjada "do dono" respondia pergunta de comprovante e
 * mandava "cancelar tudo". E o GET de verificação, sem CLOUD_VERIFY_TOKEN,
 * passava para qualquer um (undefined === undefined).
 */
import { readFileSync } from 'node:fs'
import { webhookAceito, desafioDaVerificacao, iguais } from '../src/porta-webhook.js'

let falhas = 0
function ok(desc, cond) {
  console.log(`${cond ? 'ok ' : 'FALHOU'} ${desc}`)
  if (!cond) falhas++
}

// ── POST /webhook ─────────────────────────────────────────────────────────
ok('baileys: o webhook não existe, nem sem segredo', !webhookAceito({ conector: 'baileys', segredo: '', recebido: undefined }))
ok('baileys: nem com o segredo certo', !webhookAceito({ conector: 'baileys', segredo: 's3gr3do', recebido: 's3gr3do' }))
ok('conector desconhecido: recusado', !webhookAceito({ conector: 'outro', segredo: '', recebido: undefined }))
ok('cloud com segredo certo: aceito', webhookAceito({ conector: 'cloud', segredo: 's3gr3do', recebido: 's3gr3do' }))
ok('cloud com segredo errado: recusado', !webhookAceito({ conector: 'cloud', segredo: 's3gr3do', recebido: 's3gr3dx' }))
ok('cloud sem o segredo no caminho: recusado', !webhookAceito({ conector: 'cloud', segredo: 's3gr3do', recebido: undefined }))
ok('zapi com segredo certo: aceito', webhookAceito({ conector: 'zapi', segredo: 'abc', recebido: 'abc' }))
ok('cloud sem segredo configurado: como antes (o arranque avisa)', webhookAceito({ conector: 'cloud', segredo: '', recebido: undefined }))
ok('none (modo de teste): como antes', webhookAceito({ conector: undefined, segredo: '', recebido: undefined }))

// ── GET /webhook (verificação da Meta) ────────────────────────────────────
const q = (o) => ({ 'hub.mode': 'subscribe', 'hub.challenge': '12345', ...o })
ok('sem CLOUD_VERIFY_TOKEN, sem token na URL: NÃO passa', desafioDaVerificacao({ verify: undefined, query: q({}) }) === null)
ok('sem CLOUD_VERIFY_TOKEN, token vazio na URL: NÃO passa', desafioDaVerificacao({ verify: '', query: q({ 'hub.verify_token': '' }) }) === null)
ok('token certo: devolve o desafio', desafioDaVerificacao({ verify: 'v', query: q({ 'hub.verify_token': 'v' }) }) === '12345')
ok('token errado: null', desafioDaVerificacao({ verify: 'v', query: q({ 'hub.verify_token': 'x' }) }) === null)
ok('modo que não é subscribe: null', desafioDaVerificacao({ verify: 'v', query: q({ 'hub.mode': 'x', 'hub.verify_token': 'v' }) }) === null)
ok('desafio que não é texto (?hub.challenge[]=): null', desafioDaVerificacao({ verify: 'v', query: q({ 'hub.verify_token': 'v', 'hub.challenge': ['<b>'] }) }) === null)

// ── A comparação ──────────────────────────────────────────────────────────
ok('iguais: mesmo texto', iguais('abc', 'abc'))
ok('iguais: tamanhos diferentes não quebram', !iguais('abcd', 'abc'))
ok('iguais: esperado vazio nunca casa', !iguais('', ''))
ok('iguais: não-texto nunca casa', !iguais(undefined, 'abc') && !iguais(['abc'], 'abc'))

// ── O server.js usa a porta (e não a regra antiga) ────────────────────────
{
  const fonte = readFileSync(new URL('../src/server.js', import.meta.url), 'utf8')
  ok('POST /webhook passa por webhookAceito', /webhookAceito\(/.test(fonte))
  ok('GET /webhook passa por desafioDaVerificacao', /desafioDaVerificacao\(/.test(fonte))
  ok('e a comparação antiga sumiu', !/req\.query\['hub\.verify_token'\] === verify/.test(fonte))
}

console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
process.exit(falhas ? 1 : 0)
