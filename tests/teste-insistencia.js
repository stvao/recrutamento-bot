/** Quem insiste por ligação, e quem só está conversando. Frases reais, sem nomes. */
import { tipoDeInsistencia, insistiu, ligou, _limpar } from '../src/insistencia.js'

let falhas = 0
const ok = (d, c) => { console.log(`${c ? 'ok ' : 'FALHOU'} ${d}`); if (!c) falhas++ }

for (const t of ['Ainda  ninguém m ligou', 'Não ligaram', 'Cadê a ligação', 'Cadê o supervisor não vai ligar não', 'Ele me liga quando ?',
  'Sim mais só fala isso que horas vai ligar', 'Até hoje ninguém ligou', 'O rapaz não me ligou', 'Boa noite nada de alguém ligar',
  'De novo com isso nunca esse responsável me ligou'.replace('esse responsável ', ''), 'Que dia ele vai me ligar', 'Se não ligar hoje vou desistir',
  'Até hj ninguém entrou em contato pra falar sobre a contratação']) ok(`forte: "${t}"`, tipoDeInsistencia(t) === 'forte')

for (const t of ['Estou esperando a ligação do responsável', 'Pode mim ligar', 'Eu to esperando', 'me liga por favor', 'quero falar com alguém']) {
  ok(`fraca: "${t}"`, tipoDeInsistencia(t) === 'fraca')
}
for (const t of ['Ok tô aguardando', 'Tabom fico aguardando', 'sou pedreiro, moro em Bastos', 'quando começa?', 'qual o salário?', 'ligado', 'não', '',
  'nunca trabalhei registrado', 'agora estou desempregado', 'trabalho ligando máquina hoje']) ok(`não é: "${t}"`, tipoDeInsistencia(t) === null)

const h = 3600_000
_limpar()
ok('pedir uma vez segue a conversa normal', !insistiu('1', 'me liga por favor', 100 * h))
ok('pedir de novo já é insistência', insistiu('1', 'me liga', 101 * h))
ok('o aviso não se repete em seguida', !insistiu('1', 'cadê a ligação', 102 * h))
ok('volta a valer depois de 6 horas', insistiu('1', 'cadê a ligação', 108 * h))
ok('outra pessoa não é afetada', !insistiu('2', 'me liga', 102 * h))

_limpar()
ok('tocou até o fim: explica', ligou('1', { tocouAteOFim: true }, 100 * h))
ok('uma chamada encerrada pode ter sido atendida: nada', !ligou('2', {}, 100 * h))
ok('a segunda em uma hora: explica', ligou('2', {}, 100.5 * h))
ok('duas em dias diferentes: nada', !ligou('3', {}, 100 * h) && !ligou('3', {}, 130 * h))

console.log(falhas ? `\n${falhas} falharam.` : '\nTodos passaram.')
process.exit(falhas ? 1 : 0)
