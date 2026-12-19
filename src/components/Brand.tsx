import { APP_NAME } from '../lib/brand'
import Icon from './Icon'

export default function Brand() {
  return (
    <div className="auth-brand">
      <span className="brand-mark" style={{ width: 28, height: 28, borderRadius: 8, background: 'var(--forest)', color: 'var(--lime)', display: 'grid', placeItems: 'center' }}>
        <Icon name="route" size={16} strokeWidth={2.25} />
      </span>
      {APP_NAME}
    </div>
  )
}
