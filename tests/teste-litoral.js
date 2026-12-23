// Praia Grande e Peruíbe (dono, 23/12/2026): pedreiro sem faixa até 3.500,
// meio oficial não anunciado (valor com o gestor) e nada de dizer "CLT".
import { createServer } from 'node:http'

// O quadro como está no RH hoje: meio oficial marcado nas duas cidades.
const RH = {
  vagas: [
    { nome: 'Meio Oficial', salario: 2803, profissional: true, sinonimos: ['meio oficial', 'meia colher'] },
    { nome: 'Servente', salario: 2303, profissional: false, sinonimos: ['servente', 'ajudante'] },
    { nome: 'Pedreiro', salario: 2803, profissional: true, sinonimos: ['pedreiro'] },
    { nome: 'Carpinteiro', salario: 2803, profissional: true, sinonimos: ['carpinteiro'] },
  ],
  cidades: [
    { nome: 'Bastos', uf: 'SP', alojamento: true, vagas: ['Pedreiro', 'Meio Oficial', 'Servente'], alojamentoPara: ['Pedreiro'] },
    { nome: 'Praia Grande', uf: 'SP', alojamento: false, vagas: ['Pedreiro', 'Carpinteiro', 'Meio Oficial', 'Servente'], alojamentoPara: [] },
    { nome: 'Peruíbe', uf: 'SP', alojamento: true, vagas: ['Pedreiro', 'Meio Oficial', 'Servente'], alojamentoPara: ['Pedreiro'] },
  ],
}
const srv = createServer((_req, res) => { res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(RH)) })
await new Promise(r => srv.listen(0, r))
process.env.RH_API_URL = `http://127.0.0.1:${srv.address().port}`
process.env.RH_API_TOKEN = 'teste'

const { tetoDe, soComGestor, vagaAbertaEm, vagaAnunciadaEm, vagasDaCidade, cidadesComVaga, cidadesAtuais, getVagas } = await import('../src/catalogo.js')
const { responderFAQ, responder } = await import('../src/brain.js')
const { montarFatos } = await import('../src/ia.js')
const { proibidoNaConversa } = await import('../src/resposta-segura.js')
await getVagas()

let falhas = 0
const ok = (nome, cond) => { if (cond) console.log('  ok  ', nome); else { falhas++; console.log('  FALHOU', nome) } }
const cidade = (n) => cidadesAtuais().find(c => c.nome === n)

ok('teto: Bastos mantém 3.500', tetoDe('Pedreiro', cidade('Bastos')) === 3500)
ok('teto: Praia Grande não tem', tetoDe('Pedreiro', cidade('Praia Grande')) === null)
ok('teto: Peruíbe não tem (por nome)', tetoDe('Pedreiro', 'Peruíbe') === null)
ok('meio oficial: com gestor em Peruíbe', soComGestor(cidade('Peruíbe'), 'Meio Oficial'))
ok('meio oficial: normal em Bastos', !soComGestor(cidade('Bastos'), 'Meio Oficial'))
ok('meio oficial: não anunciado em Peruíbe', !vagaAnunciadaEm(cidade('Peruíbe'), 'Meio Oficial'))
ok('meio oficial: ficha aceita em Praia Grande', vagaAbertaEm(cidade('Praia Grande'), 'Meio Oficial'))
ok('lista de Peruíbe sem meio oficial', !vagasDaCidade(cidade('Peruíbe')).some(v => /meio/i.test(v.nome)))
ok('lista de Peruíbe tem servente', vagasDaCidade(cidade('Peruíbe')).some(v => v.nome === 'Servente'))
ok('cidades de meio oficial sem o litoral', !cidadesComVaga('Meio Oficial').some(c => /Peru|Praia/.test(c.nome)))

const fatos = montarFatos({ vagas: RH.vagas, cidades: cidadesAtuais(), jornada: 'x' })
ok('fatos: sem CLT como forma de contratar', !/carteira assinada \(CLT\)/.test(fatos) && /NUNCA diga que a contratação é CLT/.test(fatos))
ok('fatos: Peruíbe sem meio oficial', /- Peruíbe: contrata [^\n]*/.test(fatos) && !/- Peruíbe: contrata [^\n]*meio oficial/.test(fatos))
ok('fatos: Bastos com meio oficial', /- Bastos: contrata [^\n]*meio oficial/.test(fatos))
ok('fatos: ressalva do teto', /em Peruíbe e Praia Grande NÃO existe essa faixa|em Praia Grande e Peruíbe NÃO existe essa faixa/.test(fatos))
ok('fatos: regra do gestor', /valor é combinado direto com o gestor/.test(fatos))

