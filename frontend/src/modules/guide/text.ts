/** One topic of a guide. Words between ** are bold: names of buttons and boxes, spelled as on the screen. */
export interface Topic {
  id: string
  group: string
  name: string
  /** The page it is about. */
  path?: string
  /** What it is for, in one or two sentences. */
  about: string
  steps?: string[]
  /** What the buttons and boxes do. */
  options?: [name: string, text: string][]
  know?: string[]
  /** What a status means. The tone is its colour in the lists. */
  states?: [name: string, tone: 'wait' | 'good' | 'bad' | 'plain', text: string][]
  /** The way of the work, step by step. */
  flow?: { name: string; to?: string; who: string; text: string }[]
}

/** All words of a topic, to search in. */
export const wordsOf = (t: Topic): string => [t.name, t.group, t.about, ...(t.steps ?? []), ...(t.options ?? []).flat(), ...(t.know ?? []), ...(t.states ?? []).flatMap(([name, , text]) => [name, text]), ...(t.flow ?? []).flatMap(f => [f.name, f.who, f.text])].join(' ').replaceAll('**', '').toLowerCase()
export const findTopics = (all: Topic[], text: string): Topic[] => {
  const words = text.toLowerCase().split(/\s+/).filter(Boolean)
  return all.filter(t => words.every(w => wordsOf(t).includes(w)))
}
