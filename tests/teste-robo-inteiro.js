/**
 * O que se perdia, se repetia ou derrubava o processo — com o robô inteiro
 * ligado a um WhatsApp, um RH e uma IA de mentira (ver apoio/robo.js).
 */
import { createHash } from 'node:crypto'
import { mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { ligarRobo, conversaPronta, ate, espera } from './apoio/robo.js'

let falhas = 0
function ok(nome, condicao) {
  if (condicao) console.log(`ok  ${nome}`)
  else { falhas++; console.log(`FALHOU ${nome}`) }
}
const A = '5511900000011', B = '5511900000012', C = '5511900000013', D = '5511900000014', E = '5511900000015'

const r = await ligarRobo({
  sessoes: Object.fromEntries([A, B, C, D, E].map(n => [n, conversaPronta(n)])),
  env: { REENVIO_RH_MS: '1500', TESTE_FALHAR_ABERTURA: '2' },
  preparar(pasta) {
    // Uma ficha de B que ficou para trás, com a cidade errada.
    const dir = join(pasta, 'dados', 'candidaturas-pendentes')
    mkdirSync(dir, { recursive: true })
    const nome = createHash('sha256').update(B).digest('hex').slice(0, 16)
    writeFileSync(join(dir, `${nome}.json`), JSON.stringify({
      whatsapp: B, dados: { whatsapp: B, nomeCompleto: 'Fulano de Teste', cidade: 'VELHA' }, primeiraVez: true, em: Date.now(),
    }))
  },
})
const para = (n) => r.enviadas.filter(e => e.jid.startsWith(n)).map(e => e.texto)

// ── A primeira conexão falhou duas vezes, e o robô insistiu ───────────────
ok('falhou ao abrir: tenta de novo até conectar', r.abriu === 1 && r.saiu === null)

// ── Ficha velha não passa por cima da nova ────────────────────────────────
// A pessoa escreveu antes de o relógio reenviar a guardada.
{
  let soltar
  const portao = new Promise(ok => { soltar = ok })
  let primeira = true
  r.rh.candidatura = async () => {
    if (primeira) { primeira = false; await portao }
    return [200, { ok: true, id: 'c', protocolo: 'P' }]
  }
  r.chega(B, { texto: 'moro no centro' })
  await ate(() => r.fichas().some(f => f.whatsapp === B))
  await espera(1800)                                // o relógio passa com a nova ainda subindo
  soltar()
  await espera(1800)
  const deB = r.fichas().filter(f => f.whatsapp === B)
  ok('a ficha velha não é mandada depois da nova', deB.length >= 1 && !deB.slice(1).some(f => f.cidade === 'VELHA'))
}

// ── RH fora do ar na hora do documento ────────────────────────────────────
{
  const meus = () => r.documentos().filter(d => d.whatsapp === A)
  r.rh.documento = () => [503, {}]
  r.chega(A, { foto: true })
  await ate(() => para(A).length === 1)
  ok('a pessoa ouve que o documento chegou', /recebi/.test(para(A)[0] ?? ''))
  await ate(() => meus().length >= 3, 6000)
  ok('RH fora do ar: o documento é tentado de novo sozinho', meus().length >= 2)
  r.rh.documento = () => [200, { ok: true }]
  const n = meus().length
  await ate(() => meus().length > n, 4000)
  await espera(1800)
  ok('  e, recebido, não vai de novo', meus().length === n + 1)

  r.rh.documento = () => [415, { error: 'tipo não aceito' }]
  const m = meus().length
  r.chega(A, { foto: true })
  await ate(() => meus().length > m)
  await espera(1800)
  ok('arquivo que o RH recusa de vez não fica voltando', meus().length === m + 1)
  r.rh.documento = () => [200, { ok: true }]
}

// ── Mensagem que chegou sem abrir, e depois de verdade ────────────────────
{
  r.manda({ tipo: 'chegou', msg: { key: { id: 'cripto-1', fromMe: false, remoteJid: `${C}@s.whatsapp.net` }, messageTimestamp: Math.floor(Date.now() / 1000) } })
  await espera(100)
  ok('o aviso vazio não recebe resposta', para(C).length === 0)
  r.chega(C, { texto: 'moro no centro', id: 'cripto-1' })
  await ate(() => para(C).length === 1)
  ok('a mensagem de verdade, com o mesmo id, é atendida', para(C).length === 1)
}

// ── A resposta que não saiu pode sair na próxima ──────────────────────────
{
  r.manda({ tipo: 'falharEnvio', valor: true })
  r.chega(D, { texto: 'moro no centro' })
  await ate(() => r.log.includes('não consegui enviar'))
  r.manda({ tipo: 'falharEnvio', valor: false })
  r.chega(D, { texto: 'ta me ouvindo' })
  await ate(() => para(D).length === 1, 4000)
  ok('a mesma frase, que não tinha saído, sai na tentativa seguinte', para(D).length === 1)
}

// ── Queda e reconexão ─────────────────────────────────────────────────────
{
  r.chega(E, { texto: 'moro no centro', id: 'repetida-1' })
  await ate(() => para(E).length === 1)
  const abertas = r.abriu
  r.manda({ tipo: 'falharAbertura', vezes: 2 })
  r.manda({ tipo: 'caiu' })
  await ate(() => r.saiu !== null || r.abriu > abertas, 6000)
  ok('reconexão que falha não derruba o processo', r.saiu === null)
  ok('  e o robô volta a conectar', r.abriu === abertas + 1)
  if (r.saiu === null) {
    r.ia = { resposta: 'outra frase' }
    r.chega(E, { texto: 'moro no centro', id: 'repetida-1', como: 'append' })
    await espera(800)
    ok('  a mensagem reentregue ao reconectar não é atendida de novo', para(E).length === 1)
  }
}

// ── Funcionário escreve e não tem ninguém atendendo ───────────────────────
if (r.saiu === null) {
  const F = '5511900000021', G = '5511900000022', H = '5511900000023'
  const alertas = (n) => r.na('/api/integracao/alerta').filter(a => a.whatsapp === n)
  r.rh.quem = () => ({ tipo: 'funcionario', primeiroNome: 'FULANO', funcao: 'Pedreiro', obra: 'Obra Teste' })
  r.chega(F, { texto: 'oi, queria falar com o dono' })
  await ate(() => para(F).length === 1, 20000) // frase longa: a pausa de "digitando" é maior
  ok('funcionário ouve o aviso de recado', /mensagem automática/.test(para(F)[0] ?? '') && /gestor da obra/.test(para(F)[0] ?? ''))
  ok('  e o RH é avisado', await ate(() => alertas(F).length === 1))
  r.chega(F, { texto: 'a betoneira da obra quebrou' })
  ok('  o recado que vem depois também vai ao RH', await ate(() => alertas(F).some(a => /betoneira/.test(a.trecho))))
  r.chega(F, { texto: 'alguém responde?' })
  await espera(600)
  const avisos = r.log.split('aviso de recado').length - 1
  ok('  o aviso não se repete, nem o alerta', para(F).length === 1 && avisos === 1 && alertas(F).length === 2)

  r.chega(G, { texto: 'não recebi meu pagamento' })
  await ate(() => para(G).length === 1, 20000)
  ok('funcionário cobrando: ouve o mesmo aviso, sem falar de dinheiro', para(G).length === 1 && !/pagamento|dinheiro|receb/i.test(para(G)[0]))
  ok('  e o alerta diz que é cobrança', await ate(() => alertas(G).some(a => /cobrança/.test(a.motivo))))

  r.rh.quem = () => ({ tipo: 'desconhecido' })
  r.chega(H, { texto: 'não recebi meu pagamento' })
  await ate(() => alertas(H).length === 1)
  await espera(300)
  ok('quem não é do cadastro e cobra: continua sem resposta', para(H).length === 0)
}

// ── Candidato insistindo, e ligando ───────────────────────────────────────
if (r.saiu === null) {
  const I = '5511900000031', J = '5511900000032', K = '5511900000033'
  const alertas = (n) => r.na('/api/integracao/alerta').filter(a => a.whatsapp === n)
  const liga = (de, id, status) => r.manda({ tipo: 'ligacao', call: { id, chatId: `${de}@s.whatsapp.net`, from: `${de}@s.whatsapp.net`, status } })
  r.chega(I, { texto: 'cadê a ligação' })
  liga(J, 'l1', 'timeout')
  liga(K, 'l2', 'accept'); liga(K, 'l2', 'terminate')
  await ate(() => para(I).length === 1 && para(J).length === 1, 40000)
  ok('insistindo na ligação: explica que é eletrônico e que depende da análise', /eletrônico/.test(para(I)[0] ?? '') && /se der tudo certo/.test(para(I)[0] ?? ''))
  ok('  e o RH fica sabendo', await ate(() => alertas(I).length === 1))
  ok('ligou e ninguém atendeu: explica por escrito', /eletrônico/.test(para(J)[0] ?? ''))
  ok('ligação atendida por alguém: não manda nada', para(K).length === 0)
}

// ── Pedido malformado numa rota ───────────────────────────────────────────
if (r.saiu === null) {
  const posta = (corpo) => fetch(`${r.url}/simular`, {
    method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(corpo), signal: AbortSignal.timeout(5000),
  }).then(x => x.status).catch(() => 0)
  ok('estado que não é objeto: recusado', await posta({ estado: 'texto', mensagem: 'oi' }) === 422)
  ok('mensagem que não é texto: recusada', await posta({ estado: { modo: 'ia' }, mensagem: { a: 1 } }) === 422)
  ok('estado com o miolo errado: 500, e não queda', await posta({ estado: { modo: 'ia', historico: 5 }, mensagem: 'oi' }) === 500)
  await espera(200)
  ok('  o processo segue de pé', r.saiu === null)
}

if (falhas) console.log(r.log.slice(-4000))
await r.desligar()
console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
process.exit(falhas ? 1 : 0)
