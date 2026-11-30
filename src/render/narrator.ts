// O Bit fala digitando: o texto aparece letra a letra, com cara e gesto de cada fala.
export type Mood = 'neutral' | 'happy' | 'sad' | 'surprised' | 'thinking';
export type Gesture = 'explain' | 'wave' | 'point' | 'cheer' | 'shrug' | 'think';

export interface Narration {
  text: string;
  shown: number; // quantas letras já apareceram
  mood: Mood;
  gesture: Gesture;
}

const LETTERS_PER_FRAME = 1.8;

export class Narrator {
  text = '';
  mood: Mood = 'neutral';
  gesture: Gesture = 'explain';
  private typed = 0;
  private waited = 0;

  say(text: string, mood: Mood = 'neutral', gesture: Gesture = 'explain'): void {
    this.mood = mood;
    this.gesture = gesture;
    if (text === this.text) return;
    this.text = text;
    this.typed = 0;
    this.waited = 0;
  }

  // Avança um quadro: digita mais um pouco ou conta o tempo de leitura.
  tick(): void {
    if (this.typed < this.text.length) this.typed = Math.min(this.text.length, this.typed + LETTERS_PER_FRAME);
    else this.waited++;
  }

  get typing(): boolean {
    return this.typed < this.text.length;
  }

  // Já terminou de digitar e ficou na tela por pelo menos `frames` quadros.
  read(frames: number): boolean {
    return !this.typing && this.waited >= frames;
  }

  frame(): Narration {
    return { text: this.text, shown: Math.floor(this.typed), mood: this.mood, gesture: this.gesture };
  }
}
