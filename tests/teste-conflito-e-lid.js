/**
 * O que vai ao RH, com tudo ligado: telefone E lid, e o conflito de ficha.
 *
 * `conflito: true` quer dizer que o CPF ou o nome é de uma ficha de OUTRO
 * WhatsApp: o RH não trocou nada e avisou a equipe. O robô não pode tratar
 * como erro, nem repetir a cada mensagem, nem mandar documento ou PIX.
 */
import { ligarRobo, conversaPronta, ate, espera } from './apoio/robo.js'

let falhas = 0
function ok(nome, condicao) {
  if (condicao) console.log(`ok  ${nome}`)
  else { falhas++; console.log(`FALHOU ${nome}`) }
}
const A = '5511900000001', B = '5511900000002', C = '5511900000003', D = '5511900000004'
const LID = '100000000000001'

const r = await ligarRobo({
  sessoes: { [A]: conversaPronta(A), [B]: conversaPronta(B), [C]: conversaPronta(C), [D]: conversaPronta(D) },
  env: { REENVIO_RH_MS: '200' },
})

// ── Os dois endereços ─────────────────────────────────────────────────────
r.chega(A, { texto: 'moro no centro', lid: LID })
await ate(() => r.enviadas.length === 1)
ok('a ficha vai com o telefone', r.fichas()[0]?.whatsapp === A)
ok('  e com o lid, só em dígitos', r.fichas()[0]?.lid === LID)
ok('  no nível de cima do corpo, não dentro da conversa', !/"lid"/.test(r.fichas()[0]?.dadosBrutos ?? ''))
r.chega(A, { foto: true })
await ate(() => r.documentos().length === 1)
ok('o documento leva os dois, mesmo quando a mensagem da foto não traz o lid',
  r.documentos()[0]?.whatsapp === A && r.documentos()[0]?.lid === LID)
r.chega(B, { texto: 'moro no centro' })
await ate(() => r.fichas().some(f => f.whatsapp === B))
ok('sem saber o lid, vai nulo (o RH de antes aceita)', r.fichas().find(f => f.whatsapp === B)?.lid === null)

// ── Conflito ──────────────────────────────────────────────────────────────
r.rh.candidatura = () => [200, { ok: true, id: 'outra', protocolo: 'P9', atualizada: false, conflito: true }]
const doC = () => r.fichas().filter(f => f.whatsapp === C)
const respostasC = () => r.enviadas.filter(e => e.jid.startsWith(C))
const docsAntes = r.documentos().length
r.chega(C, { texto: 'moro no centro' })
await ate(() => respostasC().length === 1)
ok('conflito: a conversa segue com a resposta normal', respostasC()[0]?.texto === 'certo')
ok('  e a ficha foi mandada uma vez', doC().length === 1)
r.ia = { resposta: 'entendi' }
r.chega(C, { texto: 'to esperando' })
await ate(() => respostasC().length === 2)
await espera(500)                                   // duas voltas do reenvio
ok('  outra mensagem sem dado novo não repete o envio', doC().length === 1)
ok('  nem o relógio de reenvio', doC().length === 1)

r.chega(C, { foto: true })
await ate(() => respostasC().length === 3)
await espera(500)
ok('  documento não vai para a ficha do conflito', r.documentos().length === docsAntes)
ok('  o RH é avisado de que chegou um', r.na('/api/integracao/alerta').filter(a => a.whatsapp === C).length === 1)
r.chega(C, { foto: true })
await espera(700)
ok('  uma vez só', r.na('/api/integracao/alerta').filter(a => a.whatsapp === C).length === 1)
r.chega(C, { texto: 'minha chave pix é 111.444.777-35' })
await espera(700)
ok('  e nenhuma chave PIX é gravada', !r.pedidos.some(p => p.metodo === 'POST' && p.rota.endsWith('/pendencias')))

// O RH resolveu, e a pessoa informou algo novo: a ficha entra, e os documentos com ela.
r.rh.candidatura = () => [201, { ok: true, id: 'c3', protocolo: 'P3' }]
const antes = doC().length
r.ia = { resposta: 'anotado', cidadeMora: 'Tupã' }
r.chega(C, { texto: 'moro em Tupã' })
await ate(() => r.documentos().filter(d => d.whatsapp === C).length === 2)
ok('dado novo: tenta de novo', doC().length === antes + 1)
ok('  e, registrada, os documentos guardados vão junto', r.documentos().filter(d => d.whatsapp === C).length === 2)

// ── Conflito descoberto no reenvio ────────────────────────────────────────
r.rh.candidatura = () => [503, {}]
r.ia = { resposta: 'certo' }
const doD = () => r.fichas().filter(f => f.whatsapp === D)
r.chega(D, { texto: 'moro no centro' })
await ate(() => doD().length >= 2)
ok('RH fora do ar: a ficha é reenviada sozinha', doD().length >= 2)
r.rh.candidatura = () => [200, { ok: true, id: 'outra', atualizada: false, conflito: true }]
await espera(600)
const parou = doD().length
await espera(700)
ok('  e, dando conflito, sai da fila em vez de repetir', doD().length === parou)

ok('o processo segue de pé', r.saiu === null)
ok('nenhum telefone inteiro no log', ![A, B, C, D, LID].some(t => r.log.includes(t)))
if (falhas) console.log(r.log.slice(-3000))
await r.desligar()
console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
process.exit(falhas ? 1 : 0)
