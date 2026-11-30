// Rede neural pequena, escrita à mão: 8 entradas, 10 neurônios ocultos, 2 saídas.
// Não há backpropagation: os pesos mudam só pela evolução.
export const INPUTS = 8;
export const HIDDEN = 10;
export const OUTPUTS = 2;

const W_IH = 0; // pesos entrada -> oculta (HIDDEN x INPUTS)
const B_H = W_IH + INPUTS * HIDDEN; // vieses da oculta
const W_HO = B_H + HIDDEN; // pesos oculta -> saída (OUTPUTS x HIDDEN)
const B_O = W_HO + HIDDEN * OUTPUTS; // vieses da saída

export const GENOME_SIZE = B_O + OUTPUTS;

export const INPUT_LABELS = ['dist. X', 'altura', 'vel. X', 'vel. Y', 'sen θ', 'cos θ', 'giro', 'combust.'];
export const OUTPUT_LABELS = ['motor', 'girar'];

export function forward(w: Float64Array, input: Float64Array, hidden: Float64Array, output: Float64Array): void {
  for (let h = 0; h < HIDDEN; h++) {
    let s = w[B_H + h];
    const row = W_IH + h * INPUTS;
    for (let i = 0; i < INPUTS; i++) s += w[row + i] * input[i];
    hidden[h] = Math.tanh(s);
  }
  for (let o = 0; o < OUTPUTS; o++) {
    let s = w[B_O + o];
    const row = W_HO + o * HIDDEN;
    for (let h = 0; h < HIDDEN; h++) s += w[row + h] * hidden[h];
    output[o] = s;
  }
}

export function inputWeight(w: Float64Array, i: number, h: number): number {
  return w[W_IH + h * INPUTS + i];
}

export function outputWeight(w: Float64Array, h: number, o: number): number {
  return w[W_HO + o * HIDDEN + h];
}
