import { useEffect, useState, type FormEvent } from 'react'
import { ArrowLeft, Plus, Save } from 'lucide-react'
import s from './Organiser.module.css'

type Lang = 'en'|'pl'|'nl'
type Translation = {prompt:string; options:string[]; explanation?:string}
type Question = {code:string; topic:string; correct:string; translations:Record<Lang,Translation>}
type Bank = {id:number; kind:string; is_demo:boolean; questions:Question[]}
type Api = <T>(path:string,body?:object)=>Promise<T>
const letters = ['A','B','C','D']
const languages = {en:'English',pl:'Polish',nl:'Dutch'} as const
const emptyTranslation = ():Translation=>({prompt:'',options:['','','',''],explanation:''})
const newQuestion = ():Question=>({
  code:'Q-'+crypto.randomUUID().slice(0,8),topic:'',correct:'A',
  translations:{en:emptyTranslation(),pl:emptyTranslation(),nl:emptyTranslation()}
})

export function QuestionEditor({id,api,close,saved}: {
  id:number; api:Api; close:()=>void; saved:()=>Promise<void>
}) {
  const [bank,setBank] = useState<Bank>()
  const [questions,setQuestions] = useState<Question[]>([])
  const [index,setIndex] = useState(0)
  const [language,setLanguage] = useState<Lang>('en')
  const [dirty,setDirty] = useState(false)
  const [busy,setBusy] = useState(false)
  const [error,setError] = useState('')
  const [notice,setNotice] = useState('')
  // The organiser's polling can recreate its API callback. Fetch on bank change only.
  useEffect(()=>{
    let live=true
    api<Bank>('/banks/'+id).then(data=>{
      if (live) {setBank(data);setQuestions(data.questions)}
    }).catch(err=>{if(live)setError(err.message)})
    return ()=>{live=false}
  },[id])

  const selected = questions[index]
  function change(update:(old:Question)=>Question) {
    setQuestions(current=>current.map((row,i)=>i===index ? update(row) : row))
    setDirty(true);setNotice('')
  }
  function text(update:(old:Translation)=>Translation) {
    change(row=>({...row,translations:{...row.translations,[language]:update(row.translations[language])}}))
  }
  function add() {
    setIndex(questions.length)
    setQuestions([...questions,newQuestion()])
    setDirty(true);setNotice('')
  }
  function remove() {
    if (!selected || !window.confirm('Remove '+selected.code+' from this draft?')) return
    setQuestions(current=>current.filter((_,i)=>i!==index))
    setIndex(Math.max(0,index-1))
    setDirty(true);setNotice('')
  }
  async function submit(e:FormEvent<HTMLFormElement>) {
    e.preventDefault()
    if (!dirty || busy) return
    setBusy(true);setError('');setNotice('')
    try {
      const result = await api<{id:number; existing:boolean}>('/banks/'+id,{questions})
      setDirty(false)
      setNotice(result.existing ? 'This content already exists as version '+result.id+'.' :
        'Saved as version '+result.id+'. Select it in Settings for a future competition.')
      await saved()
    } catch (error) {
      setError((error as Error).message)
    } finally {setBusy(false)}
  }
  const exit=()=>{if (!dirty || window.confirm('Leave without saving this draft?')) close()}
  return <section className={s.editor}>
    <button className="back" onClick={exit} disabled={busy}><ArrowLeft size={18}/>Question banks</button>
    <h2>Edit questions · Version {id}</h2>
    {error && <p role="alert">{error}</p>}
    {!bank && !error && <p>Loading questions…</p>}
    {bank && <>
      <p className={s.info}>Edits are saved as a new version. Existing competitions keep their selected bank.</p>
      <form className={s.form} onSubmit={submit}>
        <fieldset className={s.editorFields} disabled={busy}>
          <div className={s.editorActions}>
            {!!questions.length && <label>Question
              <select value={index} aria-label="Select question" onChange={e=>setIndex(Number(e.target.value))}>
                {questions.map((q,i)=><option key={i} value={i}>
                  {i+1} · {q.code} · {q.translations[language].prompt.slice(0,80)}
                </option>)}
              </select>
            </label>}
            <button type="button" className={s.editorButton} disabled={questions.length>=500}
              onClick={add}><Plus size={17}/>Add question</button>
          </div>
          {selected && <>
            <div className={s.editorMeta}>
              <label>Question ID<input required maxLength={80} value={selected.code}
                onChange={e=>change(row=>({...row,code:e.target.value}))}/></label>
              <label>Topic<input required maxLength={100} value={selected.topic}
                onChange={e=>change(row=>({...row,topic:e.target.value}))}/></label>
              <label>Correct option<select value={selected.correct} aria-label="Correct option"
                onChange={e=>change(row=>({...row,correct:e.target.value}))}>
                {letters.map(letter=><option key={letter}>{letter}</option>)}
              </select></label>
            </div>
            <div className={s.editorLanguages} role="group" aria-label="Question language">
              {(Object.keys(languages) as Lang[]).map(lang=>
                <button key={lang} type="button" aria-pressed={lang===language} onClick={()=>setLanguage(lang)}>
                  {languages[lang]}
                </button>)}
            </div>
            <div className={s.editorText}>
              <label>Question text<textarea lang={language} value={selected.translations[language].prompt} required rows={2} maxLength={1000}
                onChange={e=>text(row=>({...row,prompt:e.target.value}))}/></label>
              <div className={s.editorAnswers}>
                {letters.map((letter,position)=><label key={letter}>Option {letter}
                  <input lang={language} value={selected.translations[language].options[position]} required maxLength={300}
                    onChange={e=>text(row=>({...row,options:row.options.map((value,i)=>i===position?e.target.value:value)}))}/>
                </label>)}
              </div>
              <label>Short explanation <textarea lang={language} rows={2} maxLength={500}
                value={selected.translations[language].explanation ?? ''}
                onChange={e=>text(row=>({...row,explanation:e.target.value}))}/></label>
            </div>
            <button className={s.danger} type="button" onClick={remove}>Remove question from draft</button>
          </>}
        </fieldset>
        <button className="primary" disabled={!dirty || !questions.length || busy}><Save size={17}/>Save as new bank version</button>
        {notice && <p role="status">{notice}</p>}
      </form>
    </>}
  </section>
}
