import { useEffect, useRef, useState } from 'react'
import { download, makeZip, renderPoster } from './exports'

const posters = [
  { id: 'scan', label: 'Scan intelligent', title: 'Capturez', italic: 'l’essentiel.', lines: ['Scannez une page ou un ISBN', 'pour garder ce qui vous touche.'], bg: '#07393c', glow: '#176769', ink: '#fff9e9', accent: '#9ee7d8', line: '#93e4d6', art: 'scan' },
  { id: 'citations', label: 'Mes citations', title: 'Vos mots,', italic: 'à portée de main.', lines: ['Retrouvez vos extraits par livre,', 'par auteur ou par thème.'], bg: '#efe3cb', glow: '#fff7e9', ink: '#252b24', accent: '#29655c', line: '#947b51', art: 'quote' },
  { id: 'livres', label: 'Fiches de livres', title: 'Remontez', italic: 'à la source.', lines: ['Couvertures et résumés donnent', 'du contexte à vos citations.'], bg: '#dcebdc', glow: '#f1f5e8', ink: '#1b3229', accent: '#28685d', line: '#478b78', art: 'book' },
  { id: 'profil', label: 'Profil lecteur', title: 'Vos lectures', italic: 'en partage.', lines: ['Rassemblez vos lectures et partagez', 'les passages qui vous marquent.'], bg: '#142b35', glow: '#28535b', ink: '#fffaeb', accent: '#a6e6da', line: '#84c9c3', art: 'orbit' },
] as const

const asset = (path: string) => `${import.meta.env.BASE_URL}${path}`
const filename = (index: number) => `quotex-${index + 1}-${posters[index].id}-1320x2868.png`
const number = (index: number) => String(index + 1).padStart(2, '0')

function Icon({ name, size = 18 }: { name: string; size?: number }) {
  const paths: Record<string, string> = {
    download: 'M12 3v12m-4-4 4 4 4-4M5 15v5h14v-5',
    expand: 'M9 5H5v4m10-4h4v4M5 15v4h4m10-4v4h-4',
    phone: 'M8 3h8a2 2 0 0 1 2 2v14a2 2 0 0 1-2 2H8a2 2 0 0 1-2-2V5a2 2 0 0 1 2-2zm3 15h2',
    close: 'm6 6 12 12M18 6 6 18',
    prev: 'm14 6-6 6 6 6',
    next: 'm10 6 6 6-6 6',
  }
  return <svg width={size} height={size} viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round"><path d={paths[name]} /></svg>
}

function Brand() {
  return <div className="flex items-center gap-[11px]">
    <span className="grid size-9 place-items-center rounded-[10px] bg-[#153b37] text-[#ddf1e6]">
      <svg width="22" height="22" viewBox="0 0 24 24" aria-hidden="true" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round"><circle cx="11" cy="11" r="6.2" /><path d="m12 13 6 6h2" /></svg>
    </span>
    <span className="text-[23px] font-bold tracking-[-0.075em]">Quotex</span>
  </div>
}

function Ornament({ art, color }: { art: string; color: string }) {
  return <g fill="none" stroke={color} strokeWidth=".65" opacity=".36">
    {art === 'scan' && <><path d="M12 292v-29a26 26 0 0 1 26-26h26m202 0h26a26 26 0 0 1 26 26v29M12 583v29a26 26 0 0 0 26 26h26m202 0h26a26 26 0 0 0 26-26v-29" /><path d="M18 321V279a36 36 0 0 1 36-36h24m174 0h24a36 36 0 0 1 36 36v42" /><path d="M23 467h284M165 237v468" strokeDasharray="1 5" /></>}
    {art === 'quote' && <><text x="-11" y="442" fill={color} stroke="none" fontFamily="Playfair Display, Georgia" fontSize="248" opacity=".36">“</text><text x="232" y="653" fill={color} stroke="none" fontFamily="Playfair Display, Georgia" fontSize="217" opacity=".32">”</text><path d="M15 244h300M15 690h300" strokeDasharray="2 4" /></>}
    {art === 'book' && Array.from({ length: 8 }, (_, i) => <path key={i} d={`M-25 ${363 + i * 18} Q 167 ${190 + i * 18} 355 ${361 + i * 18} M-25 ${535 + i * 18} Q 170 ${685 + i * 18} 355 ${535 + i * 18}`} />)}
    {art === 'orbit' && Array.from({ length: 6 }, (_, i) => <ellipse key={i} cx="170" cy="480" rx={152 + i * 14} ry={134 + i * 14} transform="rotate(-32 170 480)" />)}
  </g>
}

