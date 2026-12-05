// PDF·사진 파일을 페이지별 JPEG(base64)로 바꾼다. pdf.js는 필요할 때만 불러온다.
const MAX_SIDE = 1600, QUALITY = 0.78;

function canvasToB64(cv) { return cv.toDataURL("image/jpeg", QUALITY).split(",")[1] }
function fit(w, h) { const s = Math.min(1, MAX_SIDE / Math.max(w, h)); return [Math.round(w * s), Math.round(h * s)] }

async function imageToB64(file) {
  const bmp = await createImageBitmap(file, { imageOrientation: "from-image" });
  const [w, h] = fit(bmp.width, bmp.height);
  const cv = document.createElement("canvas"); cv.width = w; cv.height = h;
  const c = cv.getContext("2d"); c.fillStyle = "#fff"; c.fillRect(0, 0, w, h); c.drawImage(bmp, 0, 0, w, h);
  return canvasToB64(cv);
}

// onPage(b64, index, total)를 페이지마다 부른다. 최대 maxPages쪽.
export async function filesToPages(files, maxPages, onPage) {
  const jobs = [];
  for (const f of files) {
    if (f.type === "application/pdf" || /\.pdf$/i.test(f.name)) {
      const pdfjs = await import("pdfjs-dist");
      const workerUrl = (await import("pdfjs-dist/build/pdf.worker.min.mjs?url")).default;
      pdfjs.GlobalWorkerOptions.workerSrc = workerUrl;
      const doc = await pdfjs.getDocument({ data: await f.arrayBuffer() }).promise;
      for (let p = 1; p <= doc.numPages; p++) jobs.push(async () => {
        const page = await doc.getPage(p);
        const v1 = page.getViewport({ scale: 1 });
        const scale = Math.min(2.5, MAX_SIDE / Math.max(v1.width, v1.height));
        const vp = page.getViewport({ scale });
        const cv = document.createElement("canvas"); cv.width = Math.round(vp.width); cv.height = Math.round(vp.height);
        await page.render({ canvas: cv, canvasContext: cv.getContext("2d"), viewport: vp, background: "#ffffff" }).promise;
        return canvasToB64(cv);
      });
    } else if (f.type.startsWith("image/")) jobs.push(() => imageToB64(f));
  }
  const total = Math.min(jobs.length, maxPages);
  for (let i = 0; i < total; i++) await onPage(await jobs[i](), i, total);
  return { total, skipped: jobs.length - total };
}
