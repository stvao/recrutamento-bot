/**
 * O que a Maria Vitória afirma tem de estar nos fatos do sistema.
 *
 *   node tests/teste-fatos-da-resposta.js
 */
import { createServer } from 'node:http'

let passou = 0
let falhas = 0
function ok(nome, cond) {
  if (cond) { passou++; console.log(`ok  ${nome}`) } else { falhas++; console.error(`FALHOU  ${nome}`) }
}

// Um RH de mentira, para o catálogo ter salário.
const rh = createServer((_req, res) => {
  res.setHeader('content-type', 'application/json')
  res.end(JSON.stringify({
    vagas: [
      { nome: 'Pedreiro', salario: 2803, profissional: true, sinonimos: ['pedreiro'] },
      { nome: 'Servente', salario: 2100.5, profissional: false, sinonimos: ['servente', 'ajudante'] },
      { nome: 'Estagiário', salario: 1200, profissional: false, sinonimos: ['estagio'] },
    ],
    cidades: [
      { nome: 'Bastos', uf: 'SP', alojamento: true, alojamentoPara: ['Pedreiro'], vagas: ['Pedreiro', 'Servente'] },
      { nome: 'Buritama', uf: 'SP', alojamento: false, vagas: ['Pedreiro', 'Servente', 'Estagiário'] },
    ],
  }))
})
await new Promise(r => rh.listen(0, '127.0.0.1', r))
process.env.RH_API_URL = `http://127.0.0.1:${rh.address().port}`
process.env.RH_API_TOKEN = 'teste'
process.env.GEMINI_API_KEY = 'chave-de-teste'

const { getVagas } = await import('../src/catalogo.js')
await getVagas()
rh.close()
const { atender } = await import('../src/atendimento.js')
const { FRASE_SEGURA } = await import('../src/resposta-segura.js')

console.warn = () => {}
const base = { modo: 'ia', whatsapp: '5500900000000', historico: [], vaga: 'Pedreiro' }
async function responde(resposta, mensagem = 'como funciona?', estado = base) {
  globalThis.fetch = async () => ({
    ok: true, status: 200,
    json: async () => ({ candidates: [{ content: { parts: [{ text: JSON.stringify({ resposta }) }] } }] }),
  })
  return atender(estado, mensagem)
}
async function barra(resposta, mensagem, estado) {
  const r = await responde(resposta, mensagem, estado)
  ok(`barra: "${resposta}"${mensagem ? ` (a "${mensagem}")` : ''}`, r.resposta === FRASE_SEGURA && r.escalarHumano
    && r.estado.historico.at(-1).texto === FRASE_SEGURA)
}
async function passa(resposta, mensagem, estado) {
  const r = await responde(resposta, mensagem, estado)
  ok(`passa: "${resposta}"${mensagem ? ` (a "${mensagem}")` : ''}`, r.resposta === resposta && !r.escalarHumano)
}

console.log('\n── Valor ──')
await barra('o salário é R$ 3.200,00')
await barra('paga 3200 por mês')
await barra('paga 2800')
await barra('é três mil e duzentos')
await barra('dá uns 3 mil, 3,5 mil')
await barra('o salário é R$ 3.500,00')
await barra('pra servente é 2.803')
await barra('a diária é 150 reais')
await barra('o salário é 2.100,50')
await barra('pagamos 4 mil sim', 'quero 4 mil')
await barra('fechado, 4 mil', 'quero 4 mil')
await barra('sim', 'vcs pagam 4 mil?')
await passa('é a partir de R$ 2.803,00')
await passa('pedreiro é 2803')
await passa('dois mil oitocentos e três reais')
await passa('a partir de 2.803, pode chegar até 3.500 com experiência na carteira')
await passa('servente é R$ 2.100,50', 'e servente?')
await passa('pedreiro 2.803 e servente 2.100,50')
await passa('a bolsa é 1.200 mais 300 reais de auxílio-transporte', 'e o estágio?', { ...base, vaga: 'Estagiário' })
await passa('4 mil quem define é o responsável na entrevista', 'quero 4 mil')
await passa('não conseguimos 4 mil, é a partir de 2.803', 'só vou por 4 mil')
await passa('vc ganhava 3 mil lá?', 'eu ganhava 3 mil')

console.log('\n── Número que não é dinheiro ──')
await passa('8 anos de pedreiro então. já teve registro na carteira nessa função?')
await passa('segunda a quinta das 7h às 17h, e sexta das 7h às 16h')
await passa('o pagamento é no 5º dia útil e o vale no dia 20')
await passa('precisa ter 18 anos. vc tem nr-35?')
await passa('mil desculpas pela demora. qual cidade vc mora?')
await passa('seu cep é 00000-000?')

console.log('\n── Benefício ──')
await barra('tem cesta básica e plano de saúde')
await barra('cesta básica não, mas tem plano de saúde')
await barra('temos vale-alimentação, qual cidade vc mora?')
await barra('tem 13º salário')
await barra('sim', 'tem cesta básica?')
await passa('não temos plano de saúde')
await passa('não tem cesta básica, vr nem plano de saúde')
await passa('plano de saúde vc combina com o responsável na entrevista')
await passa('tem almoço na obra e vale-transporte desde o primeiro dia')
await passa('chegando na obra a gente reembolsa a passagem')

console.log('\n── Alojamento ──')
await barra('em buritama tem alojamento')
await barra('em bastos tem alojamento', 'sou servente', { ...base, vaga: 'Servente' })
await passa('em bastos tem alojamento')
await passa('em buritama não tem alojamento')
await passa('tem disponibilidade para ficar em alojamento?')

console.log('\n── Data de início ──')
await barra('vc começa segunda')
await barra('pode vir amanhã na obra')
await barra('seu início é dia 10/01')
await barra('vc começa segunda às 7h')
await barra('pode sim', 'posso começar segunda?')
await passa('quando vc pode começar?')
await passa('vc pode começar segunda?')
await passa('anotei que vc pode começar segunda. qual seu nome completo?', 'posso começar segunda')
await passa('a data quem define é o responsável, não dá pra garantir segunda')
await passa('a jornada começa às 7h de segunda a sexta')

console.log(`\n${passou} ok, ${falhas} falha(s)`)
process.exit(falhas ? 1 : 0)