function Poster({ index, variant }: { index: number; variant: string }) {
  const p = posters[index]
  const uid = `${variant}-${p.id}`
  return <svg id={uid} xmlns="http://www.w3.org/2000/svg" width="1320" height="2868" viewBox="0 0 330 717" role="img" aria-label={`${p.title} ${p.italic} ${p.lines.join(' ')}`} className="block h-auto w-full">
    <defs>
      <radialGradient id={`${uid}-glow`} cx="50%" cy="46%" r="67%">
        <stop stopColor={p.glow} /><stop offset="1" stopColor={p.bg} />
      </radialGradient>
      <linearGradient id={`${uid}-edge`} x2="1" y2="1">
        <stop stopColor="#746e65" /><stop offset=".3" stopColor="#262824" /><stop offset=".72" stopColor="#101416" /><stop offset="1" stopColor="#666661" />
      </linearGradient>
      <pattern id={`${uid}-grain`} width="5" height="5" patternUnits="userSpaceOnUse">
        <path d="M.5 1h.4M3.5 3.5H4" stroke={p.line} strokeWidth=".4" opacity=".18" />
      </pattern>
      <clipPath id={`${uid}-screen`}><rect x="49" y="258" width="232" height="502.15" rx="24" /></clipPath>
    </defs>
    <path d="M0 0h330v717H0z" fill={`url(#${uid}-glow)`} />
    <path d="M0 0h330v717H0z" fill={`url(#${uid}-grain)`} />
    <Ornament art={p.art} color={p.line} />
    <g fill={p.accent} fontFamily="DM Sans, sans-serif">
      <path d="M26 41h28m222 0h28" stroke={p.line} strokeWidth=".7" opacity=".7" />
      <text x="165" y="44.5" fontSize="10.5" letterSpacing="2.25" textAnchor="middle">QUOTEX / {number(index)}</text>
    </g>
    <g textAnchor="middle" fontFamily="Playfair Display, Georgia" fontWeight="500">
      <text x="165" y="110" fill={p.ink} fontSize="43" letterSpacing="-1.45">{p.title}</text>
      <text x="165" y="156" fill={p.accent} fontSize={index === 1 ? '37' : '43'} fontStyle="italic" letterSpacing="-1.38">{p.italic}</text>
    </g>
    <g fill={p.ink} textAnchor="middle" fontFamily="DM Sans, sans-serif" fontSize="12.5">
      {p.lines.map((line, i) => <text key={line} x="165" y={190 + i * 17}>{line}</text>)}
    </g>
    <rect x="33" y="253" width="264" height="530" rx="39" fill="#0a1616" opacity=".10" />
    <rect x="37" y="254" width="256" height="522" rx="36" fill="#061413" opacity=".22" />
    <path d="M42 315h-2v25h2m0 8h-2v54h2m246-68h2v54h-2" stroke="#161c1c" strokeWidth="1.4" />
    <rect x="42" y="251" width="246" height="516" rx="31" fill={`url(#${uid}-edge)`} stroke="#858b84" strokeWidth=".8" />
    <rect x="44.5" y="253.5" width="241" height="511" rx="28.5" fill="#080a0b" />
    <g clipPath={`url(#${uid}-screen)`}>
      <rect x="49" y="258" width="232" height="502.15" fill="#0a1417" />
      <text x="165" y="475" textAnchor="middle" fill="#e1f2e9" fontFamily="DM Sans, sans-serif" fontSize="13">Capture indisponible</text>
      <image href={asset(`screens/${p.id}.png`)} x="49" y="258" width="232" height="502.15" preserveAspectRatio="none" />
    </g>
  </svg>
}

