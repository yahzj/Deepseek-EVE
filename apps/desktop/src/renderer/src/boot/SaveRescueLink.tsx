import { tr } from '../i18n/locale'

export function SaveRescueLink({ className }: { className: string }) {
  if (typeof window === 'undefined' || window.whale !== undefined || !/^https?:$/.test(window.location.protocol)) return null
  return (
    <a className={className} href="./rescue.html" target="_blank" rel="noopener noreferrer">
      {tr('ui.boot.228')}
    </a>
  )
}
