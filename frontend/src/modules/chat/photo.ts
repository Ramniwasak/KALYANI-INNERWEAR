/** A photo as it goes into a chat: at most 1600 points wide or high, which is some 200 to 400 KB in place of 4 MB. A business document is never made smaller. */
const MOST = 1600

export const smaller = async (file: File): Promise<File> => {
  try {
    const picture = await createImageBitmap(file, { imageOrientation: 'from-image' })
    const part = Math.min(1, MOST / Math.max(picture.width, picture.height))
    const canvas = Object.assign(document.createElement('canvas'), { width: Math.round(picture.width * part), height: Math.round(picture.height * part) })
    const pen = canvas.getContext('2d')!
    pen.fillStyle = '#fff'
    pen.fillRect(0, 0, canvas.width, canvas.height)
    pen.drawImage(picture, 0, 0, canvas.width, canvas.height)
    picture.close()
    const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/jpeg', 0.82))
    return blob && blob.size < file.size ? new File([blob], file.name.replace(/\.\w+$/, '') + '.jpg', { type: 'image/jpeg' }) : file
  } catch { return file } // the browser cannot read it, so the server says what is wrong with it
}

/** The middle of a photo, small, for the round picture of a person. */
export const square = async (file: File): Promise<File> => {
  const picture = await createImageBitmap(file, { imageOrientation: 'from-image' }).catch(() => { throw new Error('This picture cannot be used. Choose another one.') })
  const side = Math.min(picture.width, picture.height), canvas = Object.assign(document.createElement('canvas'), { width: 256, height: 256 }), pen = canvas.getContext('2d')!
  pen.fillStyle = '#fff'
  pen.fillRect(0, 0, 256, 256)
  pen.drawImage(picture, (picture.width - side) / 2, (picture.height - side) / 2, side, side, 0, 0, 256, 256)
  picture.close()
  const blob = await new Promise<Blob | null>(ok => canvas.toBlob(ok, 'image/jpeg', 0.85))
  return new File([blob!], 'picture.jpg', { type: 'image/jpeg' })
}
