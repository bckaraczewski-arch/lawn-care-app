import { useEffect, useState, type ChangeEvent, type FormEvent } from 'react'
import { BrandMark } from '../../components/Brand'
import { APP_NAME } from '../../lib/brand'
import { useCompany } from '../../lib/company'
import { DEFAULT_ACCENT, applyTheme, isHex } from '../../lib/theme'
import { ColorPicker, SaveBar, useSaver } from './parts'

/** Shrinks a logo to fit 192px so it loads with the company and works offline. */
async function shrinkLogo(file: File): Promise<string> {
  const url = URL.createObjectURL(file)
  try {
    const img = new Image()
    img.src = url
    await img.decode()
    const scale = Math.min(1, 192 / Math.max(img.width, img.height))
    const canvas = document.createElement('canvas')
    canvas.width = Math.max(1, Math.round(img.width * scale))
    canvas.height = Math.max(1, Math.round(img.height * scale))
    canvas.getContext('2d')!.drawImage(img, 0, 0, canvas.width, canvas.height)
    return canvas.toDataURL('image/png')
  } finally {
    URL.revokeObjectURL(url)
  }
}

export default function Look() {
  const { settings, save } = useCompany()
  const [name, setName] = useState(settings.app_name ?? '')
  const [accent, setAccent] = useState(isHex(settings.accent) ? settings.accent : DEFAULT_ACCENT)
  const [logo, setLogo] = useState(settings.logo ?? '')
  const [logoError, setLogoError] = useState<string | null>(null)
  const saver = useSaver()

  // Preview the color on the whole app while choosing; leaving without saving puts it back.
  const saved = settings.accent
  const savedName = settings.app_name
  useEffect(() => {
    applyTheme(accent, savedName)
    return () => applyTheme(saved, savedName)
  }, [accent, saved, savedName])

  async function pickLogo(e: ChangeEvent<HTMLInputElement>) {
    const file = e.target.files?.[0]
    e.target.value = ''
    if (!file) return
    setLogoError(null)
    saver.touch()
    try {
      setLogo(await shrinkLogo(file))
    } catch {
      setLogoError('That picture couldn’t be opened. Try a PNG or JPG.')
    }
  }

  const submit = (e: FormEvent) => {
    e.preventDefault()
    void saver.run(() => save({ app_name: name.trim(), accent, logo }))
  }

  return (
    <form className="card form" onSubmit={submit}>
      <div className="brand preview">
        {logo ? <img className="brand-logo" src={logo} alt="Your logo" /> : <BrandMark size={48} />}
        <span>{name.trim() || APP_NAME}</span>
      </div>
      <label>App name<input maxLength={30} value={name} placeholder={APP_NAME} onChange={(e) => { saver.touch(); setName(e.target.value) }} /></label>
      <div className="field">
        <span>Logo</span>
        <div className="row">
          <label className="pill file">{logo ? 'Change logo' : 'Upload logo'}<input type="file" accept="image/*" onChange={pickLogo} /></label>
          {logo && <button type="button" className="link danger" onClick={() => { saver.touch(); setLogo('') }}>Remove</button>}
        </div>
        {logoError && <p className="error small">{logoError}</p>}
      </div>
      <div className="field">
        <span>Main color</span>
        <ColorPicker label="Main color" value={accent} onChange={(c) => { saver.touch(); setAccent(c) }} />
      </div>
      <p className="muted small">Your team and your clients see this look in the app. The icon on phone home screens stays the same.</p>
      <SaveBar saver={saver} />
    </form>
  )
}
