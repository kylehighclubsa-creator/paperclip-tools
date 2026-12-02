# Paperclip

**Live:** https://paperclip.qrclub.co.za

Free PDF and image tools by QR.co.

Drop files in, pick one thing, download. The file types decide the tools:

- **Two or more PDFs, or PDFs with images:** merge (drag to reorder)
- **One PDF:** turn, remove and reorder pages · split · to JPG/PNG · page numbers · watermark · shrink
- **Images:** compress · resize · convert (JPG/PNG/WebP) · rotate/flip · crop · watermark · make PDF

Everything runs in the browser. Files are never uploaded.

Libraries (cdnjs, loaded when needed): pdf-lib 1.17.1, pdf.js 3.11.174, JSZip 3.10.1, SortableJS 1.15.2.

## Running it

Static site, no build step. Serve the folder, for example:

```
python3 -m http.server 5180
```

Then open http://localhost:5180.

## Why I made it

Paperclip is my office toolkit for when I'm in a pinch: converting, compressing, splitting and editing PDFs and images. These are things I do regularly, and I don't want to pay Adobe for them.

These are tools I use every day. I put them on web addresses I can remember, so I can reach them from anywhere, on any device, for free. I don't think I should pay subscriptions for things I can make myself, and I'm happy to share them. They're web apps, not native apps, so anyone can use them. Small utilities, big difference. Each has a "Pay it forward" button in case anyone wants to help keep the lights on.

## Known gaps

- None noted yet.

## How it was built

Built by Kyle Ludwick with Claude Code (Anthropic's AI coding tool).

This is a public copy of a private working repository, made for my portfolio. Day-to-day work happens in the private repo.
