import { useT } from '../../i18n'
import { SectionShell } from '../SectionShell'
import { RoutingPage } from './RoutingPage'

/** /enrutamiento/: dynamic routing and administrative distance inside the shared section frame. */
export default function RoutingApp() {
  const t = useT()
  return (
    <SectionShell title={t('Enrutamiento')}>
      <RoutingPage />
    </SectionShell>
  )
}
