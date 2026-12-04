/**
 * Quem passa pela porta do webhook (`/webhook`).
 *
 * Fica fora do server.js para poder ser testado sem subir o servidor — subir
 * o servidor com CONNECTOR=baileys conectaria o WhatsApp.
 *
 * O webhook é a entrada dos conectores que RECEBEM por webhook: a Cloud API
 * oficial e a Z-API. Com o Baileys (o caso de produção) quem procura as
 * mensagens é o próprio robô, e a rota não tem para que existir. Mas ela
 * existia, e aceitava qualquer corpo no formato da Meta ou da Z-API: com a
 * porta alcançável e sem WEBHOOK_SEGREDO (o .env levado do PC no passo 3A do
 * COLOCAR-NO-AR não tem), qualquer um forjava uma mensagem "do dono" — que
 * responde pergunta de comprovante, confirma valor e manda "cancelar tudo" —
 * ou criava candidatura em nome de qualquer número.
 */
import { timingSafeEqual, createHash } from 'node:crypto'

/** Os conectores que recebem por webhook. `none` é o modo de teste: segue aceitando, para testar com curl. */
const CONECTORES_DE_WEBHOOK = new Set(['cloud', 'zapi', 'none'])

/**
 * Comparação que não entrega, pelo tempo de resposta, quantos caracteres
 * acertaram. Os dois lados viram um hash de tamanho fixo antes, porque
 * `timingSafeEqual` exige o mesmo tamanho.
 */
export function iguais(recebido, esperado) {
  if (typeof recebido !== 'string' || typeof esperado !== 'string' || !esperado) return false
  const a = createHash('sha256').update(recebido).digest()
  const b = createHash('sha256').update(esperado).digest()
  return timingSafeEqual(a, b)
}

/**
 * Esta chamada ao POST /webhook pode seguir?
 *
 * `segredo` é o WEBHOOK_SEGREDO; `recebido`, o que veio no caminho
 * (/webhook/<segredo>). Sem segredo configurado vale como antes — o aviso do
 * arranque continua dizendo que falta.
 */
export function webhookAceito({ conector, segredo, recebido }) {
  if (!CONECTORES_DE_WEBHOOK.has(String(conector || 'none'))) return false
  if (!segredo) return true
  return iguais(recebido, segredo)
}

/**
 * A verificação do webhook da Meta (GET /webhook): devolve o `hub.challenge`
 * a ecoar, ou null.
 *
 * Sem CLOUD_VERIFY_TOKEN configurado, `undefined === undefined` fazia
 * qualquer GET sem `hub.verify_token` passar — e o desafio voltava como
 * HTML, ecoando o que viesse na URL.
 */
export function desafioDaVerificacao({ verify, query }) {
  if (query?.['hub.mode'] !== 'subscribe') return null
  if (!iguais(query?.['hub.verify_token'], verify)) return null
  const desafio = query?.['hub.challenge']
  return typeof desafio === 'string' ? desafio : null
}