export default function App() {
  const [selected, setSelected] = useState<number | null>(null)
  const [busy, setBusy] = useState<number | 'all' | null>(null)
  const [message, setMessage] = useState('')
  const dialog = useRef<HTMLDialogElement>(null)
  const trigger = useRef<HTMLButtonElement | null>(null)

  useEffect(() => {
    if (selected !== null && dialog.current && !dialog.current.open) dialog.current.showModal()
  }, [selected])

  function closePreview() {
    dialog.current?.close()
  }

  function step(direction: number) {
    setSelected((current) => current === null ? null : (current + direction + posters.length) % posters.length)
  }

  async function exportImages(which: number | 'all') {
    if (busy !== null) return
    setBusy(which)
    setMessage('')
    try {
      const indices = which === 'all' ? posters.map((_, i) => i) : [which]
      const files = []
      for (const index of indices) {
        const svg = document.getElementById(`gallery-${posters[index].id}`)
        if (!(svg instanceof SVGSVGElement)) throw new Error('Visuel introuvable')
        files.push({ name: filename(index), blob: await renderPoster(svg) })
      }
      if (which === 'all') download(await makeZip(files), 'quotex-app-store-iphone-6-9.zip')
      else download(files[0].blob, files[0].name)
      setMessage(which === 'all' ? 'Le ZIP contient les quatre visuels PNG.' : 'Le téléchargement du PNG a été lancé.')
    } catch {
      setMessage('L’export a échoué. Réessaie dans un instant.')
    } finally {
      setBusy(null)
    }
  }

  return <div className="min-h-screen bg-[#f8f6ef] text-[#202b26]">
    <header className="border-b border-[#e4e1d7]">
      <div className="mx-auto flex min-h-[74px] max-w-[1376px] flex-wrap items-center justify-between gap-3 px-5 py-3 sm:px-10 lg:px-14">
        <div className="flex items-center gap-5">
          <Brand />
          <span className="hidden border-l border-[#d9d9ce] pl-5 text-[14px] text-[#48544c] sm:inline">Studio App Store</span>
        </div>
        <button type="button" disabled={busy !== null} onClick={() => void exportImages('all')} className="inline-flex min-h-11 items-center gap-2.5 rounded-full bg-[#173d37] px-4 text-sm font-semibold text-[#f7fff7] transition-colors hover:bg-[#285c51] disabled:cursor-wait sm:px-5">
          <Icon name="download" size={17} /><span>{busy === 'all' ? 'Export en cours…' : 'Tout télécharger'}</span>
        </button>
      </div>
    </header>

    <main className="mx-auto max-w-[1376px] px-5 sm:px-10 lg:px-14">
      <section className="relative grid items-end gap-7 overflow-hidden pb-10 pt-12 sm:pb-12 sm:pt-16 lg:grid-cols-[1.5fr_1fr] lg:gap-12 lg:pb-[62px] lg:pt-[77px]" aria-labelledby="hero-title">
        <svg viewBox="0 0 346 260" aria-hidden="true" className="pointer-events-none absolute -right-7 top-1 hidden h-[290px] w-[386px] text-[#eae9de] lg:block" fill="none" stroke="currentColor" strokeWidth="1">
          <path d="M357 36C204 23 119 73 119 138c0 61 75 93 163 83 83-10 137-53 113-93-20-34-107-42-164-10-55 31-27 78 26 75 35-2 59-23 56-42-3-17-37-22-55-13" />
          <path d="M366 25C192 11 105 68 105 139c0 70 78 108 180 96 95-11 154-62 123-112-28-44-120-48-183-14-71 38-36 101 35 94 49-5 66-30 63-52-3-25-47-31-69-18" />
          <path d="M372 13C181-2 91 63 91 142c0 79 86 121 197 106 102-14 167-68 131-129-31-52-137-51-201-17-82 44-43 118 43 111 60-5 81-38 75-65-5-30-56-37-85-21" />
        </svg>
        <div className="relative">
          <div className="mb-6 flex items-center gap-2.5 text-[14px] font-semibold uppercase tracking-[.16em] text-[#326359] sm:mb-[22px]">
            <span className="size-2 rounded-full bg-[#3c8978]" /> Collection App Store
          </div>
          <h1 id="hero-title" className="font-editorial text-[clamp(3.7rem,8.3vw,7.6rem)] font-medium leading-[.95] tracking-[-.075em]">
            Des mots<br /><em className="text-[#367768]">qui restent.</em>
          </h1>
        </div>
        <div className="relative max-w-[330px] pb-1 lg:mb-1 lg:ml-5">
          <div className="mb-4 h-px w-10 bg-[#55867a]" />
          <p className="text-[17px] leading-[1.65] text-[#49574e]">Les phrases qu’on souligne, les livres qu’on aime. Quatre visuels pour raconter Quotex sur l’App Store.</p>
          <p className="mt-5 flex flex-wrap items-center gap-x-2.5 gap-y-1 text-sm font-semibold text-[#284c42]"><Icon name="phone" size={18} /> iPhone 6,9″ <span aria-hidden="true" className="text-[#60776b]">·</span> 1320 × 2868 px</p>
        </div>
      </section>

      <section className="border-t border-[#dbded3] pb-11 pt-6 sm:pb-[54px]" aria-labelledby="gallery-title">
        <div className="mb-5 flex flex-wrap items-baseline justify-between gap-2 sm:mb-6">
          <h2 id="gallery-title" className="font-editorial text-[27px] font-medium tracking-[-.035em] sm:text-[30px]">Les visuels</h2>
          <span className="text-sm font-medium text-[#535f56]">04 visuels <span aria-hidden="true" className="px-1">·</span> Français</span>
        </div>
        <div className="grid grid-cols-1 gap-x-5 gap-y-7 min-[440px]:grid-cols-2 lg:grid-cols-4">
          {posters.map((poster, index) => <article key={poster.id} className="group min-w-0">
            <button type="button" aria-label={`Agrandir : ${poster.label}`} onClick={(event) => { trigger.current = event.currentTarget; setSelected(index) }} className="relative block w-full overflow-hidden rounded-[14px] border border-[#243f3726] text-left shadow-[0_6px_18px_#2e493714]">
              <Poster index={index} variant="gallery" />
              <span className="absolute bottom-3 right-3 grid size-11 place-items-center rounded-full border border-white/25 bg-[#172d2beb] text-white transition-colors group-hover:bg-[#315c50]"><Icon name="expand" size={17} /></span>
            </button>
            <div className="mt-2 flex min-h-11 items-center gap-2.5">
              <span className="shrink-0 font-mono text-[12px] text-[#476358]">{number(index)}</span>
              <h3 className="text-[15px] font-semibold tracking-[-.025em]">{poster.label}</h3>
              <button type="button" aria-label={`Télécharger le PNG : ${poster.label}`} disabled={busy !== null} onClick={() => void exportImages(index)} className="ml-auto grid size-11 shrink-0 place-items-center rounded-full text-[#2d5b4d] hover:bg-[#e5eee4] disabled:cursor-wait"><Icon name="download" size={17} /></button>
            </div>
          </article>)}
        </div>
      </section>
    </main>

    <footer className="border-t border-[#e4e1d7]">
      <div className="mx-auto flex max-w-[1376px] flex-wrap items-center justify-between gap-3 px-5 py-5 text-sm text-[#4c5c52] sm:px-10 lg:px-14">
        <span className="font-semibold">Quotex <span aria-hidden="true">/</span> Studio App Store</span><span>PNG · iPhone 6,9″ · Français</span>
      </div>
    </footer>

    <div role="status" className={message ? 'fixed bottom-5 left-1/2 z-10 w-max max-w-[calc(100%-2rem)] -translate-x-1/2 rounded-xl bg-[#173d37] px-5 py-3 text-sm text-white shadow-lg' : 'sr-only'}>{message}</div>

    <dialog ref={dialog} aria-labelledby="preview-title" onClose={() => { setSelected(null); trigger.current?.focus() }} onClick={(event) => { if (event.target === event.currentTarget) closePreview() }} onKeyDown={(event) => { if (event.key === 'ArrowLeft') step(-1); if (event.key === 'ArrowRight') step(1) }} className="m-auto max-h-[calc(100dvh-2rem)] w-[min(94vw,520px)] overflow-y-auto rounded-2xl border border-[#dbded3] bg-[#f8f6ef] p-4 text-[#202b26] shadow-2xl backdrop:bg-[#091b18b8] sm:p-5">
      {selected !== null && <>
        <div className="mb-3 flex items-center justify-between gap-3">
          <h2 id="preview-title" className="font-editorial text-2xl">{posters[selected].label}</h2>
          <button type="button" autoFocus aria-label="Fermer l’aperçu" onClick={closePreview} className="grid size-11 shrink-0 place-items-center rounded-full hover:bg-[#e5eee4]"><Icon name="close" /></button>
        </div>
        <div className="mx-auto w-[min(100%,calc((100dvh-12rem)*.46))] overflow-hidden rounded-xl">
          <Poster index={selected} variant="preview" />
        </div>
        <div className="mt-3 flex items-center justify-between gap-2">
          <button type="button" onClick={() => step(-1)} aria-label="Visuel précédent" className="grid size-11 shrink-0 place-items-center rounded-full border border-[#c4cfc5] hover:bg-[#e5eee4]"><Icon name="prev" /></button>
          <button type="button" disabled={busy !== null} onClick={() => void exportImages(selected)} className="inline-flex min-h-11 items-center gap-2 rounded-full bg-[#173d37] px-4 text-sm font-semibold text-white hover:bg-[#285c51] disabled:cursor-wait"><Icon name="download" />{busy === selected ? 'Export en cours…' : 'Télécharger le PNG'}</button>
          <button type="button" onClick={() => step(1)} aria-label="Visuel suivant" className="grid size-11 shrink-0 place-items-center rounded-full border border-[#c4cfc5] hover:bg-[#e5eee4]"><Icon name="next" /></button>
        </div>
        <p role="status" className="mt-2 text-center text-sm">{message || `${number(selected)} / 0${posters.length}`}</p>
      </>}
    </dialog>
  </div>
}
