/**
 * O Baileys de mentira: troca '@whiskeysockets/baileys' dentro do robô de
 * teste. Nada aqui toca na rede; quem manda e quem ouve é o teste, por IPC.
 */
import { register } from 'node:module'
import { EventEmitter } from 'node:events'
import { Readable } from 'node:stream'

let sock = null
let falharEnvio = false
let falharAbertura = Number(process.env.TESTE_FALHAR_ABERTURA || 0)
let n = 0

globalThis.__baileysFalso = {
  DisconnectReason: { loggedOut: 401 },
  useMultiFileAuthState: async () => {
    if (falharAbertura > 0) { falharAbertura--; throw new Error('disco ocupado (teste)') }
    return { state: {}, saveCreds() {} }
  },
  fetchLatestBaileysVersion: async () => ({ version: [2, 0, 0] }),
  downloadMediaMessage: async () => Readable.from([Buffer.from('arquivo de teste')]),
  default() {
    sock = {
      ev: new EventEmitter(),
      user: { id: '5500900000000:1@s.whatsapp.net' },
      groupFetchAllParticipating: async () => ({}),
      presenceSubscribe: async () => {},
      sendPresenceUpdate: async () => {},
      async sendMessage(jid, conteudo) {
        if (falharEnvio) throw new Error('sem conexão (teste)')
        process.send({ tipo: 'enviou', jid, texto: conteudo.text ?? null })
        return { key: { id: `robo-${++n}` } }
      },
    }
    process.send({ tipo: 'abriu' })
    const este = sock
    setTimeout(() => este.ev.emit('connection.update', { connection: 'open' }), 10)
    return sock
  },
}

process.on('message', (m) => {
  if (m.tipo === 'chegou') sock.ev.emit('messages.upsert', { messages: [m.msg], type: m.como ?? 'notify' })
  if (m.tipo === 'ligacao') sock.ev.emit('call', [m.call])
  if (m.tipo === 'caiu') sock.ev.emit('connection.update', { connection: 'close', lastDisconnect: { error: { output: { statusCode: 428 } } } })
  if (m.tipo === 'falharEnvio') falharEnvio = m.valor
  if (m.tipo === 'falharAbertura') falharAbertura = m.vezes
})

const FALSO = `const b = globalThis.__baileysFalso
export default b.default
export const { DisconnectReason, useMultiFileAuthState, fetchLatestBaileysVersion, downloadMediaMessage } = b`
const GANCHO = `export async function resolve(nome, contexto, proximo) {
  if (nome === '@whiskeysockets/baileys') return { url: 'data:text/javascript,' + encodeURIComponent(${JSON.stringify(FALSO)}), shortCircuit: true }
  return proximo(nome, contexto)
}`
register(`data:text/javascript,${encodeURIComponent(GANCHO)}`)