ok('trava: "é CLT" barrado', proibidoNaConversa('Sim, é CLT.').includes('forma_contratacao'))
ok('trava: "trabalhamos com carteira assinada" barrado', proibidoNaConversa('Trabalhamos com carteira assinada.').includes('forma_contratacao'))
ok('trava: pergunta de registro passa', !proibidoNaConversa('vc já teve registro em carteira nessa função?').includes('forma_contratacao'))
ok('trava: requisito passa', !proibidoNaConversa('Para pedreiro é obrigatório ter registro em carteira na função.').includes('forma_contratacao'))
ok('trava: gestor passa', !proibidoNaConversa('A forma de contratação você combina direto com o gestor.').includes('forma_contratacao'))

// Roteiro (sem IA)
const emPeruibe = { etapa: 'vaga', cidade: 'Peruíbe' }
const sal = responderFAQ('qual o salario do pedreiro?', emPeruibe)?.texto ?? ''
ok('roteiro: pedreiro em Peruíbe sem 3.500', /2\.803/.test(sal) && !/3\.500/.test(sal))
const salB = responderFAQ('qual o salario do pedreiro?', { etapa: 'vaga', cidade: 'Bastos' })?.texto ?? ''
ok('roteiro: pedreiro em Bastos com 3.500', /3\.500/.test(salB))
const salG = responderFAQ('qual o salario do pedreiro?', {})?.texto ?? ''
ok('roteiro: sem cidade, faixa com ressalva', /3\.500/.test(salG) && /Praia Grande/.test(salG) && /Peruíbe/.test(salG))
const lista = responderFAQ('quais os salarios?', emPeruibe)?.texto ?? ''
ok('roteiro: lista de Peruíbe sem meio oficial nem 3.500', !/meio oficial/i.test(lista) && !/3\.500/.test(lista))
const clt = responderFAQ('é registrado em carteira? clt?', emPeruibe)?.texto ?? ''
ok('roteiro: CLT vira "com o gestor"', /gestor/.test(clt) && !/CLT|carteira assinada|diária|empreita/i.test(clt))
const mo = responder(emPeruibe, 'sou meio oficial')
ok('roteiro: meio oficial em Peruíbe faz a ficha', mo.estado.vaga === 'Meio Oficial')
ok('roteiro: meio oficial em Peruíbe sem valor, com gestor', /gestor/.test(mo.resposta) && !/2\.803|R\$/.test(mo.resposta))
const naoSei = responder(emPeruibe, 'qualquer coisa')
ok('roteiro: lista oferecida em Peruíbe sem meio oficial', !/meio oficial/i.test(naoSei.resposta))
const moSal = responderFAQ('quanto paga meio oficial?', emPeruibe)?.texto ?? ''
ok('roteiro: salário de meio oficial em Peruíbe é com o gestor', /gestor/.test(moSal) && !/R\$/.test(moSal))

// A IA caiu e o roteiro entrou pela VAGA, sem cidade: pergunta a cidade, e
// o nome dado depois vira nome (não "cidade não encontrada").
{
  const semCidade = { etapa: 'vaga', whatsapp: '5511999999999' }
  const a = responder(semCidade, 'ajudante de obra')
  ok('queda da IA: depois da vaga pede a cidade', a.estado.etapa === 'cidade' && /cidade/i.test(a.resposta) && !/nome completo/i.test(a.resposta))
  const b = responder(a.estado, 'peruibe')
  ok('queda da IA: depois da cidade pede o nome', b.estado.etapa === 'nome' && b.estado.cidade === 'Peruíbe')
  const c = responder(b.estado, 'Fulano de Tal Souza')
  ok('queda da IA: o nome fecha a ficha', c.acao?.tipo === 'criar_candidatura' && c.acao.dados.nomeCompleto === 'Fulano de Tal Souza' && c.acao.dados.cidadePreferencia === 'Peruíbe')
  const d = responder({ etapa: 'vaga', cidade: 'Bastos' }, 'servente')
  ok('com cidade, a vaga segue para o nome como antes', d.estado.etapa === 'nome')
}
console.log(falhas ? `\n${falhas} falha(s)` : '\ntudo certo')
srv.close()
process.exit(falhas ? 1 : 0)
