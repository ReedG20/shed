import type { VerovioToolkit } from "verovio/esm"

let loading: Promise<VerovioToolkit> | undefined
/** The engraver is eight megabytes, so it loads with the first sheet. */
function toolkit() {
  loading ??= (async () => {
    const [{ default: create }, { VerovioToolkit }] = await Promise.all([
      import("verovio/wasm"),
      import("verovio/esm"),
    ])
    return new VerovioToolkit(await create())
  })()
  return loading
}

export async function engraveSvg(
  xml: string,
  options: { width: number; scale: number; paged?: boolean; compact?: boolean }
) {
  const tk = await toolkit()
  const { width, scale, paged, compact } = options
  // Verovio measures in tenths of a millimetre-ish units, scaled by percent.
  const unit = 100 / scale
  tk.setOptions({
    scale,
    font: "Leipzig",
    pageWidth: Math.max(600, Math.round(width * unit)),
    pageHeight: paged ? Math.round(width * unit * 1.16) : 60000,
    adjustPageHeight: true,
    pageMarginLeft: compact ? 10 : 30,
    pageMarginRight: compact ? 10 : 30,
    pageMarginTop: compact ? 10 : 40,
    pageMarginBottom: 20,
    breaks: "auto",
    header: "none",
    footer: "none",
    spacingSystem: compact ? 6 : 12,
    spacingStaff: compact ? 8 : 10,
    spacingNonLinear: 0.55,
    justifyVertically: false,
    svgViewBox: true,
    svgRemoveXlink: true,
    lyricSize: 4.5,
  })
  if (!tk.loadData(xml)) throw Error("This passage could not be engraved.")
  return Array.from({ length: tk.getPageCount() }, (_, i) =>
    tk.renderToSVG(i + 1)
  )
}
