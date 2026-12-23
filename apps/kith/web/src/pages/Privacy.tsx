import { Header } from '../components/Header.tsx'
// The words are a file of their own, so the same ones can be written into the
// page the Worker sends (vite.config.ts), which reads with no script at all.
import words from './privacy.html?raw'
import { SplitPage } from '../components/SplitPage.tsx'

/** Privacy: what Kith.town keeps and why. Anybody may read it, so it wears the header itself, as About does. */
export function Privacy() {
  return (
    <>
      <Header coal />
      <SplitPage
        name="Privacy at Kith.town"
        sideLabel="In short"
        side={<p className="side-tagline">What Kith.town keeps about you, and why.</p>}
      >
        <div className="stack halves-main reading">
          {/* biome-ignore lint/security/noDangerouslySetInnerHtml: this repo's own file, never anybody's input */}
          <div className="privacy-words" dangerouslySetInnerHTML={{ __html: words }} />
        </div>
      </SplitPage>
    </>
  )
}
