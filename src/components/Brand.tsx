import { useAuth } from '../lib/auth'
import { APP_NAME } from '../lib/brand'

/** Three blades of grass, the same mark as the app icon and the opening animation. */
export function BrandMark({ size = 32 }: { size?: number }) {
  return (
    <span className="brand-mark" style={{ width: size, height: size }}>
      <svg viewBox="0 0 64 64" width={size} height={size} fill="none" stroke="currentColor" strokeWidth="5" strokeLinecap="round" aria-hidden>
        <path d="M27 46c0-9-3-15-9-19M32 46c0-12 1-20 4-29M38 46c0-7 3-12 9-15" />
      </svg>
    </span>
  )
}

/** The app's name and mark, or the company's own once an owner has set them. */
export default function Brand() {
  const settings = useAuth().active?.companies?.settings
  return (
    <div className="brand">
      {settings?.logo?.startsWith('data:image/') ? <img className="brand-logo" src={settings.logo} alt="" /> : <BrandMark />}
      {settings?.app_name || APP_NAME}
    </div>
  )
}
