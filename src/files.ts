function download(filename: string, content: BlobPart, mime: string): void {
  const url = URL.createObjectURL(new Blob([content], { type: mime }))
  const a = document.createElement('a')
  a.href = url
  a.download = filename
  a.click()
  URL.revokeObjectURL(url)
}

export const downloadText = (filename: string, text: string, mime: string) => download(filename, text, mime)

export const downloadBytes = (filename: string, bytes: Uint8Array, mime: string) => download(filename, bytes as BlobPart, mime)

// "My Show Cable Types.csv"
export const downloadCsv = (show: { name: string }, what: string, csv: string) =>
  download(`${safeFilename(show.name)} ${what}.csv`, csv, 'text/csv')

export function pickTextFile(accept: string): Promise<string | null> {
  return new Promise((resolve) => {
    const input = document.createElement('input')
    input.type = 'file'
    input.accept = accept
    input.onchange = () => {
      const file = input.files?.[0]
      if (!file) return resolve(null)
      file.text().then(resolve, () => resolve(null))
    }
    input.click()
  })
}

export const pickCsv = () => pickTextFile('.csv,text/csv')

export function safeFilename(name: string): string {
  return name.trim().replace(/[\\/:*?"<>|]+/g, '-') || 'Untitled Show'
}
