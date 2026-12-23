const embeds = new Map<string, Promise<string>>()

function dataUri(url: string) {
  if (!embeds.has(url)) {
    const promise = fetch(url).then(async (response) => {
      if (!response.ok) throw new Error(`Ressource indisponible : ${url}`)
      const blob = await response.blob()
      return new Promise<string>((resolve, reject) => {
        const reader = new FileReader()
        reader.onload = () => resolve(String(reader.result))
        reader.onerror = reject
        reader.readAsDataURL(blob)
      })
    }).catch((error: unknown) => { embeds.delete(url); throw error })
    embeds.set(url, promise)
  }
  return embeds.get(url)!
}

export async function renderPoster(source: SVGSVGElement) {
  const svg = source.cloneNode(true) as SVGSVGElement
  svg.removeAttribute('class')
  const base = import.meta.env.BASE_URL
  const [regular, italic, sans] = await Promise.all(
    ['playfair', 'playfair-italic', 'dm-sans'].map((font) => dataUri(`${base}fonts/${font}.woff2`)),
  )
  const style = document.createElementNS('http://www.w3.org/2000/svg', 'style')
  style.textContent = `
    @font-face{font-family:"Playfair Display";src:url("${regular}") format("woff2");font-weight:500}
    @font-face{font-family:"Playfair Display";src:url("${italic}") format("woff2");font-weight:500;font-style:italic}
    @font-face{font-family:"DM Sans";src:url("${sans}") format("woff2")}
  `
  svg.prepend(style)
  await Promise.all(Array.from(svg.querySelectorAll('image'), async (item) => {
    const url = item.getAttribute('href')
    if (url) item.setAttribute('href', await dataUri(url))
  }))
  const serialized = new XMLSerializer().serializeToString(svg)
  const url = URL.createObjectURL(new Blob([serialized], { type: 'image/svg+xml;charset=utf-8' }))
  try {
    const image = new Image()
    image.src = url
    await image.decode()
    const canvas = document.createElement('canvas')
    canvas.width = 1320
    canvas.height = 2868
    const context = canvas.getContext('2d', { alpha: false })
    if (!context) throw new Error('Export indisponible')
    context.drawImage(image, 0, 0, canvas.width, canvas.height)
    return await new Promise<Blob>((resolve, reject) => canvas.toBlob(
      (blob) => blob ? resolve(blob) : reject(new Error('Export indisponible')), 'image/png',
    ))
  } finally {
    URL.revokeObjectURL(url)
  }
}

export function download(blob: Blob, name: string) {
  const url = URL.createObjectURL(blob)
  const link = document.createElement('a')
  link.href = url
  link.download = name
  document.body.append(link)
  link.click()
  link.remove()
  setTimeout(() => URL.revokeObjectURL(url), 60_000)
}

// PNGs are already compressed. Store them unchanged in a standard ZIP archive.
const crcTable = Uint32Array.from({ length: 256 }, (_, seed) => {
  let crc = seed
  for (let bit = 0; bit < 8; bit++) crc = (crc >>> 1) ^ ((crc & 1) ? 0xedb88320 : 0)
  return crc
})

export async function makeZip(files: { name: string; blob: Blob }[]) {
  const entries: BlobPart[] = []
  const directory: BlobPart[] = []
  let offset = 0
  let directorySize = 0
  for (const { name, blob } of files) {
    const path = new TextEncoder().encode(name)
    let crc = 0xffffffff
    for (const byte of new Uint8Array(await blob.arrayBuffer())) crc = (crc >>> 8) ^ crcTable[(crc ^ byte) & 255]
    crc = (crc ^ 0xffffffff) >>> 0
    const local = new DataView(new ArrayBuffer(30))
    const central = new DataView(new ArrayBuffer(46))
    local.setUint32(0, 0x04034b50, true)
    local.setUint16(4, 20, true)
    local.setUint16(12, 33, true)
    local.setUint32(14, crc, true)
    local.setUint32(18, blob.size, true)
    local.setUint32(22, blob.size, true)
    local.setUint16(26, path.length, true)
    central.setUint32(0, 0x02014b50, true)
    central.setUint16(4, 20, true)
    central.setUint16(6, 20, true)
    central.setUint16(14, 33, true)
    central.setUint32(16, crc, true)
    central.setUint32(20, blob.size, true)
    central.setUint32(24, blob.size, true)
    central.setUint16(28, path.length, true)
    central.setUint32(42, offset, true)
    entries.push(local.buffer, path, blob)
    directory.push(central.buffer, path)
    offset += 30 + path.length + blob.size
    directorySize += 46 + path.length
  }
  const end = new DataView(new ArrayBuffer(22))
  end.setUint32(0, 0x06054b50, true)
  end.setUint16(8, files.length, true)
  end.setUint16(10, files.length, true)
  end.setUint32(12, directorySize, true)
  end.setUint32(16, offset, true)
  return new Blob([...entries, ...directory, end.buffer], { type: 'application/zip' })
}
