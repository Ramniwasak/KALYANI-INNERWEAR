import type { ReactNode } from 'react'
import { Status } from '../../components/kit'
import type { Topic } from './text'

/** **Save** becomes bold. */
export const Words = ({ children }: { children: string }) => <>{children.split('**').map((t, i) => (i % 2 ? <b key={i}>{t}</b> : t))}</>

const Part = ({ title, children }: { title: string; children: ReactNode }) => <section><h3>{title}</h3>{children}</section>

/** What a topic says. `link` makes the name of a step a link to its own topic. */
export const TopicText = ({ t, link }: { t: Topic; link?: (id: string, name: string) => ReactNode }) => <div className="guide-text">
  <p><Words>{t.about}</Words></p>
  {t.flow && <ol className="guide-flow">{t.flow.map(f => <li key={f.name}><div><b>{f.to && link ? link(f.to, f.name) : f.name}</b><p><Words>{f.text}</Words></p><small>Kaun: {f.who}</small></div></li>)}</ol>}
  {t.steps && <Part title="Kaise karein"><ol className="steps">{t.steps.map(s => <li key={s}><Words>{s}</Words></li>)}</ol></Part>}
  {t.options && <Part title="Kaun sa option kya karta hai"><dl className="guide-list">{t.options.map(([name, text]) => <div key={name}><dt>{name}</dt><dd><Words>{text}</Words></dd></div>)}</dl></Part>}
  {t.states && <Part title="Status ka matlab"><dl className="guide-list">{t.states.map(([name, tone, text]) => <div key={name}><dt><Status tone={tone}>{name}</Status></dt><dd><Words>{text}</Words></dd></div>)}</dl></Part>}
  {!!t.know?.length && <Part title="Yaad rakhein"><ul className="steps">{t.know.map(s => <li key={s}><Words>{s}</Words></li>)}</ul></Part>}
</div>
