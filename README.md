<p align="center"><img src="assets/logo.svg" alt="St. Sign" height="88"></p>

<p align="center">A professional signing tool that runs locally on your device and stays entirely private.</p>

<p align="center"><a href="https://michaelreykhart.github.io/st-sign/"><b>Open St. Sign</b></a></p>

![The editor with a signed sample agreement](assets/editor.png)

**Print, sign, scan. Without the printer.** Sign on paper, take a photo and tap the signing line. You get the same result as a printed, signed and scanned document, in a few simple steps on your phone or computer.

Everyone has a right to privacy with their own documents and their own signature. Many online services require you to upload both to servers you cannot inspect. I created St. Sign as an alternative: a complete signing tool in a single HTML file that does all of its work on your own device.

## How it works

1. Pick a PDF, or photos of the pages.
2. Pick a photo of your signature. Paper, shadows and ruled lines are removed.
   For the best result, use dark ink on white paper and take the photo in good, even light.
3. Click the line where you want to sign. Add today's date or any text.
4. Choose how to save it: as a **protected scan** (recommended) or as a **signed PDF** with selectable text.

![The start page](assets/start.png)

## Use it

Open **[michaelreykhart.github.io/st-sign](https://michaelreykhart.github.io/st-sign/)** on your phone or computer. There is nothing to install.

To keep it on an iPhone like an app, open the website in Safari, tap Share and choose "Add to Home Screen". It then also works offline.

Alternatively, download [`docs/index.html`](docs/index.html) and open it in your browser. That single file works on its own.

## Features

- **Protected scan.** The result of printing, signing and scanning, without a printer or scanner: every page is an image, and the signature cannot be extracted as a separate file.
- **Authentic signatures.** Write a new signature for each document, as you would on paper. If the very same signature appears twice, it was almost certainly copied.
- **Automatic clean-up.** Paper, shadows and ruled lines are removed from the photo.
- **Verification.** Every finished PDF is compared with the original, page by page, before it is saved.
- **Works on phone and computer.** Nothing to install, no account, and it works offline.

![Typical online service compared with St. Sign](assets/privacy.png)

## Privacy

- **No connections.** The page carries a [content security policy](https://developer.mozilla.org/docs/Web/HTTP/Guides/CSP) with `connect-src 'none'`, so the browser itself refuses to send anything. A test checks this.
- **No storage of your files.** No cookies and no local storage. The website keeps a copy of the app itself for offline use, never your documents or your signature. Close it and your data is gone.
- **No hidden data.** A protected scan contains no hidden text, comments or author name. As with paper, a signature could still be cut out of the image, so the format makes misuse harder but cannot rule it out.

## Limitations

- A signature placed with St. Sign is a simple electronic signature. Some documents require a handwritten original or a qualified electronic signature. The requirements depend on your country and the type of document.
- PDFs that already carry a digital signature lose its validity when they are changed. St. Sign shows a warning.
- Locked PDFs can only be saved as a protected scan.
- Word files have to be saved as PDF first.

## Disclaimer

We trust St. Sign and use it ourselves. It is provided free of charge and as it is, without any warranty. You use it at your own risk, and to the extent permitted by law, we accept no liability for damages or for the validity of signed documents.

## Development

You need Node.js 22.

```bash
npm install
npx playwright install chromium
npm test
```

Keyboard shortcuts in the editor: `S` signature, `D` date, `T` text, `Ctrl+Z` undo, `Ctrl+Shift+Z` redo, arrow keys to nudge.

`npm run build` bundles everything into `docs/index.html`.

| File | Purpose |
| --- | --- |
| `src/sw.js` | Keeps a copy of the app for offline use |
| `src/main.js` | Entry point and start page |
| `src/document.js` | Opens PDFs and photos of pages |
| `src/signature.js` | Turns a photo into a clean signature |
| `src/editor.js` | Pages, tools, placed items, undo and zoom |
| `src/export.js` | Creates the PDF and compares it with the original |
| `src/imaging.js` | Image processing without the DOM |
| `src/pdf-output.js` | Writes into PDF files |
| `src/illustrations.js` | Draws the illustrations of the about page at build time |
| `src/render.js` | Canvas work shared by the parts above |
| `tests/` | Runs the built page in Chromium and inspects the results |

All names in the sample and test documents are made up.

## License

[MIT](LICENSE). Bundled libraries and fonts are listed in [THIRD_PARTY.md](THIRD_PARTY.md).

Software by Michael Reykhart
