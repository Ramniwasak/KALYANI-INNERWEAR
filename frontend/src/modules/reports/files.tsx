import { useState } from 'react'
import { Link } from 'react-router-dom'
import { FORMATS } from '../../domain/formats'
import { lotsInTwoPlaces } from '../../domain/godown'
import { fileSources, openFile, removeFiles, useFiles } from '../../api/files'
import { say } from '../../api/store'
import { Btn, Page, plural, ReportLink, showDate, Status } from '../../components/kit'

export const FilesPage = () => {
  const { files } = useFiles()
  const [busy, setBusy] = useState('')
  const [errors, setErrors] = useState<string[]>([])
  const loaded = FORMATS.filter(f => files[f.kind])
  const twice = lotsInTwoPlaces(fileSources(files))

  const add = async (list: File[]) => {
    const bad: string[] = [], good: string[] = []
    setErrors([])
    for (const file of list) {
      setBusy(file.name)
      try {
        const { loaded: f, kept } = await openFile(file)
        good.push(f.kind)
        if (!kept) bad.push(`${file.name} is open now, but this browser could not keep it. Open it again next time.`)
      } catch (e) { bad.push((e as Error).message) }
    }
    setBusy(''); setErrors(bad)
    if (good.length) say(`${plural(good.length, 'file')} opened`)
  }

  return (
    <Page title="Your ERP files" about="Open the reports you download from the present ERP. The software finds which report each file is, and shows your real figures in the same columns."
      action={loaded.length > 0 && <Btn kind="danger" onClick={() => removeFiles(loaded.map(f => f.kind)).then(() => say('All files removed from this browser'))}>Remove all</Btn>}>
      <section className="panel">
        <div className="field">
          <label htmlFor="erp-files">Select one or more files (.xlsx or .csv)</label>
          <input id="erp-files" type="file" multiple accept=".xlsx,.csv" disabled={!!busy} onChange={e => { const list = [...(e.target.files ?? [])]; e.target.value = ''; add(list) }} />
          <small>The files stay in this browser on this device. They are not sent to the internet, so another phone or computer will not show them.</small>
        </div>
        <p role="status">{busy && `Reading ${busy}. A large file takes a few seconds.`}</p>
        {errors.map(e => <p key={e} className="note bad" role="alert">{e}</p>)}
      </section>
      {loaded.length > 0 && <div className="report-links spaced"><ReportLink id="all-godown" /><ReportLink id="cut-inline" /></div>}
      {twice.length > 0 && <p className="note bad">{plural(twice.length, 'lot')} in more than one report at the same time: {twice.slice(0, 10).join(', ')}{twice.length > 10 && ' and more'}.</p>}
      <ul className="file-list">
        {FORMATS.map(f => {
          const file = files[f.kind]
          return (
            <li key={f.kind}>
              <div className="file-head">
                <div>
                  <h2>{f.name}</h2>
                  {file ? <p>{file.fileName}, {plural(file.rows.length, 'line')}, opened {showDate(file.loadedAt.slice(0, 10))}</p> : <p>Not opened yet</p>}
                </div>
                {file && <div className="actions"><Link to={`/reports/${f.report}`}>Open report</Link><Btn onClick={() => removeFiles([f.kind]).then(() => say(`${f.name} removed`))}>Remove</Btn></div>}
              </div>
              {file && (file.problems.length
                ? <><p><Status tone="wait">{plural(file.problems.length, 'thing')} to check</Status></p><ul className="problems">{file.problems.map(p => <li key={p}>{p}</li>)}</ul></>
                : <p><Status tone="good">No problem found</Status></p>)}
            </li>
          )
        })}
      </ul>
    </Page>
  )
}
